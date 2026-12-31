#!/usr/bin/env bash
# Quick test run without packaging an AppImage.
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -d node_modules/electron ] || [ ! -d node_modules/@ghostery/adblocker-electron ]; then
  npm install
fi
# --no-sandbox: on distros restricting unprivileged user namespaces
# (Ubuntu AppArmor) Electron otherwise dies instantly with no window.
exec npx electron . --no-sandbox "$@"
