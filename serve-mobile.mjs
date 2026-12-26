import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(ROOT, "docs");
const BASE_PORT = Number(process.env.PORT || 7789);
const HOST = process.env.HOST || "0.0.0.0";
const AUTO_OPEN = process.argv.includes("--open");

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

function getLanAddresses() {
  const nets = os.networkInterfaces();
  const list = [];
  for (const [name, addrs] of Object.entries(nets)) {
    for (const a of addrs || []) {
      if (a.family !== "IPv4" || a.internal) continue;
      const low = name.toLowerCase();
      const isVirtual = /vmware|vmnet|vethernet|virtualbox|vbox|hyper-v|docker|wsl|tailscale|clash|utun|tun|tap/i.test(low) || a.address.startsWith("192.168.56.");
      const isHotspot = /本地连接\*|hotspot|ap/i.test(low) || a.address === "192.168.137.1";
      const isWifi = /wlan|wi-fi|wifi|en0|wlp/i.test(low);
      let score = 50;
      let tag = "局域网";
      if (isVirtual) { score = 10; tag = "虚拟网卡"; }
      else if (isWifi) { score = 100; tag = "推荐 · Wi-Fi"; }
      else if (isHotspot) { score = 85; tag = "电脑热点"; }
      else { score = 90; tag = "有线/局域网"; }
      list.push({ name, address: a.address, tag, score, isVirtual });
    }
  }
  list.sort((a, b) => b.score - a.score || a.address.localeCompare(b.address));
  return list;
}

function openBrowser(url) {
  try {
    if (process.platform === "win32") {
      spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
    } else if (process.platform === "darwin") {
      spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
    } else {
      spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
    }
  } catch {}
}

function renderMobileGuide(port) {
  const addrs = getLanAddresses();
  const preferred = addrs.filter((x) => !x.isVirtual);
  const showList = preferred.length ? preferred : addrs;
  const cards = showList.map((x) => {
    const u = "http://" + x.address + ":" + port;
    return `<div class="card"><div class="meta"><span class="tag">${x.tag}</span><span class="nic">${x.name}</span></div><div class="url"><a href="${u}" target="_blank">${u}</a></div><button class="btn" onclick="copyUrl('${u}', this)">复制网址</button></div>`;
  }).join("");
  const fallback = cards || `<div class="card">未检测到局域网 IPv4，请确认设备已连接 Wi-Fi 或开启热点。本机可访问 <a href="http://127.0.0.1:${port}">http://127.0.0.1:${port}</a></div>`;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>手机访问引导 · HCIP 本地题库</title><style>
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;background:#f6f5f1;color:#1f2328;margin:0;padding:24px;}
.wrap{max-width:680px;margin:0 auto;}
h1{font-size:22px;margin:0 0 8px;} .sub{color:#57606a;margin:0 0 20px;font-size:14px;}
.card{background:#fff;border:1px solid #e1e4e8;border-radius:12px;padding:16px;margin-bottom:12px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;}
.meta{display:flex;align-items:center;gap:8px;width:100%;font-size:12px;color:#57606a;}
.tag{background:#e8f3ff;color:#0969da;padding:2px 8px;border-radius:99px;font-weight:600;}
.url{font-size:18px;font-weight:700;word-break:break-all;} .url a{color:#0969da;text-decoration:none;}
.btn{background:#1f2328;color:#fff;border:0;border-radius:8px;padding:8px 14px;cursor:pointer;font-size:13px;}
.btn.primary{background:#0969da;text-decoration:none;display:inline-block;}
.tips{background:#fff;border:1px solid #e1e4e8;border-radius:12px;padding:16px;margin-top:18px;font-size:13px;line-height:1.7;color:#444;}
code{background:#f0f2f5;padding:2px 6px;border-radius:4px;font-family:Consolas,monospace;}
</style></head><body><div class="wrap">
<h1>HCIP 本地题库 · 手机局域网服务</h1>
<p class="sub">手机与电脑连接同一个 Wi-Fi（或连电脑热点），在手机浏览器输入下面任意网址即可直接刷题。</p>
${fallback}
<div style="margin-top:16px;"><a class="btn primary" href="/">直接进入题库 →</a></div>
<div class="tips"><b>手机打不开怎么办？</b><br>
1. 确认手机和电脑在同一个 Wi-Fi，且路由器未开启「AP 隔离」（校园网/公司网常开隔离，可改用电脑开热点或手机开热点给电脑连）。<br>
2. Windows 防火墙如拦截，在管理员 PowerShell 执行：<br>
<code>netsh advfirewall firewall add rule name="HCIP-Mobile-${port}" dir=in action=allow protocol=TCP localport=${port}</code><br>
3. 刷题进度保存在各自浏览器本地，可在题库右上角「⚙ 设置」中导出/导入 JSON 备份。</div>
</div><script>function copyUrl(u,b){navigator.clipboard&&navigator.clipboard.writeText(u).then(function(){var t=b.textContent;b.textContent="已复制";setTimeout(function(){b.textContent=t;},1500);});}</script></body></html>`;
}

let activePort = BASE_PORT;

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    let p = decodeURIComponent(url.pathname);
    // 手机服务由用户手动关闭，不需要桌面端的标签页连接。
    if (p === "/__session") return res.writeHead(204).end();
    if (p === "/__mobile") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
      res.end(renderMobileGuide(activePort));
      return;
    }
    if (p === "/__health") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache" });
      res.end(JSON.stringify({ ok: true, port: activePort, host: HOST, lan: getLanAddresses() }));
      return;
    }
    if (p === "/" || p === "") p = "/index.html";
    const full = path.resolve(WEB, path.normalize(p).replace(/^([/\\])+/, ""));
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
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("404 " + req.url);
  }
});

function listenTry() {
  server.once("error", (err) => {
    if (err.code === "EADDRINUSE" && activePort < BASE_PORT + 20) {
      activePort++;
      listenTry();
    } else {
      console.error("启动失败:", err.message);
      process.exit(1);
    }
  });
  server.listen(activePort, HOST, () => {
    const addrs = getLanAddresses();
    const preferred = addrs.filter((x) => !x.isVirtual);
    console.log("================================================");
    console.log("  HCIP 本地题库 · 手机/局域网服务已启动");
    console.log("  本机访问:   http://127.0.0.1:" + activePort);
    console.log("  连接引导页: http://127.0.0.1:" + activePort + "/__mobile");
    if (preferred.length) {
      console.log("  手机浏览器输入以下地址（同 Wi-Fi / 热点）:");
      for (const a of preferred) {
        console.log("    [" + a.tag + "] http://" + a.address + ":" + activePort + "  (" + a.name + ")");
      }
    }
    console.log("  关闭本窗口即可停止服务");
    console.log("================================================");
    if (AUTO_OPEN) openBrowser("http://127.0.0.1:" + activePort + "/__mobile");
  });
}

listenTry();
