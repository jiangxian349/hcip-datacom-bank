import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { Script } from "node:vm";

const run = promisify(execFile);
const REQUIRED = [
  "serve.mjs", "paths.mjs", "update.mjs", "update-files.mjs", "启动题库.vbs",
  "docs/index.html", "docs/core.js", "docs/settings.js", "docs/update.js", "docs/exam.js",
  "docs/style.css", "docs/cards.css", "docs/settings.css", "docs/exam.css",
  "docs/bank.json", "docs/img/manifest.json",
];
const ROOT_FILES = new Set([
  ...REQUIRED.filter(f => !f.includes("/")), "build.mjs", "clean-data.mjs", "同步题库.mjs",
  "verify-clean.mjs", "verify-linux.mjs", "verify-maogai.mjs", "verify-ncre3.mjs",
  "verify-update.mjs", "update-index.mjs", "使用说明.md",
]);
const REPO_ONLY = new Set(["README.md", "启动题库.bat", "手机Termux启动.sh", "启动手机局域网服务.bat", "serve-mobile.mjs"]);
const WORK = ".quiz-update";
const SHA = /^[0-9a-f]{40}$/;
const IMAGE = /^docs\/img\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.(?:png|jpe?g|gif|webp)$/;
const VERSION = /^backup-\d{13}-[a-z0-9]{8}-[a-zA-Z0-9]{6}$/;

export function fileKind(name, webDir) {
  if (typeof name !== "string" || name.length > 220 ||
      /(?:^|\/)(?:con|prn|aux|nul|com\d|lpt\d)\./i.test(name)) return;
  if (ROOT_FILES.has(name) || (webDir === "docs" && REPO_ONLY.has(name))) return "program";
  if (IMAGE.test(name)) return "images";
  if (name === "docs/bank.json" || name === "docs/img/manifest.json" ||
      /^data\/[a-zA-Z0-9_\u4e00-\u9fff][a-zA-Z0-9_.\u4e00-\u9fff-]*\.json$/.test(name) && !name.startsWith("data/hcip-记录-")) return "bank";
  if (/^docs\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.(?:html|css|js|mjs|json|ico|svg)$/.test(name)) return "program";
}

function localName(name, webDir) {
  if (!fileKind(name, webDir) || !["web", "docs"].includes(webDir)) throw new Error("更新清单包含无效路径。");
  return name.replace(/^docs\//, webDir + "/");
}

async function stat(file) {
  try { return await fs.lstat(file); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
}

// 不跟随用户目录中的符号链接或 Windows 目录联接。
async function directory(dir, create = false) {
  const info = await stat(dir);
  if (info && !info.isDirectory()) throw new Error("更新目录异常，请检查 " + path.basename(dir) + "。");
  if (!info && create) await fs.mkdir(dir);
  return !!info;
}

async function checkFolders(root, webDir, create = false) {
  for (const name of [webDir, webDir + "/img", "data", WORK]) await directory(path.join(root, name), create);
}

export function gitHash(data) {
  return createHash("sha1").update("blob " + data.length + "\0").update(data).digest("hex");
}

async function fingerprint(file, entry) {
  const info = await stat(file);
  if (!info) return null;
  if (!info.isFile() || info.size > 100 * 1024 * 1024) throw new Error("无法安全替换 " + entry.name + "。");
  const data = await fs.readFile(file);
  const hash = gitHash(data);
  // 部分 Windows Git 客户端解压文本时会自动换行。
  if (hash !== entry.sha && entry.kind !== "images" && !entry.name.endsWith(".vbs") && data.includes("\r\n")) {
    if (gitHash(Buffer.from(data.toString().replaceAll("\r\n", "\n"))) === entry.sha) return entry.sha;
  }
  return hash;
}

async function pool(items, count, task) {
  let cursor = 0, failure;
  async function worker() {
    while (!failure && cursor < items.length) {
      const item = items[cursor++];
      try { await task(item); } catch (error) { failure ||= error; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(count, items.length) }, worker));
  if (failure) throw failure;
}

async function previousFiles(root, webDir) {
  const work = path.join(root, WORK);
  if (await directory(work)) {
    const last = (await fs.readdir(work)).filter(name => VERSION.test(name)).sort().at(-1);
    if (last) {
      const backup = path.join(work, last);
      await directory(backup);
      const record = JSON.parse(await fs.readFile(path.join(backup, "version.json"), "utf8"));
      return record.files;
    }
  }
  // 初次更新也只处理随包分发的文件，其余自建内容原样保留。
  const index = path.join(root, webDir, "update-index.json");
  if (!(await stat(index))?.isFile()) return [];
  try {
    return JSON.parse(await fs.readFile(index, "utf8")).files.map(([name, sha]) => ({ name, sha }));
  } catch { return []; }
}

export async function inspectFiles(root, webDir, tree, publishedAt = null) {
  await checkFolders(root, webDir);
  if (publishedAt) {
    const index = path.join(root, webDir, "update-index.json");
    if ((await stat(index))?.isFile()) {
      let local;
      try { local = JSON.parse(await fs.readFile(index, "utf8")); } catch {}
      if (Date.parse(local?.date) > Date.parse(publishedAt)) {
        throw new Error("备用发布清单比本地版本旧，已停止更新。请稍后再检查。");
      }
    }
  }
  const files = new Map(), names = new Set();
  let total = 0;
  for (const { path: name, mode, type, sha, size } of tree) {
    const category = fileKind(name, webDir);
    if (!category) continue;
    if (!/^100(?:644|755)$/.test(mode) || type !== "blob" || !SHA.test(sha) ||
        !Number.isSafeInteger(size) || size <= 0 || size > 64 * 1024 * 1024 ||
        names.has(name.toLowerCase()) || (total += size) > 1024 ** 3) {
      throw new Error("GitHub 文件清单异常，请稍后重试。");
    }
    names.add(name.toLowerCase());
    files.set(name, { name, sha, size, kind: category });
  }
  if (REQUIRED.some(key => !files.has(key)) || ![...files.keys()].some(k => k.startsWith("data/"))) {
    throw new Error("GitHub 版本缺少必要文件，请等发布完成后重试。");
  }
  // 只有上一次安装过且内容未被自行修改的文件才允许随上游移除。
  for (const { name, sha } of await previousFiles(root, webDir)) {
    if (fileKind(name, webDir) && SHA.test(sha) && !names.has(name.toLowerCase())) {
      files.set(name, { name, sha: null, prior: sha, size: 0, kind: fileKind(name, webDir) });
    }
  }
  await pool([...files.values()], 6, async entry => {
    const file = path.join(root, localName(entry.name, webDir));
    entry.before = await fingerprint(file, entry);
    if (entry.sha === null && entry.before !== entry.prior) files.delete(entry.name);
  });
  return [...files.values()];
}

async function verifyBundle(files, getPath) {
  const active = files.filter(f => f.sha);
  const names = new Set(active.map(f => f.name));
  const read = name => fs.readFile(getPath(name), "utf8");
  const parse = async name => JSON.parse(await read(name));
  const index = await read("docs/index.html");
  for (const [, src] of index.matchAll(/(?:src|href)=["']([^"']+\.(?:css|js))(?:\?[^"']*)?["']/gi)) {
    if (!names.has("docs/" + src)) throw new Error("新版缺少页面资源 " + src + "。");
  }
  if (!index.includes("core.js") || !index.includes("update.js")) throw new Error("新版首页不完整。");
  for (const f of active.filter(f => f.sha !== f.before)) {
    try {
      if (f.name.endsWith(".js")) new Script(await read(f.name));
      if (f.name.endsWith(".mjs")) await run(process.execPath, ["--check", getPath(f.name)], { windowsHide: true, timeout: 10000 });
    } catch { throw new Error("新版程序未通过语法检查，请检查 Node.js 版本或稍后重试。"); }
  }

  const text = await read("docs/bank.json");
  const bank = JSON.parse(text), manifest = await parse("docs/img/manifest.json");
  const sources = new Map();
  for (const entry of active.filter(f => f.name.startsWith("data/"))) {
    const source = await parse(entry.name);
    if (!source.subjectId || !Array.isArray(source.questions) || sources.has(source.subjectId)) throw new Error("新版科目源文件异常。");
    sources.set(source.subjectId, source.questions);
  }
  let count = 0;
  if (!Array.isArray(bank.subjects) || !bank.subjects.length) throw new Error("新版题库为空。");
  for (const s of bank.subjects) {
    const original = sources.get(s.id);
    if (!original || !s.name || !Array.isArray(s.questions) || !s.questions.length ||
        s.total !== s.questions.length || original.length !== s.total ||
        new Set(s.questions.map(q => String(q.id))).size !== s.total ||
        s.questions.some((q, i) => q.id == null || q.id !== original[i].id || !q.type || !q.stem || !Array.isArray(q.options))) {
      throw new Error("新版题目与源数据不一致，请等题库重新构建后再试。");
    }
    sources.delete(s.id);
    count += s.total;
  }
  if (sources.size) throw new Error("新版存在尚未构建的科目。");
  const images = Object.values(manifest);
  const used = text.match(/img\/[a-zA-Z0-9_.-]+\.(?:png|jpe?g|gif|webp)/g) || [];
  if (images.length !== bank.imageCount || [...images, ...used].some(img => !IMAGE.test("docs/" + img) || !names.has("docs/" + img))) {
    throw new Error("新版题库缺少配图，请等发布完成后重试。");
  }
  return { subjects: bank.subjects.length, questions: count };
}

// pending 只在备份齐全后出现。成功后一次目录改名完成提交，意外退出则在下次启动前回滚。
export async function recoverUpdate(root, webDir, own = false) {
  const work = path.join(root, WORK);
  const pending = path.join(work, "pending");
  if (!await directory(work) || !await directory(pending)) return;
  await checkFolders(root, webDir);
  const version = JSON.parse(await fs.readFile(path.join(pending, "version.json"), "utf8"));
  if (!own && Number.isSafeInteger(version.pid)) {
    try {
      process.kill(version.pid, 0);
      throw new Error("另一个题库服务正在安装更新。");
    } catch (error) { if (error.code !== "ESRCH") throw error; }
  }
  for (const entry of version.files.filter(f => f.before !== f.sha).reverse()) {
    const name = localName(entry.name, webDir);
    const dest = path.join(root, name);
    const current = await fingerprint(dest, entry);
    if (current === entry.before) continue;
    if (current !== entry.sha) throw new Error("文件已被其他程序修改，请检查 " + name + " 和更新备份。");
    if (entry.before === null) {
      await fs.unlink(dest);
    } else {
      const backup = path.join(pending, "before", name);
      if (!SHA.test(entry.before) || gitHash(await fs.readFile(backup)) !== entry.before) {
        throw new Error("更新备份校验失败，请检查 " + name + "。");
      }
      await fs.copyFile(backup, dest);
    }
  }
  await fs.rename(pending, path.join(work, "recovered-" + Date.now()));
}

export async function installFiles(root, webDir, release, files, download, report) {
  const changes = files.filter(f => f.before !== f.sha);
  const changed = new Set(changes.map(f => f.name));
  await checkFolders(root, webDir, true);
  const work = path.join(root, WORK);
  const pending = path.join(work, "pending");
  if (await stat(pending)) throw new Error("上一次更新还未结束，请关闭题库后重新启动。");
  const stage = await fs.mkdtemp(path.join(work, "stage-"));
  const backup = "backup-" + Date.now() + "-" + release.sha.slice(0, 8) + "-" + stage.slice(-6);
  const local = name => localName(name, webDir);
  const original = name => path.join(root, local(name));
  const next = name => path.join(stage, "after", local(name));
  let applying = false;
  try {
    let done = 0;
    const downloads = changes.filter(f => f.sha);
    report("downloading", 0, downloads.length);
    await pool(downloads, 4, async f => {
      const bytes = await download(f);
      if (bytes.length !== f.size || gitHash(bytes) !== f.sha) throw new Error("下载校验失败，请重试。文件为 " + f.name);
      const file = next(f.name);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, bytes, { flag: "wx" });
      report("downloading", ++done, downloads.length);
    });
    report("verifying");
    const stats = await verifyBundle(files, name => changed.has(name) ? next(name) : original(name));
    await checkFolders(root, webDir);
    await pool(files, 6, async f => {
      const file = original(f.name);
      if (await fingerprint(file, f) !== f.before) throw new Error("本地文件已变化，请重新检查更新。");
      if (f.before && changed.has(f.name)) {
        const save = path.join(stage, "before", local(f.name));
        await fs.mkdir(path.dirname(save), { recursive: true });
        await fs.copyFile(file, save);
      }
    });
    await fs.writeFile(path.join(stage, "version.json"), JSON.stringify({ release, pid: process.pid, files }, null, 1));
    await fs.rename(stage, pending);
    applying = true;
    report("applying", 0, changes.length);
    done = 0;
    for (const f of changes) {
      const dest = original(f.name);
      if (f.sha) await fs.rename(path.join(pending, "after", local(f.name)), dest);
      else await fs.unlink(dest);
      report("applying", ++done, changes.length);
    }
    await fs.rename(pending, path.join(work, backup));
    return { ...stats, backup: WORK + "/" + backup, restart: ["serve.mjs", "paths.mjs", "update.mjs", "update-files.mjs"].some(f => changed.has(f)) };
  } catch (error) {
    if (applying) {
      try { await recoverUpdate(root, webDir, true); }
      catch { throw new Error("恢复未完成。请关闭占用文件的程序，重新启动题库以继续恢复。"); }
      throw new Error("写入失败，已恢复原版本。请检查目录权限和文件占用后重试。");
    }
    // stage 是本次由 mkdtemp 在题库私有目录内创建的唯一临时目录。
    if (path.dirname(stage) === work && /^stage-[a-zA-Z0-9]{6}$/.test(path.basename(stage))) {
      await fs.rm(stage, { recursive: true, force: true }).catch(() => {});
    }
    throw error;
  }
}
