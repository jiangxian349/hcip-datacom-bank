// 从米舒刷题（yijiaoke.com）重新抓取题库 → 写入 data/*.json
// 用法（需要先登录 yijiaoke.com 并把页面留在 ego 浏览器里）：
//   在项目根目录执行使用说明中的命令。
// 抓完后执行  node build.mjs  重新生成 docs/bank.json 与本地图片。
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

const OUT = fileURLToPath(new URL("./data/", import.meta.url));
await fs.mkdir(OUT, { recursive: true });

// 1) 接管已有空间（优先复用你正在登录的那个窗口）
const spaces = await listTaskSpaces();
const target = spaces.find((s) => (s.recentTabTitles || []).some((t) => /米舒刷题/.test(t))) || spaces[0];
let task;
if (!target) {
  task = await taskSpace("米舒题库同步");
} else if (target.ownership === "user") {
  task = await claimTaskSpace(target.id);
} else if (target.ownership === "agent" || target.ownership === "agentDelegatedToUser") {
  task = await takeOverTaskSpace(target.id).catch(() => claimTaskSpace(target.id));
} else {
  task = await taskSpace(target.id);
}

const tabs = await task.tabs();
const hit = tabs.find((t) => /yijiaoke\.com/.test(t.url || ""));
const page = hit ? (hit.label ? task.page(hit.label) : await task.adopt(hit.page)) : await task.newPage();
if (!/yijiaoke\.com/.test(await page.url())) {
  await page.goto("https://yijiaoke.com/my-exams", { timeout: 40000 });
}
const token = await page.evaluate(() => localStorage.getItem("examkit_token"));
if (!token) throw new Error("未登录：先在 ego 浏览器里登录 yijiaoke.com");

// 2) 拉取我的题库列表
const subs = await page.evaluate(async () => {
  const token = localStorage.getItem("examkit_token");
  const r = await fetch("/api/app/my-subjects", { headers: { Authorization: "Bearer " + token } });
  const j = await r.json();
  const flat = [];
  const walk = (n) => {
    if (!n) return;
    if (Array.isArray(n)) return n.forEach(walk);
    const id = n.subjectId || n.id;
    if (id && (n.name || n.nameZh || n.subjectName)) flat.push({ id, name: n.nameZh || n.name || n.subjectName });
    Object.values(n).forEach((v) => (typeof v === "object" ? walk(v) : null));
  };
  walk(j.data);
  return flat;
});
console.log("题库:", subs);

// 3) 逐题库抓取全部题目
for (const s of subs) {
  const info = await page.evaluate(async ({ sid }) => {
    const token = localStorage.getItem("examkit_token");
    const H = { "content-type": "application/json", Authorization: "Bearer " + token };
    const res = await (await fetch("/api/app/practice/start", { method: "POST", headers: H, body: JSON.stringify({ subjectId: sid, mode: "SEQUENCE", pageSize: 20 }) })).json();
    const d = res.data || {};
    return { ok: res.success, progressId: d.progressId, ids: d.questionIds, total: d.totalCount, subjectInfo: d.subjectInfo };
  }, { sid: s.id });
  if (!info.ok) {
    console.log("跳过（未激活或无权限）:", s.name);
    continue;
  }
  const questions = [];
  for (let i = 0; i < info.ids.length; i += 50) {
    const chunk = info.ids.slice(i, i + 50);
    const got = await page.evaluate(async ({ progressId, chunk }) => {
      const token = localStorage.getItem("examkit_token");
      const r = await fetch("/api/app/practice/questions/batch", {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ progressId, ids: chunk }),
      });
      return await r.json();
    }, { progressId: info.progressId, chunk });
    if (got.success) questions.push(...got.data);
  }
  await fs.writeFile(OUT + s.id + ".json", JSON.stringify({
    subjectId: s.id, subjectInfo: info.subjectInfo, totalCount: info.total, progressId: info.progressId,
    extractedAt: new Date().toISOString(), questions,
  }, null, 1), "utf8");
  console.log(s.name, "→", questions.length, "题");
}
console.log("完成。接着运行: node build.mjs");
