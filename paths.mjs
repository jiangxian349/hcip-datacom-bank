import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// 桌面包沿用 web，GitHub Pages 和仓库 ZIP 使用 docs。
export const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const WEB_DIR = existsSync(path.join(ROOT, "web")) ? "web" : "docs";
export const WEB = path.join(ROOT, WEB_DIR);
