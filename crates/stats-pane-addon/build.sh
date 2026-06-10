#!/bin/bash
# Build the stats-pane addon WASM module
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
MANIFEST_DIR="$HOME/.maal/addons/stats-pane"

echo "Building stats-pane addon..."
cargo build --release --target wasm32-unknown-unknown --manifest-path "$SCRIPT_DIR/Cargo.toml"

echo "Copying to $MANIFEST_DIR..."
mkdir -p "$MANIFEST_DIR"
cp "$SCRIPT_DIR/target/wasm32-unknown-unknown/release/stats_pane.wasm" "$MANIFEST_DIR/stats-pane.wasm"

echo "Done! WASM file: $(ls -la "$MANIFEST_DIR/stats-pane.wasm")"
