import { randomUUID } from "node:crypto";
import http from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { gitHash, inspectFiles, installFiles, recoverUpdate } from "./update-files.mjs";

const REPO = "jiangxian349/hcip-datacom-bank";
const API = "https://api.github.com/repos/" + REPO;
const RAW = "https://raw.githubusercontent.com/" + REPO;
const PAGES = "https://jiangxian349.github.io/hcip-datacom-bank/";
const INDEX = "docs/update-index.json";
const HASH = /^[a-f0-9]{40}$/;
const TTL = 15 * 60 * 1000;
class Unavailable extends Error {}

async function download(url, limit) {
  if (!globalThis.fetch) throw new Error("在线更新需要 Node.js 18 或更高版本，请升级 Node.js。");
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url, {
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(limit > 8 * 1024 * 1024 ? 45000 : 12000),
        headers: { "User-Agent": "Local-Quiz-Updater", Accept: url.startsWith(API) ? "application/vnd.github+json" : "*/*" },
      });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 403 || response.status === 429) {
          throw new Unavailable("GitHub 暂时限制了访问，请稍后再试。");
        }
        throw new Unavailable("GitHub 下载失败（HTTP " + response.status + "），请稍后重试。");
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > limit) throw new Error("GitHub 返回的文件超过预期大小，已停止更新。");
        chunks.push(chunk);
      }
      return Buffer.concat(chunks, size);
    } catch (error) {
      if (!(error instanceof TypeError) && error.name !== "TimeoutError") throw error;
      if (!attempt) { await delay(500); continue; }
      throw new Unavailable("无法连接 GitHub，请检查网络或代理后重试。离线练习仍可使用。");
    }
  }
}

async function metadata(route, limit) {
  const data = await download(API + route, limit);
  try { return JSON.parse(data); }
  catch { throw new Error("GitHub 返回的版本信息无法读取，请稍后重试。"); }
}

async function latest() {
  const [head] = await metadata("/commits?sha=main&per_page=1", 256 * 1024);
  const sha = head?.sha, tree = head?.commit?.tree?.sha, date = head?.commit?.committer?.date;
  if (!HASH.test(sha) || !HASH.test(tree) || !Number.isFinite(Date.parse(date))) {
    throw new Error("未能确认 GitHub 最新版本。");
  }
  return { sha, tree, date, title: String(head.commit.message).split("\n")[0].slice(0, 140) };
}

async function rawFile(release, file) {
  const remote = file.name.split("/").map(encodeURIComponent).join("/");
  const url = release.index ? RAW + "/main/" + remote + "?v=" + file.sha : RAW + "/" + release.sha + "/" + remote;
  try { return await download(url, file.size); }
  catch (error) {
    if (!(error instanceof Unavailable) || !remote.startsWith("docs/")) throw error;
    // Pages 可能比 main 晚几分钟，只有与已确认的文件哈希一致时才会安装。
    return download(PAGES + remote.slice(5) + "?v=" + file.sha, file.size);
  }
}

// 共享网络用尽匿名 API 配额时，仍可用同一仓库随版本发布的文件清单。
async function publishedIndex() {
  const suffix = "?t=" + Date.now();
  const limit = 4 * 1024 * 1024;
  let data;
  try { data = await download(RAW + "/main/" + INDEX + suffix, limit); }
  catch (error) {
    if (!(error instanceof Unavailable)) throw error;
    data = await download(PAGES + "update-index.json" + suffix, limit);
  }
  const { date, files } = JSON.parse(data);
  if (!Array.isArray(files) || !Number.isFinite(Date.parse(date))) throw new Error("GitHub 备用更新清单不完整。");
  const release = { index: true, date, sha: gitHash(data), title: "程序、题库与离线配图" };
  const entries = files.concat([[INDEX, release.sha, data.length]]).map(([path, sha, size]) => ({
    type: "blob", mode: "100644", path, sha, size,
  }));
  return { release, entries, data };
}

async function snapshot(cached) {
  try {
    const release = await latest();
    if (!cached?.release.index && cached?.release.tree === release.tree) return { release, entries: cached.entries };
    const tree = await metadata("/git/trees/" + release.tree + "?recursive=1", 8 * 1024 * 1024);
    if (tree.sha !== release.tree || tree.truncated !== false || !Array.isArray(tree.tree)) {
      throw new Error("GitHub 文件清单不完整，暂时无法更新。");
    }
    return { release, entries: tree.tree };
  } catch (error) {
    if (!(error instanceof Unavailable)) throw error;
    return publishedIndex();
  }
}

// 检查结果只留在本进程内。浏览器只能确认已检查的版本，不能指定下载地址或写入路径。
export function createUpdater(root, webDir) {
  let plan, cached, busy = false, progress = null;
  const report = (phase, done = 0, total = 0) => { progress = { phase, done, total }; };
  return {
    get busy() { return busy; },
    get progress() { return progress; },
    recover() { return recoverUpdate(root, webDir); },
    async run(action, token) {
      if (busy) throw new Error("另一个页面正在检查或更新，请稍后重试。");
      busy = true;
      let restoreProxy;
      try {
        // Node.js 24+ 可直接沿用电脑环境变量里的 HTTPS 代理。
        restoreProxy = http.setGlobalProxyFromEnv?.();
        report("checking");
        if (action === "check") {
          plan = null;
          const { release, entries } = await snapshot(cached);
          if (!release.index) cached = { release, entries };
          report("comparing");
          const files = await inspectFiles(root, webDir, entries, release.index ? release.date : null);
          const changes = files.filter(f => f.before !== f.sha);
          const summary = { program: 0, bank: 0, images: 0, bytes: 0 };
          for (const f of changes) {
            summary[f.kind]++;
            summary.bytes += f.size;
          }
          if (changes.length) plan = { token: randomUUID(), expires: Date.now() + TTL, release, files };
          return { release, summary, token: plan?.token };
        }

        const selected = plan;
        if (action !== "install" || !selected || selected.token !== token || Date.now() > selected.expires) {
          throw new Error("这次检查已失效，请重新检查更新。");
        }
        plan = null;
        const { release, files } = selected;
        let published = null;
        if (release.index) published = await publishedIndex();
        else {
          try {
            if ((await latest()).sha !== release.sha) throw new Error("GitHub 刚有新提交，请重新检查更新。");
          } catch (error) {
            if (!(error instanceof Unavailable)) throw error;
            published = await publishedIndex();
          }
        }
        const expected = release.index ? release.sha : files.find(f => f.name === INDEX)?.sha;
        if (published && published.release.sha !== expected) throw new Error("发布清单已变化，请重新检查更新。");
        const getFile = f => published && f.name === INDEX ? published.data : rawFile(release, f);
        const result = await installFiles(root, webDir, release, files, getFile, report);
        return { release, ...result };
      } finally {
        busy = false;
        progress = null;
        restoreProxy?.();
      }
    },
  };
}
