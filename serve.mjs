import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(ROOT, "docs");
const PORT = Number(process.env.PORT || 7788);
const HOST = "127.0.0.1";

// 同一浏览器的多个标签页共用一条连接。页面刷新时给新连接留出时间。
const sessions = new Set();
let idleTimer;
function stopWhenIdle(delay) {
  clearTimeout(idleTimer);
  if (sessions.size) return;
  idleTimer = setTimeout(() => {
    if (sessions.size) return;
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

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://" + HOST);
    let p = decodeURIComponent(url.pathname);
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
    const full = path.resolve(WEB, p.replace(/^([/\\])+/, ""));
    if (!full.startsWith(WEB + path.sep)) {
      res.writeHead(403).end("forbidden");
      return;
    }
    const buf = await fs.readFile(full);
    const type = MIME[path.extname(full).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, {
      "content-type": type,
      "cache-control": type.startsWith("image/") ? "public, max-age=86400" : "no-cache",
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
  stopWhenIdle(45000);
  console.log("本地题库已启动: http://" + HOST + ":" + PORT);
});
