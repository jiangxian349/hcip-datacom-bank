// 本地校验，无须联网。先运行 node build.mjs，再运行 node verify-ncre3.mjs。
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isIPv4 } from "node:net";
import vm from "node:vm";
import { WEB_DIR } from "./paths.mjs";

const read = file => readFileSync(new URL(file, import.meta.url), "utf8");
const raw = JSON.parse(read("data/ncre3_network.json"));
const built = JSON.parse(read(WEB_DIR + "/bank.json"));
const manifest = JSON.parse(read(WEB_DIR + "/img/manifest.json"));
const bank = built.subjects.find(s => s.id === "ncre3-network");
const source = raw.provenance;
assert.equal(raw.subjectId, bank.id);
assert.deepEqual(bank.sources, raw.sources);
assert.deepEqual(bank.topics, raw.topics);
assert.equal(bank.total, raw.totalCount);
assert.equal(bank.questions.length, bank.total);
assert.equal(raw.questions.length, bank.total);
const otherIds = new Set(built.subjects.filter(s => s !== bank).flatMap(s => s.questions.map(q => q.id)));
const sources = new Map(bank.sources.map(s => [s.id, s.name]));
const topics = new Map(bank.topics.map(t => [t.id, t.short]));
assert.deepEqual([...sources.keys()], ["wuyou", "community"]);
assert.equal(topics.size, 17);
assert(bank.topics.every(t => t.title && t.cheatHtml.includes("cheat-grid") && bank.questions.some(q => q.topicId === t.id)));

const context = { window: {}, document: { addEventListener() {} } };
vm.runInNewContext(read(WEB_DIR + "/core.js"), context);
const { isCorrect, blankLabel } = context.window.App.util;
const byKey = new Map(), ids = new Set(), seen = new Set(), images = new Set();
const compact = s => s.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
const bare = s => s.replace(/<[^>]+>/g, "").trim();
let combinations = 0, blanks = 0, aliases = 0, multi = 0;

for (const [i, q] of bank.questions.entries()) {
  const key = q.sourceKey;
  const original = raw.questions[i];
  assert(key && !byKey.has(key), "重复原号 " + key);
  byKey.set(key, q);
  assert(Number.isSafeInteger(q.id) && !otherIds.has(q.id) && !ids.has(q.id), key);
  ids.add(q.id);
  assert.equal(q.num, i + 1, key);
  for (const field of ["id", "sourceId", "sourceKey", "type", "topicId", "topicName", "answer", "reverseStem", "fillAliases", "fillLabels", "fillIgnoreCase"]) {
    assert.deepEqual(q[field], original[field], key + " " + field);
  }
  assert.equal(q.sourceName, sources.get(q.sourceId), key);
  assert.equal(q.topicName, topics.get(q.topicId), key);
  assert(q.topicName && q.sourceName && bare(q.stem) && bare(q.explanation), key);
  assert(q.explanation.includes(q.sourceName + " · ") && q.explanation.includes(" · " + key), key);
  assert.equal(compact(q.stem), compact(original.contentZh), key);
  assert.equal(compact(q.explanation), compact(original.explanationZh), key);
  const html = [q.stem, ...q.options.map(o => o.value), q.explanation].join(" ");
  assert.doesNotMatch(html, /<script|<iframe|<object|<svg|\son\w+\s*=|javascript:|data:image|样题|原题此处|题库软件|纸质原卷|如图所示|必考/i, key);
  for (const [, url] of html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)) {
    assert.match(url, /^img\/ncre3-r\d+\.(jpg|png)$/);
    assert.equal(manifest[url], url);
    const data = readFileSync(new URL(WEB_DIR + "/" + url, import.meta.url));
    assert.equal(createHash("sha256").update(data).digest("hex"), source.images[url], url);
    images.add(url);
  }
  const opts = JSON.parse(original.optionsZh);
  const values = q.options.map(o => compact(o.value));
  assert.deepEqual(values, opts.map(o => compact(typeof o === "string" ? o : o.value)), key);
  const fingerprint = JSON.stringify([compact(q.stem), q.type === "SINGLE" ? values.sort() : q.fillLabels]);
  assert(!seen.has(fingerprint), "重复题 " + key);
  seen.add(fingerprint);

  if (q.type === "SINGLE") {
    const labels = q.options.map(o => o.label);
    assert.equal(labels.join(""), "ABCD", key);
    assert.equal(opts.map(o => o.label).join(""), "ABCD", key);
    assert(values.every(Boolean) && new Set(values).size === 4 && labels.includes(q.answer), key);
    for (let mask = 0; mask < 16; mask++) {
      const picked = labels.filter((_, index) => mask & (1 << index));
      assert.equal(isCorrect(q, picked), picked.length === 1 && picked[0] === q.answer, key);
      combinations++;
    }
  } else {
    assert.equal(q.type, "FILL_BLANK", key);
    const expected = q.answer.split("|");
    assert.deepEqual(expected, opts, key);
    assert(isCorrect(q, expected) && !isCorrect(q, []), key);
    assert.equal(q.fillAliases.length, expected.length, key);
    if (expected.length > 1) {
      multi++;
      assert.equal(q.fillLabels.length, expected.length, key);
      assert.equal(new Set(q.fillLabels).size, expected.length, key);
    }
    for (const [j, part] of expected.entries()) {
      assert(part.trim(), key);
      if (q.fillLabels) assert(blankLabel(q, j).includes(q.fillLabels[j]), key);
      for (const alt of q.fillAliases[j]) {
        assert(alt.trim() && isCorrect(q, expected.with(j, alt)), key + " " + alt);
        aliases++;
      }
      assert(!isCorrect(q, expected.with(j, "")), key);
      assert(!isCorrect(q, expected.with(j, part + "x")), key);
      if (isIPv4(part)) assert(!isCorrect(q, expected.with(j, part.replaceAll(".", ""))), key);
      // 255.255.255.255 也可能是受限广播地址。只有主机掩码才能等价写作 /32。
      if (part === "255.255.255.255") assert.equal(isCorrect(q, expected.with(j, "/32")), key === "A15", key);
      if (q.fillIgnoreCase) assert(isCorrect(q, expected.with(j, " " + part.toUpperCase() + " ")), key);
      blanks++;
    }
    if (q.topicId === "config") {
      const numbers = [...q.stem.matchAll(/【(\d+)】/g)].map(m => m[1]);
      assert.deepEqual(q.fillLabels.map((_, j) => blankLabel(q, j).match(/^第 (\d+) 空/)[1]), numbers, key);
    }
  }
}
assert.equal(images.size, 12);
assert.equal(Object.keys(source.images).length, images.size);
assert(byKey.get("X40").reverseStem);
assert(!isCorrect(byKey.get("F22"), ["name JSJX"]));
assert(isCorrect(byKey.get("F37"), ["DhcpDiscover", "OFFER", "request", "dhcp ack"]));
assert(!isCorrect(byKey.get("F37"), ["offer", "discover", "request", "ack"]));

// 转存的扩展库原号在 X40 至 X1510、R1 至 R39、R1511 至 R1666 之间连续。
const remaining = new Set(Array.from({ length: 1666 }, (_, i) => (i >= 39 && i < 1510 ? "X" : "R") + (i + 1)));
for (const keys of Object.values(source.exclusions)) {
  for (const key of keys) assert(remaining.delete(key), key);
}
for (const [id, name] of sources) {
  const qs = bank.questions.filter(q => q.sourceId === id);
  const records = new Set(qs.map(q => q.sourceKey.split("-")[0]));
  const types = { SINGLE: 0, FILL_BLANK: 0 };
  for (const q of qs) types[q.type]++;
  assert.deepEqual(source.counts[id], {
    rawRecords: source.files.filter(f => f.source === id).reduce((sum, f) => sum + f.rawCount, 0),
    usedRecords: records.size, questions: qs.length, types,
  }, name);
  if (id === "wuyou") {
    assert.deepEqual(records, remaining, name);
    for (const key of records) {
      const parts = qs.filter(q => q.sourceKey.split("-")[0] === key).map(q => q.sourceKey);
      assert.deepEqual(parts, source.split[key] || [key], key);
    }
  } else {
    assert.equal(records.size, 317);
    for (const [prefix, n, pad] of [["Q",106,3], ["F",115,2], ["A",36,2], ["R23",20,2], ["R24",20,2], ["R25",20,2]]) {
      for (let j = 1; j <= n; j++) assert(records.has(prefix + String(j).padStart(pad, "0")), prefix + j);
    }
  }
  console.log(name, records.size, "条原始记录，收录", qs.length, "题", types);
}
console.log("判分校验通过 ·", combinations, "种选择组合，", blanks, "个空，", aliases, "个等价写法，", multi, "道多空题，", images.size, "张拓扑图");

// 按题干重新计算，避免仅用题库自己的标准答案验证判分。
const ip = s => {
  assert(isIPv4(s), s);
  return s.split(".").reduce((n, x) => n * 256 + Number(x), 0);
};
const dot = n => [24, 16, 8, 0].map(k => (n >>> k) & 255).join(".");
const mask = size => dot(2 ** 32 - size);
const extension = topic => bank.questions.filter(q => q.sourceId === "wuyou" && q.topicId === topic);
const checkFields = (q, value) => {
  const actual = q.answer.split("|");
  q.fillLabels.forEach((name, j) => assert.equal(actual[j], value(name), q.sourceKey + " " + name));
};
for (const q of extension("iptable")) {
  const [a, b] = q.stem.match(/(?:\d+\.){3}\d+/g).map(ip);
  let host = a, size = 2 ** 32 - b;
  if (q.stem.includes("某主机的主机号")) {
    const possible = Array.from({ length: 30 }, (_, i) => 2 ** (i + 2))
      .filter(n => (b + 2) % n === 0 && a > 0 && a < n - 1);
    assert.equal(possible.length, 1, q.sourceKey);
    size = possible[0];
    host = b + 2 - size + a;
  }
  assert(Number.isInteger(Math.log2(size)));
  const start = host - host % size, end = start + size - 1;
  const values = {
    "IP 地址": dot(host), 子网掩码: mask(size), 网络地址: dot(start), 主机号: dot(host - start),
    地址类别: host < 2 ** 31 ? "A" : host < 192 * 2 ** 24 ? "B" : "C",
    直接广播地址: dot(end), 受限广播地址: "255.255.255.255",
    首个可用地址: dot(start + 1), 末个可用地址: dot(end - 1),
  };
  checkFields(q, label => values[label]);
}
for (const q of extension("vlsm")) {
  const [, network, prefix] = q.stem.match(/将 ([\d.]+)\/(\d+) /);
  const demand = q.stem.match(/容纳 ([\d、]+) 台主机/)[1].split("、").map(Number);
  let start = ip(network);
  const blocks = demand.map(n => {
    const size = 2 ** Math.ceil(Math.log2(n + 2));
    assert.equal(start % size, 0, q.sourceKey);
    const lo = dot(start + 1), hi = dot(start + size - 2), net = dot(start);
    start += size;
    return { 网络地址: net, 掩码: mask(size), 首个可用地址: lo, 末个可用地址: hi, 可用地址段: lo + "-" + hi };
  });
  assert.equal(start, ip(network) + 2 ** (32 - Number(prefix)), q.sourceKey);
  checkFields(q, label => {
    const [, id, field] = label.match(/^子网 (\d) · (.+)$/);
    return blocks[Number(id) - 1][field];
  });
}
for (const q of extension("topo").filter(q => q.sourceKey.endsWith("-1"))) {
  const blocks = q.answer.split("|").map(v => {
    const [address, prefix] = v.split("/");
    const start = ip(address), size = 2 ** (32 - Number(prefix));
    assert.equal(start % size, 0, q.sourceKey);
    return { start, size };
  });
  assert.deepEqual(blocks.map(b => b.size).slice(0, 2), [4, 4]);
  assert.deepEqual(blocks.map(b => b.size).slice(4), [1024, 1024]);
  for (const [i, a] of blocks.entries()) {
    assert(blocks.slice(i + 1).every(b => a.start + a.size <= b.start || b.start + b.size <= a.start), q.sourceKey);
  }
  const base = q.sourceKey.split("-")[0];
  if (base === "R2") continue;
  const extra = byKey.get(base + (base === "R1" ? "-3" : "-2"));
  // 两个互联以太网各已有三个路由器接口。图中的 S0 指向 RE 或 RF。
  const s0 = ["R1", "R4", "R6", "R9", "R12"].includes(base) ? "RE" : "RF";
  const routers = extra.stem.split("<img")[0].match(/R[EF]/g);
  const capacity = routers.reduce((total, device) => total + blocks[device === s0 ? 2 : 3].size - 5, 0);
  assert.equal(String(capacity), extra.answer, extra.sourceKey);
}
for (const [key, expected] of [["X484", "0、100、50"], ["X532", "100、0、50"], ["X950", "100、0、50"]]) {
  const q = byKey.get(key);
  assert(q.options.every(o => o.value.split("、").length === 3), key);
  assert.equal(q.options.find(o => o.label === q.answer).value, expected, key);
}
console.log("地址复算通过 ·", extension("iptable").length, "道 IPv4 填表，", extension("vlsm").length, "道子网划分，12 组拓扑路由边界与 11 道扩容题");
