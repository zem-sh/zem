#!/usr/bin/env bash
#
# Production build for the Zem desktop app.
#
# Stages the zem server as a Tauri sidecar, builds the web client through
# Tauri's beforeBuildCommand hook, and runs `tauri build`. Extra arguments are
# forwarded to `tauri build`, e.g. `scripts/build-app.sh --no-bundle`.
#
# macOS signing and notarization are picked up from the environment:
#   APPLE_SIGNING_IDENTITY, or APPLE_CERTIFICATE + APPLE_CERTIFICATE_PASSWORD
#   APPLE_ID, APPLE_PASSWORD, APPLE_TEAM_ID (notarization)
#
# Artifacts: target/release/bundle/
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

for tool in cargo pnpm rustc; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "error: $tool is required but was not found in PATH" >&2
    exit 1
  fi
done

if ! pnpm --filter @zem/app exec tauri --version >/dev/null 2>&1; then
  echo "error: the Tauri CLI is not installed; run 'pnpm install' first" >&2
  exit 1
fi

bash "$ROOT/scripts/stage-server.sh" --release

if [[ "$(uname -s)" == "Darwin" ]]; then
  if [[ -z "${APPLE_SIGNING_IDENTITY:-}${APPLE_CERTIFICATE:-}" ]]; then
    echo "warning: no Apple signing identity is set; the bundle will be unsigned" >&2
  fi
  if [[ -z "${APPLE_ID:-}" || -z "${APPLE_PASSWORD:-}" || -z "${APPLE_TEAM_ID:-}" ]]; then
    echo "warning: APPLE_ID, APPLE_PASSWORD and APPLE_TEAM_ID are not all set; the bundle will not be notarized" >&2
  fi
fi

echo "==> Building the desktop app"
pnpm --filter @zem/app exec tauri build "$@"

echo "==> Artifacts"
find target/release/bundle -mindepth 1 -maxdepth 2 2>/dev/null | sort || true
