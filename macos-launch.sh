#!/bin/bash

if ! CDPATH= cd -- "$(dirname -- "$0")"; then
  printf '%s\n' '无法打开项目目录。' >&2
  exit 1
fi

entry=$1
result=
node_in_path=$(command -v node)
for candidate in "${CAMPUS_NODE_BIN:-}" "$node_in_path" \
  /opt/homebrew/bin/node /usr/local/bin/node \
  /opt/homebrew/opt/node@{24,22}/bin/node /usr/local/opt/node@{24,22}/bin/node; do
  if [[ -x "$candidate" ]] && "$candidate" -e 'process.exit(+process.versions.node.split(".")[0] < 20 ? 1 : 0)' 2>/dev/null; then
    "$candidate" "$entry"
    result=$?
    break
  fi
done

if [[ -z "$result" ]]; then
  printf '%s\n' '未找到可用的 Node.js 20 或更高版本。请从 https://nodejs.org/ 安装 Node.js 22 或 24。' >&2
  result=1
fi

if [[ -t 0 && ( "$entry" == create-admin.mjs || "$result" != 0 ) ]]; then
  read -r -p '按回车键退出…'
fi
exit "$result"
