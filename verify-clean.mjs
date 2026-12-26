import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(ROOT, "data");
const BAK = path.join(DATA, "_original");
const WEB = path.join(ROOT, "docs");

const norm = (s) => String(s || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const isPromo = (seg) => {
  const t = String(seg).replace(/[.\-·_、\s]/g, "");
  if (/老纪|私题库|淘宝|联系作者|题库获取|请勿盗取|同行请绕行/.test(t)) return true;
  if (/(公众号|微信号|扫码加|加微信|加QQ|私我|滴滴我)/.test(t)) return true;
  return false;
};
const hasPromo = (text) => String(text || "").split(/[。！？；?？!;\n]/).some(isPromo);

let diffs = 0;
const samples = [];
let dataPromo = 0, emptyStem = 0, emptyExpl = 0, questions = 0;

for (const f of fs.readdirSync(DATA).filter((x) => x.endsWith(".json"))) {
  const cur = JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8"));
  const bakPath = path.join(BAK, f);
  const hasBak = fs.existsSync(bakPath);
  const map = {};
  if (hasBak) {
    const bak = JSON.parse(fs.readFileSync(bakPath, "utf8"));
    (bak.questions || []).forEach((q) => (map[q.id] = q));
  }
  for (const q of cur.questions || []) {
    questions++;
    if (hasBak) {
      const b = map[q.id] || {};
      for (const k of ["contentZh", "explanationZh", "caseContentZh"]) {
        const a = norm(q[k]);
        const o = norm(b[k]);
        if (a !== o) {
          diffs++;
          if (samples.length < 14) samples.push({ id: q.id, field: k, before: o.slice(-80), after: a.slice(-60) });
        }
      }
      if (norm(b.explanationZh) && !norm(q.explanationZh)) emptyExpl++;
    }
    if (!norm(q.contentZh)) emptyStem++;
    if (hasPromo(q.contentZh) || hasPromo(q.explanationZh) || hasPromo(q.caseContentZh)) dataPromo++;
  }
}

const bank = JSON.parse(fs.readFileSync(path.join(WEB, "bank.json"), "utf8"));
let bankPromo = 0;
let bankQs = 0;
let dragTotal = 0;
let dragWithLayout = 0;
for (const s of bank.subjects) {
  for (const q of s.questions) {
    bankQs++;
    if (q.type === "DRAG") {
      dragTotal++;
      if (q.dragLayout && q.dragLayout.left && q.dragLayout.right) dragWithLayout++;
    }
    const t = (q.stem || "") + " " + (q.explanation || "") + " " + (q.caseStem || "") + " " + (q.options || []).map((o) => o.value).join(" ");
    if (hasPromo(t)) bankPromo++;
  }
}

console.log(JSON.stringify({ questions, substantiveDiffs: diffs, dataPromo, bankQs, bankPromo, emptyStem, emptyExplLost: emptyExpl, dragTotal, dragWithLayout }, null, 1));
if (samples.length) {
  console.log("--- 改动样本（前后对照）---");
  samples.forEach((s) => {
    console.log("#" + s.id + " " + s.field);
    console.log("  前: …" + s.before);
    console.log("  后: …" + s.after);
  });
}
