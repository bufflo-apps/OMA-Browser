#!/usr/bin/env bash
# OMA-Browser (Chromium/Electron) build + install.
#   ./build-appimage.sh --install-deps --install
# --install-deps installs Node.js/npm (build tools only).
# The AppImage bundles Chromium, so it is roughly 150-250 MB.
set -euo pipefail
umask 022
cd "$(dirname "$0")"

INSTALL_DEPS=0
INSTALL=0
for arg in "$@"; do
  case "$arg" in
    --install-deps) INSTALL_DEPS=1 ;;
    --install) INSTALL=1 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

if [ "$INSTALL_DEPS" = 1 ]; then
  if command -v apt-get >/dev/null 2>&1; then
    sudo apt-get update
    sudo apt-get install -y nodejs npm libfuse2t64 2>/dev/null \
      || sudo apt-get install -y nodejs npm libfuse2
  elif command -v pacman >/dev/null 2>&1; then
    sudo pacman -S --needed nodejs npm fuse2
  else
    echo "Install Node.js 20+ and npm manually, then re-run." >&2
    exit 1
  fi
fi

command -v node >/dev/null 2>&1 || { echo "node not found; run with --install-deps" >&2; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "npm not found; run with --install-deps" >&2; exit 1; }
echo "node $(node --version) / npm $(npm --version)"

if [ -f package-lock.json ]; then
  npm ci
else
  npm install
fi

./check-version.sh
VER="$(node -p "require('./package.json').version")"
rm -rf dist
npx electron-builder --linux AppImage

APPIMAGE="dist/OMA-Browser-${VER}.AppImage"
[ -f "$APPIMAGE" ] || { echo "이번 빌드 AppImage를 못 찾았어요: $APPIMAGE" >&2; exit 1; }
echo "Built: $APPIMAGE ($(du -h "$APPIMAGE" | cut -f1))"

if [ "$INSTALL" = 1 ]; then
  # v34: end any running old copy first; it holds the lock and
  # keeps showing the old screen after a build.
  if pgrep -x oma-browser >/dev/null 2>&1; then
    echo "실행 중인 옛 OMA-Browser를 종료합니다 (새 버전이 뜨도록)"
    pkill -x oma-browser 2>/dev/null || true
    for _ in $(seq 1 30); do pgrep -x oma-browser >/dev/null 2>&1 || break; sleep 0.1; done
    pkill -9 -x oma-browser 2>/dev/null || true
  fi
  # v27: same install dir as the .deb install (~/.local/opt/OMA-Browser).
  # The old separate dir (~/.local/opt/oma-browser) is how the menu
  # kept launching an old AppImage after a newer .deb was installed.
  DEST="$HOME/.local/opt/OMA-Browser"
  mkdir -p "$DEST" "$HOME/.local/bin" "$HOME/.local/share/applications"
  if [ -f "$HOME/.local/opt/oma-browser/OMA-Browser.AppImage" ]; then
    mv -f "$HOME/.local/opt/oma-browser/OMA-Browser.AppImage" \
      "$HOME/.local/opt/oma-browser/OMA-Browser.AppImage.old-pre-v27"
    echo "옛 AppImage 설치본을 치웠어요: ~/.local/opt/oma-browser/OMA-Browser.AppImage.old-pre-v27"
  fi
  # Replace via a temp name so a running copy is not truncated.
  cp "$APPIMAGE" "$DEST/OMA-Browser.AppImage.new"
  chmod +x "$DEST/OMA-Browser.AppImage.new"
  mv -f "$DEST/OMA-Browser.AppImage.new" "$DEST/OMA-Browser.AppImage"
  for size in 32 128 256 512; do
    dir="$HOME/.local/share/icons/hicolor/${size}x${size}/apps"
    mkdir -p "$dir"
    cp "icons/${size}x${size}.png" "$dir/oma-browser.png"
  done
  cat > "$HOME/.local/share/applications/oma-browser.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=OMA-Browser
Comment=Chromium browser with tabs, OneTab, sessions and Shield
Exec=$DEST/OMA-Browser.AppImage --no-sandbox %U
Icon=oma-browser
Terminal=false
Categories=Network;WebBrowser;
MimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;
EOF
  ln -sfn "$DEST/OMA-Browser.AppImage" "$HOME/.local/bin/omabrowser"
  ln -sfn "$DEST/OMA-Browser.AppImage" "$HOME/.local/bin/oma-browser"
  ln -sfn "$DEST/OMA-Browser.AppImage" "$HOME/.local/bin/bufflobrowser"
  # v34: rewrite every menu/autostart entry pointing at an old copy,
  # and move old AppImages in other install dirs aside.
  for deskfile in "$HOME/.local/share/applications"/*.desktop \
                  "$HOME/.config/autostart"/*.desktop; do
    [ -f "$deskfile" ] || continue
    if grep -qiE '^Exec=.*(bufflobrowser|oma-browser|omabrowser|OMA-Browser)' "$deskfile"; then
      sed -i "s|^Exec=.*|Exec=$DEST/OMA-Browser.AppImage --no-sandbox %U|" "$deskfile"
      echo "메뉴 항목을 새 설치본으로 교체: $deskfile"
    fi
  done
  for img in "$HOME"/.local/opt/*/OMA-Browser.AppImage; do
    [ -f "$img" ] || continue
    [ "$img" = "$DEST/OMA-Browser.AppImage" ] && continue
    mv -f "$img" "$img.old-pre-v34"
    echo "옛 AppImage를 치웠어요: $img.old-pre-v34"
  done
  gtk-update-icon-cache -f "$HOME/.local/share/icons/hicolor" >/dev/null 2>&1 || true
  update-desktop-database "$HOME/.local/share/applications" >/dev/null 2>&1 || true
  echo "Installed: $DEST/OMA-Browser.AppImage"
  echo "옛 복사본은 종료했습니다. 메뉴에서 실행하면 v$VER 화면이 뜹니다."
fi
