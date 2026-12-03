#!/usr/bin/env bash
#
# Builds the zem server and stages it as the Tauri sidecar
# `apps/app/src-tauri/binaries/zem-<target-triple>`. Tauri copies it next to
# the app executable in `tauri dev` and `tauri build`, which is where the tray
# looks for the CLI.
#
# Usage: scripts/stage-server.sh [--release]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

PROFILE="debug"
if [[ "${1:-}" == "--release" ]]; then
  PROFILE="release"
fi

TRIPLE="$(rustc -vV | sed -n 's/^host: //p')"
BIN_DIR="apps/app/src-tauri/binaries"
SERVER_BIN="target/$PROFILE/zem"
SIDECAR="$BIN_DIR/zem-$TRIPLE"
case "$(uname -s)" in
  MINGW* | MSYS* | CYGWIN*)
    # Windows is client-only: no zem server is built or bundled, and the
    # desktop build overrides `bundle.externalBin` to drop the sidecar.
    echo "==> Windows is client-only; skipping the zem server sidecar"
    exit 0
    ;;
esac

echo "==> Building the zem server ($PROFILE)"
if [[ "$PROFILE" == "release" ]]; then
  cargo build --release --locked -p zem
else
  cargo build -p zem
fi

echo "==> Staging the server as a Tauri sidecar"
mkdir -p "$BIN_DIR"
# Drop binaries staged for other architectures so a stale sidecar never ships.
rm -f "$BIN_DIR"/zem-*
cp "$SERVER_BIN" "$SIDECAR"
chmod +x "$SIDECAR"
