// 离线验证。使用合成 GitHub 快照和临时题库，不读写用户的练习记录。
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { createUpdater } from "./update.mjs";
import { inspectFiles, installFiles, recoverUpdate } from "./update-files.mjs";

const sha = "a".repeat(40);
const treeSha = "b".repeat(40);
const q = { id: 1, type: "SINGLE", stem: "测试题", options: [] };
const source = { subjectId: "test", questions: [q] };
const bank = { subjects: [{ id: "test", name: "测试", questions: [q], total: 1 }], imageCount: 1 };
const bytes = new Map();
for (const name of [
  "serve.mjs", "paths.mjs", "update.mjs", "update-files.mjs", "启动题库.vbs",
  "docs/core.js", "docs/settings.js", "docs/update.js", "docs/exam.js",
  "docs/style.css", "docs/cards.css", "docs/settings.css", "docs/exam.css",
]) bytes.set(name, Buffer.from("/* test */\n"));
bytes.set("docs/index.html", Buffer.from('<script src="core.js"></script><script src="update.js"></script>'));
bytes.set("docs/bank.json", Buffer.from(JSON.stringify(bank)));
bytes.set("data/test.json", Buffer.from(JSON.stringify(source)));
bytes.set("docs/img/manifest.json", Buffer.from('{"test":"img/one.png"}'));
bytes.set("docs/img/one.png", Buffer.from("test-image"));
bytes.set("docs/old.css", Buffer.from("/* stale */"));
const hash = data => createHash("sha1").update("blob " + data.length + "\0").update(data).digest("hex");
const tree = () => [...bytes].map(([name, data]) => ({ path: name, mode: "100644", type: "blob", sha: hash(data), size: data.length }));
const release = { sha, tree: treeSha };
const get = f => bytes.get(f.name);
const noOp = () => {};
const parent = await fs.realpath(os.tmpdir());
const testRoot = await fs.mkdtemp(path.join(parent, "quiz-update-test-"));
const realFetch = globalThis.fetch;
let head = sha, truncated = false, limited = false, rawDown = false, pagesOnly = false;
globalThis.fetch = async (url, options) => {
  const api = "https://api.github.com/repos/jiangxian349/hcip-datacom-bank";
  const pages = "https://jiangxian349.github.io/hcip-datacom-bank/";
  const currentTree = hash(Buffer.from(JSON.stringify(tree())));
  if (pagesOnly) {
    if (!url.startsWith(pages)) return new Response(null, { status: 503 });
    const name = url.slice(pages.length).split("?")[0];
    if (name === "update-index.json") {
      return Response.json({ date: "2026-12-28T00:00:00Z", files: tree().map(f => [f.path, f.sha, f.size]) });
    }
    if (name.startsWith("updates/") && name.endsWith(".gz")) {
      return new Response(gzipSync(bytes.get(decodeURIComponent(name.slice(8, -3)))));
    }
    return new Response(bytes.get("docs/" + name));
  }
  if (limited && url.startsWith(api)) return new Response(null, { status: 403 });
  if (rawDown && url.startsWith(pages)) return new Response(null, { status: 404 });
  if (rawDown && url.startsWith("https://raw.githubusercontent.com/")) return new Response(null, { status: 503 });
  if (rawDown && url.startsWith(api + "/git/blobs/")) {
    assert.equal(options.headers.Accept, "application/vnd.github.raw+json");
    const data = [...bytes.values()].find(b => hash(b) === url.split("/").at(-1));
    assert(data);
    return new Response(data);
  }
  if (limited && url.includes("/main/docs/update-index.json?")) {
    return Response.json({ date: "2026-12-28T00:00:00Z", files: tree().map(f => [f.path, f.sha, f.size]) });
  }
  if (limited && url.includes("/main/docs/img/one.png?")) return new Response(null, { status: 503 });
  if (limited && url.startsWith("https://jiangxian349.github.io/hcip-datacom-bank/img/one.png?v=")) {
    return new Response(bytes.get("docs/img/one.png"));
  }
  if (url === api + "/commits?sha=main&per_page=1") {
    return Response.json([{ sha: head, commit: { tree: { sha: currentTree }, committer: { date: "2026-12-28T00:00:00Z" }, message: "测试" } }]);
  }
  if (url === api + "/git/trees/" + currentTree + "?recursive=1") return Response.json({ sha: currentTree, truncated, tree: tree() });
  const raw = "https://raw.githubusercontent.com/jiangxian349/hcip-datacom-bank/" + sha + "/";
  assert(url.startsWith(raw));
  const data = bytes.get(decodeURIComponent(url.slice(raw.length)));
  assert(data);
  return new Response(data);
};

try {
  for (const web of ["web", "docs"]) {
    const root = path.join(testRoot, web + " 测试");
    const dest = f => path.join(root, f.replace(/^docs\//, web + "/"));
    const read = f => fs.readFile(dest(f), "utf8");
    const write = (f, value) => fs.writeFile(dest(f), value);
    const updater = createUpdater(root, web);
    await fs.mkdir(dest("data/_original"), { recursive: true });
    await fs.mkdir(dest("docs/img"), { recursive: true });
    await write("data/_original/custom.json", "保留");
    await write("hcip-记录-20261228.json", "保留");
    await write("data/my-bank.json", "保留");
    await write("docs/core.js", "/* test */\r\n");
    await write("docs/bank.json", "旧题库");
    const inspect = () => inspectFiles(root, web, tree());
    const plan = await inspect();
    assert.equal(plan.find(f => f.name === "docs/core.js").before, hash(bytes.get("docs/core.js")));
    const ignored = ["../outside", "docs/../outside.js", "data/_original/custom.json", "docs/CON.js", "data/hcip-记录-20261228.json", ".env"];
    const withExtra = tree().concat(ignored.map(name => ({ ...tree()[0], path: name })));
    assert.equal((await inspectFiles(root, web, withExtra)).length, plan.length);
    await assert.rejects(inspectFiles(root, web, tree().map((f, i) => i ? f : { ...f, mode: "120000" })), /清单异常/);
    await assert.rejects(inspectFiles(root, web, tree().slice(1)), /缺少必要/);

    const apply = (getFile, report = noOp) => installFiles(root, web, release, plan, getFile, report);
    await assert.rejects(apply(() => Buffer.from("损坏")), /下载校验失败/);
    await assert.rejects(apply(() => { throw new Error("断网"); }), /断网/);
    assert.equal(await read("docs/bank.json"), "旧题库");
    await assert.rejects(apply(get, (phase, done) => {
      if (phase === "applying" && done === 3) throw new Error("模拟写入失败");
    }), /已恢复原版本/);
    assert.equal(await read("docs/bank.json"), "旧题库");
    await assert.rejects(read("serve.mjs"), { code: "ENOENT" });

    await write("docs/bank.json", "另一个窗口修改了文件");
    await assert.rejects(apply(get), /本地文件已变化/);
    assert.equal(await read("docs/bank.json"), "另一个窗口修改了文件");
    await write("docs/bank.json", "旧题库");
    const image = bytes.get("docs/img/one.png");
    bytes.delete("docs/img/one.png");
    await assert.rejects(installFiles(root, web, release, await inspect(), get, noOp), /缺少配图/);
    bytes.set("docs/img/one.png", image);
    const oldSource = bytes.get("data/test.json");
    bytes.set("data/test.json", Buffer.from('{"subjectId":"test","questions":[]}'));
    await assert.rejects(installFiles(root, web, release, await inspect(), get, noOp), /源数据不一致/);
    bytes.set("data/test.json", oldSource);

    await assert.rejects(updater.run("install", "无效"), /已失效/);
    truncated = true;
    await assert.rejects(updater.run("check"), /不完整/);
    truncated = false;
    const checking = updater.run("check");
    await assert.rejects(updater.run("check"), /另一个页面/);
    const first = await checking;
    assert(first.token);
    await assert.rejects(updater.run("install", "错误令牌"), /已失效/);
    head = "c".repeat(40);
    await assert.rejects(updater.run("install", first.token), /新提交/);
    head = sha;
    const { token, summary } = await updater.run("check");
    assert.equal(summary.images, 1);
    assert.equal(summary.bank, 3);
    const result = await updater.run("install", token);
    assert.equal(result.questions, 1);
    assert.equal(await read(result.backup + "/before/" + web + "/bank.json"), "旧题库");
    assert.deepEqual(JSON.parse(await read("docs/bank.json")), bank);
    await assert.rejects(updater.run("install", token), /已失效/);
    assert.equal((await updater.run("check")).token, undefined);
    rawDown = true;
    await write("serve.mjs", "// 上一版服务");
    const rawFallback = await updater.run("check");
    assert.equal(rawFallback.summary.program, 1);
    await updater.run("install", rawFallback.token);
    assert.equal(await read("serve.mjs"), bytes.get("serve.mjs").toString());
    rawDown = false;

    // 模拟文件替换完毕、提交目录刚要改名时进程退出。
    const pending = dest(".quiz-update/pending");
    await fs.rename(dest(result.backup), pending);
    const meta = JSON.parse(await read(".quiz-update/pending/version.json"));
    delete meta.pid;
    await write(".quiz-update/pending/version.json", JSON.stringify(meta));
    await recoverUpdate(root, web);
    assert.equal(await read("docs/bank.json"), "旧题库");
    await assert.rejects(read("docs/img/one.png"), { code: "ENOENT" });
    await updater.run("install", (await updater.run("check")).token);
    const css = bytes.get("docs/old.css");
    bytes.delete("docs/old.css");
    await updater.run("install", (await updater.run("check")).token);
    await assert.rejects(read("docs/old.css"), { code: "ENOENT" });
    limited = true;
    await fs.unlink(dest("docs/img/one.png"));
    const fallback = await updater.run("check");
    assert(fallback.release.index && fallback.token);
    await updater.run("install", fallback.token);
    assert.equal(await read("docs/img/one.png"), "test-image");
    assert.equal((await updater.run("check")).token, undefined);
    pagesOnly = true;
    for (const file of ["serve.mjs", "data/test.json", "docs/bank.json", "docs/img/one.png"]) await write(file, "旧文件");
    const only = await updater.run("check");
    await updater.run("install", only.token);
    assert.equal((await updater.run("check")).token, undefined);
    pagesOnly = false;
    await write("docs/update-index.json", JSON.stringify({ date: "2027-01-01", files: [] }));
    await assert.rejects(updater.run("check"), /比本地版本旧/);
    limited = false;
    bytes.set("docs/old.css", css);
    for (const file of ["data/my-bank.json", "data/_original/custom.json", "hcip-记录-20261228.json"]) {
      assert.equal(await read(file), "保留");
    }
    console.log(web + " 通过 · 增量更新、校验、断网、并发、版本变化、写入回滚、启动恢复、备用清单和个人文件保护");
  }
} finally {
  globalThis.fetch = realFetch;
  if (path.dirname(testRoot) === parent && /^quiz-update-test-[a-zA-Z0-9]{6}$/.test(path.basename(testRoot))) {
    await fs.rm(testRoot, { recursive: true, force: true });
  }
}
