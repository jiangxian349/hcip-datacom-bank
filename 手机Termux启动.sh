#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
PORT="${PORT:-7789}"
HOST="${HOST:-0.0.0.0}"
if command -v node >/dev/null 2>&1; then
  echo "使用 Node.js 启动 HCIP 题库服务 (http://127.0.0.1:${PORT})..."
  HOST="$HOST" PORT="$PORT" node serve-mobile.mjs
elif command -v python3 >/dev/null 2>&1; then
  echo "使用 Python3 启动 HCIP 题库服务 (http://127.0.0.1:${PORT})..."
  python3 -m http.server "$PORT" --bind "$HOST" --directory docs
else
  echo "未找到 node 或 python3。Termux 请先执行: pkg install nodejs"
  exit 1
fi
