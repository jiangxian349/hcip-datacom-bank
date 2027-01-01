import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { ROOT, WEB, WEB_DIR } from "./paths.mjs";

const DATA = path.join(ROOT, "data");
const IMGDIR = path.join(WEB, "img");
await fs.mkdir(IMGDIR, { recursive: true });

const files = (await fs.readdir(DATA)).filter((f) => f.endsWith(".json"));

function imgs(html) {
  if (!html) return [];
  const out = [];
  const re = /<img[^>]+src="([^"]+)"/gi;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

// 推广语识别：先把 .-·_、空格 去掉再匹配，能覆盖「老.纪」「老-纪-私-题-库」这类变形
function isPromo(seg) {
  const t = String(seg).replace(/[.\-·_、\s]/g, "");
  if (/老纪|私题库|淘宝|联系作者|题库获取|请勿盗取|同行请绕行/.test(t)) return true;
  if (/(公众号|微信号|扫码加|加微信|加QQ|私我|滴滴我)/.test(t)) return true;
  return false;
}
function clean(s) {
  if (!s || typeof s !== "string") return s;
  let out = s.replace(/【[^】]{0,80}】/g, (m) => (isPromo(m) ? "" : m));
  out = out.replace(/[^。！？；?？!;\n]+[。！？；?？!;\n]?/g, (seg) => (isPromo(seg) ? "" : seg));
  return out.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function parseOptions(raw) {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.map((o) => (typeof o === "string" ? { label: "", value: o } : { label: o.label ?? "", value: o.value ?? "" }));
  } catch {
    return [];
  }
}

function answerDisplay(type, answer, options) {
  if (!answer) return "";
  if (type === "DRAG") {
    const inner = answer.replace(/<[^>]*>/g, "").trim();
    const pairs = inner.split(",").map((s) => s.trim()).filter(Boolean).map((p) => p.replace("-", " → "));
    return pairs.join("    ");
  }
  if (type === "FILL_BLANK" || type === "CASE") return answer;
  const labels = [...String(answer).replace(/[^A-Za-z0-9]/g, "")];
  return labels
    .map((L) => {
      const o = options.find((x) => x.label === L);
      return o ? L + ". " + o.value.replace(/<[^>]*>/g, "").slice(0, 60) : L;
    })
    .join("    ");
}

// ---- collect
const subjects = [];
const allUrls = new Set();
for (const f of files) {
  const p = path.join(DATA, f);
  const j = JSON.parse(await fs.readFile(p, "utf8"));
  const qs = [];
  const sourceNames = new Map((j.sources || []).map((source) => [source.id, source.name]));
  for (const q of j.questions || []) {
    const options = parseOptions(q.optionsZh && q.optionsZh !== "[]" ? q.optionsZh : q.optionsEn);
    let stem = q.contentZh || q.contentEn || "";
    if (!imgs(stem).length) {
      const mir = imgs(q.contentEn);
      if (mir.length) stem += '<div class="extra-fig">' + mir.map((u) => '<img src="' + u + '">').join("") + "</div>";
    }
    const expl = q.explanationZh || q.explanationEn || "";
    const caseStem = q.caseContentZh || q.caseContentEn || "";
    const optImgs = options.flatMap((o) => imgs(o.value));
    for (const u of [...imgs(stem), ...imgs(expl), ...imgs(caseStem), ...optImgs]) allUrls.add(u);
    const item = {
      id: q.id,
      num: q.questionNumber,
      type: q.type,
      stem: clean(stem),
      caseStem: clean(caseStem),
      options: options.map((o) => ({ label: o.label, value: clean(o.value) })),
      answer: q.answer || "",
      answerDisplay: answerDisplay(q.type, q.answer, options),
      explanation: clean(expl),
    };
    if (q.answerStatus) item.answerStatus = q.answerStatus;
    if (q.topicId) item.topicId = q.topicId;
    if (q.topicName) item.topicName = q.topicName;
    if (q.sourceKey) item.sourceKey = q.sourceKey;
    if (sourceNames.size) {
      if (!sourceNames.has(q.sourceId)) throw new Error(f + " 缺少有效题目来源 #" + q.questionNumber);
      item.sourceId = q.sourceId;
      item.sourceName = sourceNames.get(q.sourceId);
    }
    if (Number.isInteger(q.sourceNumber) && q.sourceNumber > 0) item.sourceNumber = q.sourceNumber;
    if (q.type === "FILL_BLANK" && Array.isArray(q.fillAliases)) item.fillAliases = q.fillAliases;
    if (q.type === "FILL_BLANK" && q.fillIgnoreCase) item.fillIgnoreCase = true;
    if (q.type === "FILL_BLANK" && Array.isArray(q.fillLabels)) item.fillLabels = q.fillLabels;
    if (q.reverseStem) item.reverseStem = true;
    if (q.firstStatus) item.firstStatus = q.firstStatus;
    if (q.firstPicked !== undefined) item.firstPicked = q.firstPicked;
    if (q.coach) item.coach = q.coach;
    qs.push(item);
  }
  const sub = {
    id: j.subjectId,
    name: j.subjectInfo?.nameZh || j.subjectId,
    nameEn: j.subjectInfo?.nameEn || "",
    subtitle: j.subtitle || "",
    extra: !!j.extra,
    defaultRecite: !!j.defaultRecite,
    total: qs.length,
    questions: qs,
  };
  if (Array.isArray(j.topics) && j.topics.length) sub.topics = j.topics;
  if (sourceNames.size) sub.sources = j.sources;
  if (j.topicLabel) sub.topicLabel = j.topicLabel;
  if (typeof j.sortOrder === "number") sub.sortOrder = j.sortOrder;
  subjects.push(sub);
}
subjects.sort((a, b) => Number(a.extra) - Number(b.extra) || (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

console.log("subjects:", subjects.map((s) => s.name + "=" + s.questions.length).join(", "));
console.log("unique images:", allUrls.size);

// ---- download
const map = new Map();
const manifestPath = path.join(IMGDIR, "manifest.json");
let prevManifest = {};
try {
  prevManifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
} catch {}
const urls = [...allUrls];
let ok = 0,
  fail = 0;
const CONC = 8;
let idx = 0;

function sniff(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) return ".png";
  if (buf[0] === 0xff && buf[1] === 0xd8) return ".jpg";
  if (buf[0] === 0x47 && buf[1] === 0x49) return ".gif";
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[8] === 0x57) return ".webp";
  return ".png";
}

async function one(url) {
  if (!/^https?:\/\//i.test(url)) {
    map.set(url, url);
    ok++;
    return;
  }
  const cached = prevManifest[url];
  if (cached) {
    try {
      await fs.access(path.join(WEB, cached));
      map.set(url, cached);
      ok++;
      return;
    } catch {}
  }
  const hash = crypto.createHash("sha1").update(url).digest("hex").slice(0, 20);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, { headers: { referer: "https://yijiaoke.com/", "user-agent": "Mozilla/5.0" } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      if (!buf.length) throw new Error("empty");
      const ext = sniff(buf);
      const name = hash + ext;
      await fs.writeFile(path.join(IMGDIR, name), buf);
      map.set(url, "img/" + name);
      ok++;
      return;
    } catch (e) {
      if (attempt === 2) {
        fail++;
        console.log("FAIL", url, String(e).slice(0, 80));
      } else {
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }
}

async function worker() {
  while (idx < urls.length) {
    const u = urls[idx++];
    await one(u);
  }
}
await Promise.all(Array.from({ length: CONC }, worker));
console.log("images ok:", ok, "fail:", fail);
await fs.writeFile(manifestPath, JSON.stringify(Object.fromEntries(map), null, 0), "utf8");

// ---- rewrite
const rewrite = (html) =>
  html ? html.replace(/(<img[^>]+src=")([^"]+)(")/gi, (m, a, u, b) => a + (map.get(u) || u) + b) : html;

// ---- pure-Node PNG decoder + DRAG 3-column box detector
function decodePngRgb(buf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) if (buf[i] !== sig[i]) return null;
  let off = 8;
  let width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  let palette = null;
  const idats = [];
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    off += 12 + len;
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "PLTE") {
      palette = data;
    } else if (type === "IDAT") {
      idats.push(data);
    } else if (type === "IEND") {
      break;
    }
  }
  if (!width || !height || bitDepth !== 8 || interlace !== 0) return null;
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 0 ? 1 : colorType === 4 ? 2 : 0;
  if (!bpp) return null;
  const raw = zlib.inflateSync(Buffer.concat(idats));
  const stride = width * bpp;
  const out = Buffer.alloc(height * stride);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  let src = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[src++];
    const rowStart = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[src++];
      const a = x >= bpp ? out[rowStart + x - bpp] : 0;
      const b = y > 0 ? out[rowStart - stride + x] : 0;
      const c = y > 0 && x >= bpp ? out[rowStart - stride + x - bpp] : 0;
      let recon = val;
      if (filter === 1) recon = (val + a) & 0xff;
      else if (filter === 2) recon = (val + b) & 0xff;
      else if (filter === 3) recon = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paeth(a, b, c)) & 0xff;
      out[rowStart + x] = recon;
    }
  }
  const rgb = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const di = (y * width + x) * 3;
      const si = y * stride + x * bpp;
      if (colorType === 6 || colorType === 2) {
        rgb[di] = out[si]; rgb[di + 1] = out[si + 1]; rgb[di + 2] = out[si + 2];
      } else if (colorType === 3 && palette) {
        const pi = out[si] * 3;
        rgb[di] = palette[pi]; rgb[di + 1] = palette[pi + 1]; rgb[di + 2] = palette[pi + 2];
      } else {
        rgb[di] = rgb[di + 1] = rgb[di + 2] = out[si];
      }
    }
  }
  return { width, height, rgb };
}

function detectDragBoxes(pngBuf) {
  const img = decodePngRgb(pngBuf);
  if (!img) return null;
  const { width: w, height: h, rgb } = img;
  const isDark = (x, y) => {
    const i = (y * w + x) * 3;
    return rgb[i] < 115 && rgb[i + 1] < 115 && rgb[i + 2] < 115;
  };
  const segs = [];
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      if (isDark(x, y)) {
        const start = x;
        let end = x, gap = 0;
        x++;
        while (x < w) {
          if (isDark(x, y)) { end = x; gap = 0; }
          else { gap++; if (gap > 2) break; }
          x++;
        }
        const len = end - start + 1;
        if (len >= 0.22 * w && len <= 0.36 * w) segs.push([y, start, end]);
      } else {
        x++;
      }
    }
  }
  const colSegs = [[], [], []];
  for (const seg of segs) {
    const cx = (seg[1] + seg[2]) / 2;
    if (cx < 0.36 * w) colSegs[0].push(seg);
    else if (cx < 0.64 * w) colSegs[1].push(seg);
    else colSegs[2].push(seg);
  }
  const cols = colSegs.map((arr) => {
    arr.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [y, x1, x2] of arr) {
      if (merged.length && y <= merged[merged.length - 1][0] + 3) {
        const prev = merged[merged.length - 1];
        prev[1] = Math.min(prev[1], x1);
        prev[2] = Math.max(prev[2], x2);
      } else {
        merged.push([y, x1, x2]);
      }
    }
    const boxes = [];
    let i = 0;
    while (i + 1 < merged.length) {
      const [y1, lx1, rx1] = merged[i];
      const [y2, lx2, rx2] = merged[i + 1];
      const bx1 = Math.min(lx1, lx2);
      const bx2 = Math.max(rx1, rx2);
      if (y2 - y1 >= 25) {
        let vLeft = 0, vRight = 0;
        const spanY = y2 - y1 + 1;
        for (let yy = y1; yy <= y2; yy++) {
          for (let xx = Math.max(0, bx1 - 2); xx <= Math.min(w - 1, bx1 + 2); xx++) {
            if (isDark(xx, yy)) { vLeft++; break; }
          }
          for (let xx = Math.max(0, bx2 - 2); xx <= Math.min(w - 1, bx2 + 2); xx++) {
            if (isDark(xx, yy)) { vRight++; break; }
          }
        }
        if (vLeft > spanY * 0.75 && vRight > spanY * 0.75) {
          boxes.push([bx1, y1, bx2, y2]);
          i += 2;
          continue;
        }
      }
      i++;
    }
    return boxes;
  });
  return { w, h, left: cols[0], slots: cols[1], right: cols[2] };
}

let dragTotal = 0, dragOk = 0;
for (const s of subjects) {
  for (const q of s.questions) {
    q.stem = rewrite(q.stem);
    q.caseStem = rewrite(q.caseStem);
    q.explanation = rewrite(q.explanation);
    for (const o of q.options) o.value = rewrite(o.value);
    if (q.type === "DRAG") {
      dragTotal++;
      const stemImgs = imgs(q.stem);
      const ansPairs = String(q.answer || "")
        .replace(/<[^>]*>/g, "")
        .trim()
        .split(",")
        .map((p) => p.trim().split("-").map(Number))
        .filter((p) => p.length === 2 && !Number.isNaN(p[0]) && !Number.isNaN(p[1]));
      const maxL = ansPairs.length ? Math.max(...ansPairs.map((p) => p[0])) : 0;
      const maxR = ansPairs.length ? Math.max(...ansPairs.map((p) => p[1])) : 0;
      for (let k = stemImgs.length - 1; k >= 0; k--) {
        const rel = stemImgs[k];
        if (!rel.startsWith("img/")) continue;
        try {
          const buf = await fs.readFile(path.join(WEB, rel));
          const lay = detectDragBoxes(buf);
          if (lay && lay.left.length >= maxL && lay.slots.length === lay.right.length && lay.right.length === maxR && maxR >= 2) {
            q.dragLayout = { img: rel, w: lay.w, h: lay.h, left: lay.left, slots: lay.slots, right: lay.right };
            dragOk++;
            break;
          }
        } catch {}
      }
    }
  }
}
console.log("drag layouts:", dragOk + "/" + dragTotal);

const out = {
  generatedAt: new Date().toISOString(),
  imageCount: map.size,
  subjects,
};
await fs.writeFile(path.join(WEB, "bank.json"), JSON.stringify(out), "utf8");
const st = await fs.stat(path.join(WEB, "bank.json"));
console.log("bank.json bytes:", st.size);
if (WEB_DIR === "docs") await import("./update-index.mjs");
