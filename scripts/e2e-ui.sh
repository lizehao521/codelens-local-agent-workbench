#!/usr/bin/env bash
# ============================================================
# 浏览器级 UI e2e 一键入口（E1：把 D11 的三个环境坑固化进脚本）
# 用法：bash scripts/e2e-ui.sh
# 自动完成：
#   1) 构建 server（webServer 用 dist/app.js 启动）
#   2) client 构建 + prepare-dist（服务端托管产物）
#   3) 浏览器解析：优先 PLAYWRIGHT_CHROMIUM_EXECUTABLE，否则从
#      ms-playwright 缓存挑 headless-shell（版本不匹配也能跑），最后才试 playwright install
# 前置：client/server 已 npm install
# ============================================================
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

echo "[e2e-ui] 1/3 构建 server ..."
( cd "$ROOT/server" && npm run build ) || { echo "server build 失败"; exit 1; }

echo "[e2e-ui] 2/3 构建 client 并装配 dist-client ..."
( cd "$ROOT/client" && npm run build ) || { echo "client build 失败"; exit 1; }
node "$ROOT/scripts/prepare-dist.mjs" || { echo "prepare-dist 失败"; exit 1; }

# 3/3 浏览器解析
CHROME="${PLAYWRIGHT_CHROMIUM_EXECUTABLE:-}"
if [ -z "$CHROME" ]; then
  for d in "${HOME}/.cache/ms-playwright"/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell \
           "${HOME}/.cache/ms-playwright"/chromium-*/chrome-linux/chrome; do
    if [ -x "$d" ]; then CHROME="$d"; break; fi
  done
fi
if [ -n "$CHROME" ]; then
  echo "[e2e-ui] 3/3 使用浏览器：$CHROME"
  export PLAYWRIGHT_CHROMIUM_EXECUTABLE="$CHROME"
else
  echo "[e2e-ui] 3/3 未找到缓存浏览器，尝试 playwright install（需外网）..."
  ( cd "$ROOT/client" && npx playwright install chromium ) || {
    echo "浏览器缺失且下载失败：设置 PLAYWRIGHT_CHROMIUM_EXECUTABLE 指向本地 Chrome/Chromium"; exit 1;
  }
fi

cd "$ROOT/client"
# zstd shim 仅在本机 Node 22.13 缺 zstd 时需要（存在才注入，不污染通用环境）
EXTRA=""
[ -f /tmp/codelens-run/zstd-shim.cjs ] && EXTRA="--require /tmp/codelens-run/zstd-shim.cjs"
NODE_OPTIONS="${NODE_OPTIONS:-} $EXTRA" npx playwright test "$@"
