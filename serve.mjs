import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(ROOT, "docs");
const PORT = Number(process.env.PORT || 7788);
const HOST = "127.0.0.1";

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
    if (p === "/" || p === "") p = "/index.html";
    const full = path.join(WEB, path.normalize(p).replace(/^([/\\])+/, ""));
    if (!full.startsWith(WEB)) {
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

server.listen(PORT, HOST, () => {
  console.log("本地题库已启动: http://" + HOST + ":" + PORT);
});
