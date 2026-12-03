#!/usr/bin/env bash
#
# Launch check for the packaged Linux desktop app: extracts the AppImage that
# `tauri build` produced, starts it under xvfb, and fails if the app dies
# within the probe window. Usage: scripts/launch-check.sh [uptime-seconds]

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

uptime_seconds="${1:-12}"

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "launch check is only implemented on Linux; skipping"
  exit 0
fi

if ! command -v xvfb-run >/dev/null 2>&1; then
  sudo apt-get update -o Acquire::Languages=none
  sudo apt-get install -y xvfb
fi

shopt -s nullglob
appimages=(target/release/bundle/appimage/*.AppImage)
if (( ${#appimages[@]} == 0 )); then
  echo "error: no AppImage was produced" >&2
  exit 1
fi

appimage="${appimages[0]}"
chmod +x "$appimage"
workdir="$(mktemp -d)"
(
  cd "$workdir"
  "$ROOT/$appimage" --appimage-extract >/dev/null
)
exe="$(find "$workdir/squashfs-root" -maxdepth 1 -type f -executable ! -name AppRun | head -n 1)"
if [[ -z "$exe" ]]; then
  echo "error: no executable found in the extracted AppImage" >&2
  exit 1
fi

set +e
xvfb-run -a "$exe" >"$workdir/launch.log" 2>&1 &
pid=$!
sleep "$uptime_seconds"
if ! kill -0 "$pid" 2>/dev/null; then
  wait "$pid"
  code=$?
  echo "error: the packaged app exited early (code $code):" >&2
  cat "$workdir/launch.log" >&2
  exit 1
fi
pkill -TERM -P "$pid" 2>/dev/null
kill "$pid" 2>/dev/null
echo "Launch check passed: the app stayed up for ${uptime_seconds}s."
