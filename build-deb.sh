#!/usr/bin/env bash
# OMA-Browser v20 (Electron) Ubuntu .deb build + optional ~/.local install.
#   ./build-deb.sh [--install]
set -euo pipefail
cd "$(dirname "$0")"
INSTALL=0
for arg in "$@"; do
  case "$arg" in
    --install) INSTALL=1 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done
command -v node >/dev/null 2>&1 || { echo "node not found; install Node.js 20+ first" >&2; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "npm not found; install npm first" >&2; exit 1; }
echo "node $(node --version) / npm $(npm --version)"
trap 'echo "OMA-Browser .deb 빌드 실패: 위 로그의 ⨯ / error 줄이 이유예요." >&2' ERR
if [ -x node_modules/.bin/electron-builder ] && [ -d node_modules/electron ]; then
  echo "node_modules 재사용 (npm 설치 건너뜀)"
elif [ -f package-lock.json ]; then npm ci --prefer-offline --no-audit --no-fund
else npm install --prefer-offline --no-audit --no-fund; fi
npx electron-builder --linux deb
trap - ERR
DEB="$(ls -t dist/*.deb | head -n 1)"
case "$DEB" in /*) ;; *) DEB="$(pwd)/$DEB" ;; esac
echo "Ubuntu .deb 완성: $DEB"
if [ -n "${DEB_PATH_FILE:-}" ]; then printf %s "$DEB" > "$DEB_PATH_FILE"; fi
if [ "$INSTALL" = 1 ]; then
  tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
  dpkg-deb -x "$DEB" "$tmp"
  appdir=""
  if [ -d "$tmp/opt" ]; then appdir="$(find "$tmp/opt" -maxdepth 1 -mindepth 1 -type d | head -n 1)"; fi
  if [ -z "$appdir" ]; then echo ".deb 안 opt 앱 폴더를 못 찾아 설치를 멈췄어요." >&2; exit 1; fi
  dest="$HOME/.local/opt/$(basename "$appdir")"
  mkdir -p "$HOME/.local/opt" "$HOME/.local/bin" "$HOME/.local/share/applications"
  rm -rf "$dest.new"; cp -r "$appdir" "$dest.new"; rm -rf "$dest"; mv "$dest.new" "$dest"
  desk="$(find "$tmp/usr/share/applications" -maxdepth 1 -name '*.desktop' 2>/dev/null | head -n 1)"
  execname=""
  if [ -n "$desk" ]; then execname="$(sed -n 's|^Exec=\([^ ]*\).*|\1|p' "$desk" | head -n 1)"; execname="$(basename "$execname")"; fi
  bin=""
  if [ -n "$execname" ] && [ -f "$dest/$execname" ]; then bin="$dest/$execname"; fi
  if [ -z "$bin" ]; then bin="$(find "$dest" -maxdepth 1 -type f -perm -u+x | head -n 1)"; fi
  if [ -z "$bin" ]; then echo "설치한 실행 파일을 못 찾았어요: $dest" >&2; exit 1; fi
  chmod +x "$bin"
  ln -sfn "$bin" "$HOME/.local/bin/omabrowser"
  cp -f "$DEB" "$dest/"
  if [ -n "$desk" ]; then
    sed "s|^Exec=.*|Exec=$bin %U|" "$desk" > "$HOME/.local/share/applications/$(basename "$desk")"
    echo "메뉴 등록: $HOME/.local/share/applications/$(basename "$desk")"
  fi
  if [ -d "$tmp/usr/share/icons" ]; then mkdir -p "$HOME/.local/share/icons"; cp -r "$tmp/usr/share/icons/." "$HOME/.local/share/icons/" 2>/dev/null || true; fi
  echo "메인 설치 완료: $bin"
fi
