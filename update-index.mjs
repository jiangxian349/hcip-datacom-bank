// 在发布目录生成备用清单。正常更新直接读取 GitHub 提交，无需发布者填写版本号。
import fs from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { ROOT, WEB_DIR } from "./paths.mjs";
import { fileKind, gitHash } from "./update-files.mjs";

if (WEB_DIR !== "docs") throw new Error("请在 GitHub 仓库副本的 docs 目录所在工程生成发布清单。");
const files = [];
for (const folder of ["", "data/", "docs/", "docs/img/"]) {
  for (const file of await fs.readdir(path.join(ROOT, folder), { withFileTypes: true })) {
    const name = folder + file.name;
    if (!file.isFile() || name === "docs/update-index.json" || !fileKind(name, "docs")) continue;
    let data = await fs.readFile(path.join(ROOT, name));
    if (!name.endsWith(".vbs") && fileKind(name, "docs") !== "images") {
      data = Buffer.from(data.toString().replaceAll("\r\n", "\n"));
    }
    files.push([name, gitHash(data), data.length]);
    // Pages 只发布 docs。把网页目录以外的公开文件逐个压缩，仍可只下载变动项。
    if (!name.startsWith("docs/")) {
      const target = path.join(ROOT, "docs", "updates", name + ".gz");
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, gzipSync(data, { level: 9 }));
    }
  }
}
files.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
const output = path.join(ROOT, "docs", "update-index.json");
let previous;
try { previous = JSON.parse(await fs.readFile(output, "utf8")); } catch {}
if (JSON.stringify(previous?.files) !== JSON.stringify(files)) {
  await fs.writeFile(output, JSON.stringify({ date: new Date().toISOString(), files }) + "\n");
}
console.log("备用更新清单已核对：", files.length, "个文件");
