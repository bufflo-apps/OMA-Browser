#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
VER="$(node -p "require('./package.json').version")"
SHORT="v$(echo "$VER" | cut -d. -f2)"
fail=0
check(){ grep -qF "$2" "$1" || { echo "버전 불일치: $1 에 '$2' 없음" >&2; fail=1; }; }
check package-lock.json "\"version\": \"$VER\""
check sw-register.json "\"version\": \"$VER\""
check omabrowser-studio.json "\"latest\": \"$SHORT\""
check src/index.html "omabrowser-$SHORT · v$VER"
check src/tabs.html "omabrowser-$SHORT · v$VER"
check src/app.js "omabrowser-$SHORT"
check build/oma-browser "VER=\"$VER\""
check build/bufflobrowser "VER=\"$VER\""
[ "$fail" = 0 ] || exit 1
echo "버전 검사 통과: omabrowser-$SHORT · v$VER"
