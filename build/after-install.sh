#!/bin/sh
set -e
if [ -e /opt/OMA-Browser/chrome-sandbox ]; then
  chmod 4755 /opt/OMA-Browser/chrome-sandbox || true
fi
chmod 755 /usr/bin/oma-browser /usr/bin/bufflobrowser 2>/dev/null || true
# v34: a running old copy holds the single-instance lock and would
# keep showing the old window after this install. End it.
pkill -x oma-browser 2>/dev/null || true
pkill -x bufflobrowser 2>/dev/null || true
update-desktop-database /usr/share/applications >/dev/null 2>&1 || true
gtk-update-icon-cache -f /usr/share/icons/hicolor >/dev/null 2>&1 || true
exit 0
