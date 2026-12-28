// 构建后直接比对打包的原始 Word 文件。仅支持随本题库提供的普通 ZIP / DOCX，不解压到磁盘。
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { inflateRawSync } from "node:zlib";
import { WEB_DIR } from "./paths.mjs";

const file = (name) => fs.readFileSync(new URL(name, import.meta.url));
const raw = JSON.parse(file("data/maogai_objective_219.json"));
const bank = JSON.parse(file(WEB_DIR + "/bank.json"));
const matches = bank.subjects.filter((s) => s.id === raw.subjectId);
assert.equal(matches.length, 1);
const [subject] = matches;
assert.equal(subject.name, "概论客观题题库");
assert.equal(subject.topicLabel, "章节");
assert.equal(subject.total, 219);
assert.equal(raw.totalCount, subject.total);
assert.equal(raw.questions.length, subject.total);
assert.deepEqual(subject.topics, raw.topics);
const others = new Set(bank.subjects.filter((s) => s !== subject).flatMap((s) => s.questions.map((q) => q.id)));

function entries(buffer, encoding) {
  const out = new Map();
  for (let i = 0; i + 30 <= buffer.length && buffer.readUInt32LE(i) === 0x04034b50;) {
    const flags = buffer.readUInt16LE(i + 6), method = buffer.readUInt16LE(i + 8);
    assert.equal(flags & 9, 0, "不支持加密或流式 ZIP");
    const size = buffer.readUInt32LE(i + 18), fileSize = buffer.readUInt32LE(i + 22);
    const nameEnd = i + 30 + buffer.readUInt16LE(i + 26);
    const name = new TextDecoder(flags & 2048 ? "utf-8" : encoding).decode(buffer.subarray(i + 30, nameEnd));
    const data = nameEnd + buffer.readUInt16LE(i + 28);
    i = data + size;
    if (name !== "word/document.xml" && !name.endsWith(".docx")) continue;
    assert.ok(method === 0 || method === 8);
    const stored = buffer.subarray(data, i);
    const bytes = method === 8 ? inflateRawSync(stored, { maxOutputLength: 2_000_000 }) : stored;
    assert.equal(bytes.length, fileSize);
    assert.ok(!out.has(name));
    out.set(name, bytes);
  }
  return out;
}

const normalize = (s) => s.replace(/[\s\p{Cf}]/gu, "").replace(/[（(][）)]/g, "（）");
function paragraphs(bytes) {
  const xml = entries(bytes, "utf-8").get("word/document.xml").toString("utf8");
  return Array.from(xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g), ([,p]) =>
    normalize(Array.from(p.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g), ([, s]) => s).join(""))
  ).filter(Boolean);
}

const files = entries(file("data/_original/概论客观题题库.zip"), "gbk");
assert.equal(files.size, 11);
const context = { window: {}, document: { addEventListener() {} } };
vm.runInNewContext(file(WEB_DIR + "/core.js").toString("utf8"), context);
const { isCorrect, sourceLabel } = context.window.App.util;
const counts = { SINGLE: 0, MULTIPLE: 0, JUDGE: 0 };
const adjustments = [];
let cursor = 0, choices = 0, combinations = 0;
for (const topic of subject.topics) {
  assert.ok(topic.cheatHtml && topic.title && topic.short);
  const name = "概论客观题题库/" + topic.sourceFile;
  assert.ok(files.has(name), name);
  const lines = paragraphs(files.get(name));
  files.delete(name);
  let start = 0, number = 0;
  for (const [index, line] of lines.entries()) {
    if (!/^答案[：:]/.test(line)) continue;
    const label = name + " #" + (++number);
    const source = lines.slice(start, index);
    const tag = /^题型[：:]/.test(lines[index + 1]) ? lines[index + 1] : "";
    start = index + (tag ? 2 : 1);
    const q = subject.questions[cursor], r = raw.questions[cursor++];
    assert.ok(q && r, label);
    assert.equal(q.id, r.id, label);
    assert.equal(q.id, 92000 + cursor, label);
    assert.ok(!others.has(q.id), label);
    assert.equal(q.num, cursor, label);
    assert.equal(r.questionNumber, q.num, label);
    assert.equal(q.sourceNumber, number, label);
    assert.equal(r.sourceNumber, number, label);
    assert.equal(r.sourceType, tag ? tag.slice(3).replace(/题?。?$/, "") : null, label);
    assert.equal(q.topicId, topic.id, label);
    assert.equal(q.topicName, topic.short, label);
    assert.equal(r.type, q.type, label);
    assert.equal(q.stem, r.contentZh, label);
    assert.equal(q.explanation, r.explanationZh, label);
    assert.ok(/^<p>[^<]+<\/p>/.test(q.explanation) && q.answerDisplay, label);
    assert.equal(sourceLabel(q), topic.short + " · 原卷第 " + number + " 题", label);
    assert.ok(q.explanation.includes(sourceLabel(q)), label);
    assert.deepEqual(q.options, JSON.parse(r.optionsZh), label);
    const key = line.slice(3);
    assert.equal(normalize(r.sourceAnswer), key, label);
    const isJudge = ["正确","对","正确对","错误"].includes(key);
    const answer = isJudge ? (key === "错误" ? "B" : "A") : key.replaceAll("、", "");
    const type = isJudge ? "JUDGE" : answer.length === 1 ? "SINGLE" : "MULTIPLE";
    if (!tag.includes({ SINGLE: "单选", MULTIPLE: "多选", JUDGE: "判断" }[type])) adjustments.push(cursor);
    assert.equal(q.type, type, label);
    assert.equal(q.answer, answer, label);
    assert.equal(r.answer, answer, label);
    if (isJudge) {
      assert.deepEqual(q.options, [{label:"A",value:"正确"},{label:"B",value:"错误"}], label);
    } else {
      const options = source.splice(-q.options.length);
      for (const [k, o] of q.options.entries()) {
        assert.equal(o.label, "ABCDE"[k], label);
        assert.equal(options[k][0], o.label, label);
        assert.equal(normalize(o.value), options[k].replace(/^[A-E][.、．]?/, ""), label);
        choices++;
      }
    }
    const stem = source.join("").replace(/^\d+[.、．]/, "");
    assert.equal(normalize(q.stem.replace(/<\/?p>/g, "")), stem, label);
    // 枚举含空选、漏选、多选在内的全部子集，逆序提交，答案直接取自原卷。
    for (let mask = 0; mask < 2 ** q.options.length; mask++) {
      const picked = q.options.filter((_, k) => mask & (1 << k)).map((o) => o.label);
      const expected = picked.join("") === answer;
      assert.equal(isCorrect(q, picked.reverse()), expected, label + " " + picked.join(""));
      combinations++;
    }
    counts[type]++;
  }
  assert.equal(start, lines.length, name);
}
assert.equal(files.size, 0);
assert.equal(cursor, subject.questions.length);
assert.deepEqual(counts, { SINGLE: 112, MULTIPLE: 54, JUDGE: 53 });
assert.equal(choices, 665);
assert.deepEqual(adjustments, [14,114,160,181]);
console.log("概论校验通过 · 11 份 Word、219 道题、665 个原选项、219 份答案与解析、" + combinations + " 种作答组合、4 处题型归一");
