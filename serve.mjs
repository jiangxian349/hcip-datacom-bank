import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { ROOT, WEB_DIR, WEB } from "./paths.mjs";
import { createUpdater } from "./update.mjs";

const PORT = Number(process.env.PORT || 7788);
const HOST = "127.0.0.1";
const updater = createUpdater(ROOT, WEB_DIR);
let startup, currentInstall;
let generation = "0";

// 同一浏览器的多个标签页共用一条连接。页面刷新时给新连接留出时间。
const sessions = new Set();
let idleTimer;
function stopWhenIdle(delay) {
  clearTimeout(idleTimer);
  if (sessions.size || updater.busy) return;
  idleTimer = setTimeout(() => {
    if (sessions.size || updater.busy) return;
    server.close();
    server.closeAllConnections?.();
  }, delay);
}

function followPage(res) {
  clearTimeout(idleTimer);
  sessions.add(res);
  res.on("close", () => {
    sessions.delete(res);
    stopWhenIdle(4000);
  });
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.write("retry: 750\n: ready\n\n");
}

// 保活由服务端负责，后台标签页的定时器降频不会造成误退出。
setInterval(() => {
  for (const page of sessions) page.write(": alive\n\n");
}, 15000).unref();

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function json(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
  }).end(JSON.stringify(data));
}

async function updateRequest(req, res, action) {
  const host = req.headers.host;
  const port = server.address().port;
  if (![HOST + ":" + port, "localhost:" + port].includes(host) ||
      req.headers["x-quiz-update"] !== "1" ||
      (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin")) {
    return json(res, 403, { error: "请在本机题库内操作。" });
  }
  if (action === "status" && req.method === "GET") return json(res, 200, { progress: updater.progress });
  if (req.method !== "POST" || !["check", "install"].includes(action)) {
    return json(res, 405, { error: "不支持的操作。" });
  }
  if (req.headers.origin !== "http://" + host) return json(res, 403, { error: "请求来源无效。" });
  try {
    const starting = action === "install" && !updater.busy;
    const job = updater.run(action, req.headers["x-quiz-token"]);
    if (starting) currentInstall = job.catch(() => {});
    const result = await job;
    if (starting) generation = result.release.sha;
    json(res, 200, { ...result, generation });
  } catch (error) {
    console.error("题库更新：", error.message);
    const message = error.code === "ENOSPC" ? "磁盘空间不足，请清理空间后重试。"
      : error.code ? "无法读取或写入题库，请检查文件权限、占用情况和网络连接。"
      : error instanceof SyntaxError ? "版本数据无法解析，已停止更新。" : error.message;
    json(res, 409, { error: message });
  } finally {
    stopWhenIdle(10000);
  }
}

const server = http.createServer(async (req, res) => {
  try {
    await startup;
    const url = new URL(req.url, "http://" + HOST);
    let p = decodeURIComponent(url.pathname);
    if (p.startsWith("/__update/")) return updateRequest(req, res, p.slice("/__update/".length));
    if (p === "/__desktop") {
      // 启动器用它确认端口上运行的确实是本题库。
      if (url.searchParams.has("launch")) stopWhenIdle(45000);
      res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
      return res.end("local-quiz-desktop-v1");
    }
    if (p === "/__session") {
      if (req.method !== "GET" || req.headers.accept !== "text/event-stream" ||
          (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin")) {
        return res.writeHead(403).end("forbidden");
      }
      return followPage(res);
    }
    if (p === "/" || p === "") p = "/index.html";
    // 其它标签页此时刷新，等本轮文件替换或回滚结束再读取。
    if (updater.progress?.phase === "applying") await currentInstall;
    const full = path.resolve(WEB, p.replace(/^([/\\])+/, ""));
    if (!full.startsWith(WEB + path.sep)) {
      res.writeHead(403).end("forbidden");
      return;
    }
    const type = MIME[path.extname(full).toLowerCase()] || "application/octet-stream";
    if (type.startsWith("image/")) {
      const stat = await fs.stat(full);
      const tag = 'W/"' + stat.size + "-" + stat.mtimeMs + '"';
      res.setHeader("ETag", tag);
      if (req.headers["if-none-match"] === tag) return res.writeHead(304).end();
    }
    const buf = await fs.readFile(full);
    if (p === "/bank.json") {
      res.setHeader("X-Quiz-Desktop", "1");
      res.setHeader("X-Quiz-Generation", generation);
    }
    res.writeHead(200, {
      "content-type": type,
      "cache-control": "no-cache",
      "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff",
    });
    res.end(buf);
  } catch (e) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("404 " + req.url);
  }
});

server.on("error", (error) => {
  if (error.code !== "EADDRINUSE") throw error;
  // 同时双击启动时只保留先监听成功的进程。
  console.error("本地题库端口已被占用: " + PORT);
  process.exitCode = 1;
});
server.listen(PORT, HOST, () => {
  startup = updater.recover();
  startup.catch(error => {
    console.error("无法恢复题库：", error.message);
    server.close();
    process.exitCode = 1;
  });
  stopWhenIdle(45000);
  console.log("本地题库已启动: http://" + HOST + ":" + server.address().port);
});
