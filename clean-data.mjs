// 清理题库文本里的商家推广语（图片不动）。原始文件先备份到 data/_original/。
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(ROOT, "data");
const BAK = path.join(DIR, "_original");

export function isPromo(seg) {
  const t = String(seg).replace(/[.\-·_、\s]/g, "");
  if (/老纪|私题库|淘宝|联系作者|题库获取|请勿盗取|同行请绕行/.test(t)) return true;
  if (/(公众号|微信号|扫码加|加微信|加QQ|私我|滴滴我)/.test(t)) return true;
  return false;
}

export function clean(text) {
  if (!text || typeof text !== "string") return text;
  let out = text.replace(/【[^】]{0,80}】/g, (m) => (isPromo(m) ? "" : m));
  out = out.replace(/[^。！？；?？!;\n]+[。！？；?？!;\n]?/g, (seg) => (isPromo(seg) ? "" : seg));
  return out.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function cleanOptions(raw) {
  if (!raw || typeof raw !== "string") return raw;
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return raw;
    return JSON.stringify(arr.map((o) => (typeof o === "string" ? clean(o) : { ...o, value: clean(o.value) })));
  } catch (e) {
    return raw;
  }
}

const FIELDS = ["contentZh", "contentEn", "explanationZh", "explanationEn", "caseContentZh", "caseContentEn"];

async function main() {
  await fs.mkdir(BAK, { recursive: true });
  const files = (await fs.readdir(DIR)).filter((f) => f.endsWith(".json"));
  const report = [];
  for (const f of files) {
    const p = path.join(DIR, f);
    const raw = await fs.readFile(p, "utf8");
    const bak = path.join(BAK, f);
    try {
      await fs.access(bak);
    } catch (e) {
      await fs.writeFile(bak, raw, "utf8");
    }
    const j = JSON.parse(raw);
    let touched = 0;
    for (const q of j.questions || []) {
      for (const key of FIELDS) {
        if (!q[key]) continue;
        const before = q[key];
        const after = clean(before);
        if (after !== before) {
          q[key] = after;
          touched++;
        }
      }
      for (const key of ["optionsZh", "optionsEn"]) {
        if (!q[key]) continue;
        const before = q[key];
        const after = cleanOptions(before);
        if (after !== before) {
          q[key] = after;
          touched++;
        }
      }
    }
    await fs.writeFile(p, JSON.stringify(j, null, 1), "utf8");
    report.push({ file: f, fieldsCleaned: touched, questions: (j.questions || []).length });
  }
  console.log(JSON.stringify(report, null, 1));
}

main();
