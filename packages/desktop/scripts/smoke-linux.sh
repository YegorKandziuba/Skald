#!/usr/bin/env bash
# Checks a Linux build the way a GM would meet it: the AppImage starts on a (virtual) screen with a fresh home
# folder, its server answers on port 30100, the bundled ffmpeg runs, and the .deb holds an executable ffmpeg.
# Usage: bash packages/desktop/scripts/smoke-linux.sh packages/desktop/release-<version>   (needs xvfb-run, curl)
set -euo pipefail
dir="$1"
appimage=$(ls "$dir"/Skald-*.AppImage)
deb=$(ls "$dir"/skald_*_amd64.deb)

echo "• ffmpeg внутри программы"
"$dir/linux-unpacked/resources/ffmpeg/ffmpeg" -hide_banner -version | sed -n 1p

echo "• пакет .deb"
dpkg-deb --field "$deb" Package Version Maintainer Homepage
dpkg-deb -c "$deb" | grep -E '^-rwxr-xr-x .*/resources/ffmpeg/ffmpeg$'

echo "• запуск AppImage"
chmod +x "$appimage"
home=$(mktemp -d)
# A CI machine has no FUSE and no setuid sandbox helper: the AppImage unpacks itself and runs without the sandbox.
# Its own process group, so stopping it stops everything it started (and nothing else). The XDG folders point into
# the temporary home too: GitHub machines set XDG_CONFIG_HOME, and Skald (rightly) keeps its settings there.
HOME="$home" XDG_CONFIG_HOME="$home/.config" XDG_DATA_HOME="$home/.local/share" XDG_CACHE_HOME="$home/.cache" APPIMAGE_EXTRACT_AND_RUN=1 setsid xvfb-run -a "$appimage" --no-sandbox > "$home/app.log" 2>&1 &
pid=$!
info=""
for _ in $(seq 1 90); do
  if info=$(curl -sf http://127.0.0.1:30100/api/info); then break; fi
  sleep 1
done
kill -- -"$pid" 2>/dev/null || true
if [ -z "$info" ]; then
  echo "::error::Программа не ответила за 90 секунд"
  cat "$home/app.log"
  find "$home/.config" -name '*.log' -exec cat {} + 2>/dev/null || true
  exit 1
fi
echo "$info"
echo "$info" | grep -q '"version"'
test -f "$home/.config/Skald/config.json"
echo "• готово: программа запускается, сервер отвечает, настройки в ~/.config/Skald"
