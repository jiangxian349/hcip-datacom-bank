(function () {
  "use strict";

  const app = window.App;
  const { icon, esc } = app.util;
  const repo = "https://github.com/jiangxian349/hcip-datacom-bank";
  const noticeKey = "hcip3.updateNotice";
  const fmt = n => n.toLocaleString("zh-CN");
  const date = value => new Date(value).toLocaleString("zh-CN", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false
  });

  function size(bytes) {
    return bytes < 1048576 ? Math.max(1, Math.ceil(bytes / 1024)) + " KB" : (bytes / 1048576).toFixed(1) + " MB";
  }

  function localInfo() {
    if (!Array.isArray(app.bank?.subjects)) return "待修复";
    const subjects = app.bank.subjects;
    const count = subjects.reduce((n, s) => n + s.questions.length, 0);
    return subjects.length + " 科 · " + fmt(count) + " 题 · " + fmt(app.bank.imageCount) + " 张配图";
  }

  function releaseInfo(release) {
    const href = release.index ? repo + "/tree/main" : repo + "/commit/" + release.sha;
    const label = release.index ? "发布清单" : release.sha.slice(0, 8);
    return '<div class="update-release"><strong>' + esc(release.title) + '</strong>'
      + '<div><time>' + esc(date(release.date)) + '</time><a href="' + esc(href)
      + '" target="_blank" rel="noopener noreferrer">GitHub · ' + esc(label) + '</a></div></div>';
  }

  async function request(action, token) {
    const headers = { "X-Quiz-Update": "1" };
    if (token) headers["X-Quiz-Token"] = token;
    let data;
    try {
      const res = await fetch("/__update/" + action, {
        method: action === "status" ? "GET" : "POST", cache: "no-store", headers,
        signal: action === "install" ? undefined : AbortSignal.timeout(action === "status" ? 4000 : 115000)
      });
      data = await res.json();
      if (!res.ok && !data.error) throw new Error();
    } catch {
      throw new Error("未能连接本机服务。请关闭全部题库页面，等待几秒后再双击“启动题库.vbs”。");
    }
    if (data.error) throw new Error(data.error);
    return data;
  }

  function reload(message) {
    try { sessionStorage.setItem(noticeKey, message); } catch {}
    location.reload();
  }

  function open() {
    const dialog = document.createElement("dialog");
    dialog.className = "quiz-update";
    dialog.setAttribute("aria-labelledby", "update-title");
    dialog.setAttribute("aria-describedby", "update-note");
    (document.querySelector("#modal.show") || document.body).append(dialog);
    let installing = false, checked, timer, finished = false;

    function show(symbol, title, detail, note, action, label, dismiss = "关闭") {
      dialog.innerHTML = '<div class="update-head"><span class="update-icon ' + symbol + '">' + icon(symbol) + '</span>'
        + '<div><h3 id="update-title">' + title + '</h3><p>' + (app.desktop ? '本机版' : '网页版') + ' · ' + localInfo() + '</p></div></div>'
        + detail + '<p id="update-note" role="status">' + esc(note) + '</p>'
        + '<footer>' + (dismiss ? '<button type="button" class="btn" data-update="close">' + dismiss + '</button>' : '')
        + (action ? '<button type="button" class="btn filled" data-update="' + action + '">' + label + '</button>' : '') + '</footer>';
      if (dialog.open) (dialog.querySelector("button") || dialog).focus({ preventScroll: true });
    }

    function fail(error, title) {
      show("warning", title, "", error.message, "check", "重新检查");
    }

    function paused() {
      if (!app.hasPendingExam()) return false;
      show("exam", "有一场考试未交卷", checked?.release ? releaseInfo(checked.release) : "",
        "为避免题目在考试中途变化，请先交卷，再回来检查更新。", null, null, "知道了");
      return true;
    }

    async function check() {
      checked = null;
      show("refresh", "正在检查更新", "", app.desktop ? "正在比对 GitHub 上的程序、题库和配图…" : "正在检查网页版本…");
      try {
        if (!app.desktop) return await checkPage();
        checked = await request("check");
        if (!dialog.open) return;
        const details = releaseInfo(checked.release);
        if (!checked.token) {
          if (app.generation && app.generation !== checked.generation) {
            if (!paused()) show("refresh", "新版已安装", details,
              app.hasDrafts() ? "刷新会清除未提交的草稿，建议先完成当前作答。" : "刷新当前页面即可使用新版，学习记录会保留。",
              "reload", "刷新页面", "稍后");
            return;
          }
          show("check", "已是最新版本", details, checked.release.index
            ? "GitHub 接口暂不可用。已通过仓库发布清单核对，所有文件均一致。"
            : "程序、题库和配图均与 GitHub 主分支一致。", null, null, "完成");
          return;
        }
        if (paused()) return;
        const { program, bank, images, bytes } = checked.summary;
        const changes = [[program, "程序"], [bank, "题库"], [images, "配图"]]
          .filter(([n]) => n).map(([n, name]) => name + " " + n + " 项").join(" · ");
        const detail = details + '<p class="update-changes"><span>' + changes + '</span>'
          + (bytes ? '<b>' + size(bytes) + '</b>' : '') + '</p>';
        const note = app.hasDrafts()
          ? "当前有未提交的草稿。更新后可先返回练习，提交草稿后再刷新。"
          : "更新前会备份被替换的文件。完成后自动刷新，保留学习记录和设置。";
        show("download", "发现可用更新", detail, note, "install", "立即更新", "稍后");
      } catch (error) { if (dialog.open) fail(error, "检查更新失败"); }
    }

    // GitHub Pages 由仓库自动部署，浏览器只需重新加载当前站点，不能写入本机目录。
    async function checkPage() {
      if (location.hostname !== "jiangxian349.github.io") {
        show("network", "由本机服务提供题库", "", "请在电脑上双击“启动题库.vbs”，进入设置检查更新。电脑更新完成后，在这里刷新即可。", "reload", "刷新页面");
        return;
      }
      const res = await fetch("bank.json?t=" + Date.now(), { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(20000) })
        .catch(() => null);
      if (!res?.ok) throw new Error("无法连接在线题库，请检查网络后重试。");
      const stamp = res.headers.get("Last-Modified") || res.headers.get("ETag");
      // 同一批 Pages 文件在不同节点的 Last-Modified 可能相差几秒。
      if (stamp && (stamp === app.bankStamp || Math.abs(Date.parse(stamp) - Date.parse(app.bankStamp)) < 10000)) {
        show("check", "已是最新版本", "", "当前页面与 GitHub Pages 已发布的版本一致。", null, null, "完成");
      } else if (!paused()) {
        show("refresh", "刷新在线题库", "", "将从 GitHub Pages 重新加载程序和题库。学习记录会保留，未提交的练习草稿会清空。", "reload", "刷新页面", "稍后");
      }
    }

    async function progress() {
      try {
        const p = (await request("status")).progress;
        if (!p || !installing || !dialog.open) return;
        const labels = { checking: "正在确认最新版本", downloading: "正在下载", verifying: "正在校验文件并备份", applying: "正在安装" };
        const bar = dialog.querySelector("progress");
        if (p.total) { bar.max = p.total; bar.value = p.done; }
        else bar.removeAttribute("value");
        dialog.querySelector("#update-note").textContent = labels[p.phase] + (p.total ? " · " + p.done + " / " + p.total : "…");
      } catch {} // 进度请求偶尔失败时，仍以安装请求的最终结果为准。
    }

    async function install() {
      if (installing || !checked?.token || paused()) return;
      installing = true;
      show("download", "正在更新", '<progress aria-label="更新进度"></progress>', "正在确认最新版本…", null, null, "");
      timer = setInterval(progress, 450);
      try {
        const result = await request("install", checked.token);
        const message = (result.release.index ? "更新完成" : "已更新至 " + result.release.sha.slice(0, 8)) + " · " + result.subjects + " 科 " + fmt(result.questions) + " 题"
          + (result.restart ? "。后台服务将在下次启动时生效。" : "");
        if (app.hasDrafts() || app.hasPendingExam() || !dialog.open) {
          finished = true;
          show("check", "更新完成", releaseInfo(result.release), "请先完成当前作答，再刷新页面使用新版。", null, null, "返回练习");
        } else reload(message);
      } catch (error) { fail(error, "未能完成更新"); }
      finally { clearInterval(timer); installing = false; }
    }

    dialog.addEventListener("keydown", e => e.stopPropagation());
    dialog.addEventListener("cancel", e => { if (installing) e.preventDefault(); });
    dialog.addEventListener("close", () => { clearInterval(timer); dialog.remove(); });
    dialog.addEventListener("click", e => {
      e.stopPropagation();
      if (installing) return;
      const action = e.target.closest("button")?.dataset.update;
      if (action === "close") {
        dialog.close();
        if (finished) window.QuizSettings.close();
      }
      if (action === "check") check();
      if (action === "install") install();
      if (action === "reload" && !paused()) location.reload();
    });
    check();
    dialog.showModal();
  }

  app._bootHooks.push(function () {
    try {
      const notice = sessionStorage.getItem(noticeKey);
      sessionStorage.removeItem(noticeKey);
      if (notice) app.util.toast(notice, 5500);
    } catch {}
  });
  // 仅用于公开网页。Pages 较慢时，按已部署清单中的对象 ID 从同一仓库读取题库。
  async function loadOnlineBank(primary, controller) {
    let timer;
    const signal = controller.signal;
    const timeout = setTimeout(() => controller.abort(), 120000);
    const fallback = new Promise(resolve => {
      timer = setTimeout(resolve, 8000);
      primary.catch(resolve);
    }).then(async () => {
      document.getElementById("stage").innerHTML = '<div class="card"><p class="empty" role="status">正在从 GitHub 加载题库，请稍候…</p></div>';
      const index = await fetch("update-index.json", { cache: "no-cache", signal });
      const record = (await index.json()).files.find(([name]) => name === "docs/bank.json");
      if (!record || !/^[a-f0-9]{40}$/.test(record[1])) throw new Error("备用清单无效");
      const res = await fetch("https://api.github.com/repos/jiangxian349/hcip-datacom-bank/git/blobs/" + record[1], {
        headers: { Accept: "application/vnd.github.raw+json" }, credentials: "omit", signal,
      });
      if (!res.ok) throw new Error("GitHub 下载失败");
      const data = await res.arrayBuffer();
      const blob = new Blob(["blob " + data.byteLength + "\0", data]);
      const hash = await crypto.subtle.digest("SHA-1", await blob.arrayBuffer());
      const hex = Array.from(new Uint8Array(hash), v => v.toString(16).padStart(2, "0")).join("");
      if (data.byteLength !== record[2] || hex !== record[1]) throw new Error("备用题库校验失败");
      const bank = JSON.parse(new TextDecoder().decode(data));
      app.bankStamp = index.headers.get("Last-Modified");
      return bank;
    });
    try { return await Promise.any([primary, fallback]); }
    finally { clearTimeout(timer); clearTimeout(timeout); controller.abort(); }
  }

  window.QuizUpdate = { open, loadOnlineBank };
})();
