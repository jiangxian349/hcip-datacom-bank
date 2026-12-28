import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import http from "node:http";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { gunzipSync } from "node:zlib";
import { gitHash, inspectFiles, installFiles, recoverUpdate } from "./update-files.mjs";

const REPO = "jiangxian349/hcip-datacom-bank";
const API = "https://api.github.com/repos/" + REPO;
const RAW = "https://raw.githubusercontent.com/" + REPO;
const PAGES = "https://jiangxian349.github.io/hcip-datacom-bank/";
const INDEX = "docs/update-index.json";
const HASH = /^[a-f0-9]{40}$/;
const TTL = 15 * 60 * 1000;
class Unavailable extends Error {}

// 只在用户主动更新时读取已启用的 Windows 手动代理。显式配置的环境变量优先。
async function useProxy() {
  if (!http.setGlobalProxyFromEnv) return;
  if (process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy) {
    return http.setGlobalProxyFromEnv();
  }
  if (process.platform !== "win32" || !process.env.SystemRoot) return;
  const reg = path.join(process.env.SystemRoot, "System32", "reg.exe");
  const key = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings";
  const query = async name => (await promisify(execFile)(reg, ["query", key, "/v", name], {
    windowsHide: true, timeout: 2000,
  })).stdout;
  try {
    if (!/ProxyEnable\s+REG_DWORD\s+0x1\s*$/i.test(await query("ProxyEnable"))) return;
    const value = (await query("ProxyServer")).match(/ProxyServer\s+REG_SZ\s+(.+)/i)?.[1]?.trim();
    const proxy = value?.includes("=") ? value.match(/(?:^|;)\s*https=([^;]+)/i)?.[1] : value;
    if (!proxy || !/^(?:https?:\/\/)?(?:[\w.-]+|\[[\da-f:]+\]):\d{1,5}$/i.test(proxy)) return;
    return http.setGlobalProxyFromEnv({ HTTPS_PROXY: proxy.includes("://") ? proxy : "http://" + proxy });
  } catch { /* 注册表不可读时使用 Node.js 默认的网络设置。 */ }
}

async function download(url, limit, retries = 0) {
  if (!globalThis.fetch) throw new Error("在线更新需要 Node.js 18 或更高版本，请升级 Node.js。");
  const accept = url.startsWith(API + "/git/blobs/") ? "application/vnd.github.raw+json"
    : url.startsWith(API) ? "application/vnd.github+json" : "*/*";
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    let timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(url, {
        cache: "no-store", redirect: "error", signal: controller.signal,
        headers: { "User-Agent": "Local-Quiz-Updater", Accept: accept },
      });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 403 || response.status === 429) {
          throw new Unavailable("GitHub 暂时限制了访问，请稍后再试。");
        }
        throw new Unavailable("GitHub 下载失败（HTTP " + response.status + "），请稍后重试。");
      }
      // 慢速网络只要还在传输就继续下载，不用固定总时长截断大题库。
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), 30000);
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        timer.refresh();
        size += chunk.length;
        if (size > limit) throw new Error("GitHub 返回的文件超过预期大小，已停止更新。");
        chunks.push(chunk);
      }
      return Buffer.concat(chunks, size);
    } catch (error) {
      if (!(error instanceof TypeError) && !controller.signal.aborted) throw error;
      if (attempt < retries) { await delay(500); continue; }
      throw new Unavailable("无法连接 GitHub，请检查网络或代理后重试。离线练习仍可使用。");
    } finally { clearTimeout(timer); }
  }
}

async function metadata(route, limit) {
  const data = await download(API + route, limit, 1);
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

function fileDownloader(release, published) {
  let rawAvailable = !published?.fromPages;
  return async file => {
    if (published && file.name === INDEX) return published.data;
    const remote = file.name.split("/").map(encodeURIComponent).join("/");
    const raw = release.index ? RAW + "/main/" + remote + "?v=" + file.sha : RAW + "/" + release.sha + "/" + remote;
    const compressed = !remote.startsWith("docs/");
    const pages = PAGES + (compressed ? "updates/" + remote + ".gz" : remote.slice(5)) + "?v=" + file.sha;
    const sources = [pages, API + "/git/blobs/" + file.sha];
    // 当前网络若连不上 Raw，后面的文件先走 Pages 或仓库的 Git Blob 接口。
    if (rawAvailable) sources.unshift(raw);
    else sources.push(raw);
    for (const url of sources) {
      try {
        const limit = url === pages ? file.size + 65536 : file.size;
        let data = await download(url, limit, url === sources.at(-1) || (url === pages && published?.fromPages) ? 1 : 0);
        if (url === raw) rawAvailable = true;
        if (url === pages && compressed && data[0] === 0x1f && data[1] === 0x8b) {
          try { data = gunzipSync(data, { maxOutputLength: file.size }); }
          catch { continue; }
        }
        // Pages 可能还在部署，不能用旧文件替代已经确认的版本。
        if (url === pages && gitHash(data) !== file.sha) continue;
        return data;
      } catch (error) {
        if (!(error instanceof Unavailable)) throw error;
        if (url === raw) rawAvailable = false;
        if (url === sources.at(-1)) throw error;
      }
    }
  };
}

// 共享网络用尽匿名 API 配额时，仍可用同一仓库随版本发布的文件清单。
async function publishedIndex(preferPages = false) {
  const suffix = "?t=" + Date.now();
  const limit = 4 * 1024 * 1024;
  const pages = PAGES + "update-index.json" + suffix;
  const raw = RAW + "/main/" + INDEX + suffix;
  let data, fromPages = preferPages;
  try { data = await download(fromPages ? pages : raw, limit); }
  catch (error) {
    if (!(error instanceof Unavailable)) throw error;
    fromPages = !fromPages;
    data = await download(fromPages ? pages : raw, limit, 1);
  }
  const { date, files } = JSON.parse(data);
  if (!Array.isArray(files) || !Number.isFinite(Date.parse(date))) throw new Error("GitHub 备用更新清单不完整。");
  const release = { index: true, date, sha: gitHash(data), title: "程序、题库与离线配图" };
  const entries = files.concat([[INDEX, release.sha, data.length]]).map(([path, sha, size]) => ({
    type: "blob", mode: "100644", path, sha, size,
  }));
  return { release, entries, data, fromPages };
}

async function snapshot(cached) {
  try {
    const release = await latest();
    if (cached?.release.tree === release.tree) return { release, entries: cached.entries };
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
        restoreProxy = await useProxy();
        report("checking");
        if (action === "check") {
          plan = null;
          const { release, entries, fromPages } = await snapshot(cached);
          if (!release.index) cached = { release, entries };
          report("comparing");
          const files = await inspectFiles(root, webDir, entries, release.index ? release.date : null);
          const changes = files.filter(f => f.before !== f.sha);
          const summary = { program: 0, bank: 0, images: 0, bytes: 0 };
          for (const f of changes) {
            summary[f.kind]++;
            summary.bytes += f.size;
          }
          if (changes.length) plan = { token: randomUUID(), expires: Date.now() + TTL, release, files, fromPages };
          return { release, summary, token: plan?.token };
        }

        const selected = plan;
        if (action !== "install" || !selected || selected.token !== token || Date.now() > selected.expires) {
          throw new Error("这次检查已失效，请重新检查更新。");
        }
        plan = null;
        const { release, files } = selected;
        let published = null;
        if (release.index) published = await publishedIndex(selected.fromPages);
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
        const getFile = fileDownloader(release, published);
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
