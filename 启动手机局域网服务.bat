@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel%==0 (
  node serve-mobile.mjs --open
) else (
  echo 未检测到 Node.js，请先安装 Node.js 或在支持 Python3 的环境运行。
)
pause
