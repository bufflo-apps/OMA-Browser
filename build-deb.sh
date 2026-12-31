#!/usr/bin/env bash
# OMA-Browser v36 (Electron) Ubuntu .deb build + optional ~/.local install.
#   ./build-deb.sh [--install]
set -euo pipefail
umask 022
cd "$(dirname "$0")"
INSTALL=0
for arg in "$@"; do
  case "$arg" in
    --install) INSTALL=1 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

# v34: a running old copy holds the single-instance lock and keeps
# showing the old screen after a build. Installing must end it.
stop_running_copies() {
  if pgrep -x oma-browser >/dev/null 2>&1; then
    echo "실행 중인 옛 OMA-Browser를 종료합니다 (새 버전이 뜨도록)"
    pkill -x oma-browser 2>/dev/null || true
    for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30; do
      pgrep -x oma-browser >/dev/null 2>&1 || break
      sleep 0.1
    done
    pkill -9 -x oma-browser 2>/dev/null || true
  fi
}

command -v node >/dev/null 2>&1 || { echo "node not found; install Node.js 20+ first" >&2; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "npm not found; install npm first" >&2; exit 1; }
echo "node $(node --version) / npm $(npm --version)"
./check-version.sh
VER="$(node -p "require('./package.json').version")"
# v26+: never let a previous build's .deb be picked up as this build's.
rm -rf dist
trap 'echo "OMA-Browser .deb 빌드 실패: 위 로그의 ⨯ / error 줄이 이유예요." >&2' ERR
# v36: reusing a pre-v36 node_modules would silently drop the
# Ghostery shield engine dependency, so require it too.
if [ -x node_modules/.bin/electron-builder ] && [ -d node_modules/electron ] && [ -d node_modules/@ghostery/adblocker-electron ]; then
  echo "node_modules 재사용 (npm 설치 건너뜀)"
elif [ -f package-lock.json ]; then npm ci --prefer-offline --no-audit --no-fund
else npm install --prefer-offline --no-audit --no-fund; fi
npx electron-builder --linux deb
trap - ERR
DEB="dist/OMA-Browser-${VER}_amd64.deb"
[ -f "$DEB" ] || { echo "이번 빌드 .deb를 못 찾았어요: $DEB (옛 파일로 대체하지 않습니다)" >&2; exit 1; }
case "$DEB" in /*) ;; *) DEB="$(pwd)/$DEB" ;; esac
echo "Ubuntu .deb 완성: $DEB"
if [ -n "${DEB_PATH_FILE:-}" ]; then printf %s "$DEB" > "$DEB_PATH_FILE"; fi
if [ "$INSTALL" = 1 ]; then
  stop_running_copies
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
  ln -sfn "$bin" "$HOME/.local/bin/oma-browser"
  ln -sfn "$bin" "$HOME/.local/bin/bufflobrowser"
  # v27: the pre-v27 AppImage install (~/.local/opt/oma-browser)
  # is what the menu kept launching after a new build. Move it
  # aside so only this install can be started.
  if [ -f "$HOME/.local/opt/oma-browser/OMA-Browser.AppImage" ]; then
    mv -f "$HOME/.local/opt/oma-browser/OMA-Browser.AppImage" \
      "$HOME/.local/opt/oma-browser/OMA-Browser.AppImage.old-pre-v27"
    echo "옛 AppImage 설치본을 치웠어요: ~/.local/opt/oma-browser/OMA-Browser.AppImage.old-pre-v27"
  fi
  cp -f "$DEB" "$dest/"
  if [ -n "$desk" ]; then
    sed "s|^Exec=.*|Exec=$bin %U|" "$desk" > "$HOME/.local/share/applications/$(basename "$desk")"
    echo "메뉴 등록: $HOME/.local/share/applications/$(basename "$desk")"
  fi
  if [ -d "$tmp/usr/share/icons" ]; then mkdir -p "$HOME/.local/share/icons"; cp -r "$tmp/usr/share/icons/." "$HOME/.local/share/icons/" 2>/dev/null || true; fi
  # v34: EVERY menu/autostart entry that points at any old copy
  # (old AppImage, another install dir, dangling path) is rewritten
  # to this install. Fixing only oma-browser.desktop left other
  # entries (oma-browser.desktop etc.) launching the old screen.
  for deskfile in "$HOME/.local/share/applications"/*.desktop \
                  "$HOME/.config/autostart"/*.desktop; do
    [ -f "$deskfile" ] || continue
    if grep -qiE '^Exec=.*(bufflobrowser|oma-browser|omabrowser|OMA-Browser)' "$deskfile"; then
      sed -i "s|^Exec=.*|Exec=$bin %U|" "$deskfile"
      echo "메뉴 항목을 새 설치본으로 교체: $deskfile"
    fi
  done
  # Old AppImages anywhere under ~/.local/opt are moved aside so no
  # entry or link can launch them again.
  for img in "$HOME"/.local/opt/*/OMA-Browser.AppImage; do
    [ -f "$img" ] || continue
    mv -f "$img" "$img.old-pre-v34"
    echo "옛 AppImage를 치웠어요: $img.old-pre-v34"
  done
  # Verify the installed bundle really is this version; fail loudly
  # instead of leaving an old screen in place.
  if [ -f "$dest/resources/app.asar" ]; then
    if ! grep -aqF "omabrowser-v$(echo "$VER" | cut -d. -f2) · v$VER" "$dest/resources/app.asar"; then
      echo "설치본 버전 검증 실패: $dest/resources/app.asar 안에 v$VER 표기가 없어요. 옛 파일이 섞였습니다." >&2
      exit 1
    fi
    echo "설치본 버전 검증 통과: v$VER ($dest)"
  fi
  # v34: the build tool installs/runs ~/.local/opt/bufflobrowser/bufflobrowser.
  # Put the real binary + resources in that folder too, next to the
  # launcher script, so that path can never exec a missing /opt copy.
  mkdir -p "$HOME/.local/opt/bufflobrowser"
  cp -r "$dest/." "$HOME/.local/opt/bufflobrowser/"
  cp -f build/bufflobrowser "$HOME/.local/opt/bufflobrowser/bufflobrowser"
  chmod +x "$HOME/.local/opt/bufflobrowser/bufflobrowser" "$HOME/.local/opt/bufflobrowser/oma-browser"
  echo "빌드 도구 실행 경로에도 설치: $HOME/.local/opt/bufflobrowser/bufflobrowser (실제 실행 파일 oma-browser 포함)"
  stop_running_copies
  update-desktop-database "$HOME/.local/share/applications" >/dev/null 2>&1 || true
  echo "메인 설치 완료: $bin (v$VER)"
fi
