// 在 node build.mjs 之后运行。核对原题、构建结果和练习 / 考试共用的判分函数。
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { WEB_DIR } from "./paths.mjs";

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), "utf8");
const raw = JSON.parse(read("data/linux_review_100.json"));
const bank = JSON.parse(read(WEB_DIR + "/bank.json"));
const subjects = bank.subjects.filter((s) => s.id === "linux-review-100");
assert.equal(subjects.length, 1, "Linux 科目缺失或重复");
const [linux] = subjects;
const qs = linux.questions;
assert.equal(linux.extra, false);
assert.equal(linux.defaultRecite, false);
assert.equal(qs.length, 100);
assert.equal(raw.totalCount, qs.length);
assert.equal(raw.questions.length, qs.length);
assert.equal(new Set(qs.map((q) => q.id)).size, qs.length);
assert.deepEqual(linux.topics, raw.topics);
for (const t of linux.topics) assert.ok(t.cheatHtml && qs.some((q) => q.topicId === t.id), t.id);

const source = read("data/_original/Linux复习题库.txt").split(/\r?\n/).map((s) => s.trim());
const stems = source.filter((s) => /^\d+[.．]/.test(s)).map((s) => s.replace(/^\d+[.．]\s*/, ""));
const choices = source.filter((s) => /^[A-D]、/.test(s)).flatMap((s) => s.split(/\s+(?=[A-D]、)/));
const text = (s) => s.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
assert.equal(stems.length, qs.length);
assert.equal(choices.length, 240);

const context = { window: {}, document: { addEventListener() {} } };
vm.runInNewContext(read(WEB_DIR + "/core.js"), context);
const { isCorrect } = context.window.App.util;
let blanks = 0;
for (const [i, q] of qs.entries()) {
  const r = raw.questions[i];
  const label = "Linux #" + (i + 1);
  const type = i < 40 ? "SINGLE" : i < 60 ? "MULTIPLE" : i < 80 ? "JUDGE" : i < 96 ? "FILL_BLANK" : "CASE";
  assert.equal(q.type, type, label);
  assert.equal(r.type, type, label);
  assert.equal(q.num, i + 1, label);
  assert.equal(q.num, r.questionNumber, label);
  assert.equal(q.id, r.id, label);
  assert.equal(q.answer, r.answer, label);
  assert.equal(q.stem, r.contentZh, label);
  assert.equal(q.caseStem, r.caseContentZh, label);
  assert.equal(q.explanation, r.explanationZh, label);
  assert.deepEqual(q.options, JSON.parse(r.optionsZh).map((o) => typeof o === "string" ? { label: "", value: o } : o), label);
  assert.ok(q.answer && q.explanation && q.answerDisplay, label);
  assert.ok(linux.topics.some((t) => t.id === q.topicId && t.short === q.topicName), label);
  assert.equal(isCorrect(q, []), false, label);
  if (type === "CASE") {
    assert.ok(text(q.stem).startsWith(stems[i]) && q.caseStem.includes("补充练习"), label);
    assert.ok(isCorrect(q, ["ok"]) && !isCorrect(q, ["no"]), label);
    continue;
  }
  assert.equal(text(q.stem), text(stems[i]), label);
  if (type === "FILL_BLANK") {
    const parts = q.answer.split("|");
    assert.equal(parts.length, stems[i].match(/（\s*）/g).length, label);
    assert.deepEqual(q.fillAliases, r.fillAliases, label);
    assert.equal(q.fillAliases.length, parts.length, label);
    assert.ok(isCorrect(q, parts), label);
    for (const [k, aliases] of q.fillAliases.entries()) {
      const picked = parts.slice();
      picked[k] = "";
      assert.ok(!isCorrect(q, picked), label);
      for (const alias of aliases) {
        picked[k] = alias;
        assert.ok(isCorrect(q, picked), label + " " + alias);
      }
    }
    blanks += parts.length;
    continue;
  }
  const options = q.options.map((o) => o.label + "、" + text(o.value));
  assert.deepEqual(options, type === "JUDGE" ? ["A、正确", "B、错误"] : choices.slice(i * 4, i * 4 + 4), label);
  assert.match(q.answer, type === "MULTIPLE" ? /^[A-D]{2,4}$/ : type === "JUDGE" ? /^[AB]$/ : /^[A-D]$/, label);
  assert.equal([...new Set(q.answer)].sort().join(""), q.answer, label);
  assert.ok(isCorrect(q, [...q.answer].reverse()), label);
  assert.ok(!isCorrect(q, [...q.answer].slice(1)), label);
}
assert.equal(blanks, 20);
for (const [n, wrong] of [[82, ["mv", "cp"]], [85, ["umount"]], [87, ["dhcpdconf"]], [95, ["killall"]]]) {
  assert.ok(!isCorrect(qs[n - 1], wrong), "误判为正确 #" + n);
}
assert.ok(isCorrect(qs[89], ["＃", "～"]));
console.log("Linux 校验通过 · 100 道题干与标题、240 个原选项、20 个填空及等价写法、4 道自评案例");
