#!/bin/bash
# Build the terminal-pane addon WASM module
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
MANIFEST_DIR="$HOME/.maal/addons/terminal-pane"

echo "Building terminal-pane addon..."
cargo build --release --target wasm32-unknown-unknown --manifest-path "$SCRIPT_DIR/Cargo.toml"

echo "Copying to $MANIFEST_DIR..."
cp "$SCRIPT_DIR/target/wasm32-unknown-unknown/release/terminal_pane.wasm" "$MANIFEST_DIR/terminal-pane.wasm"

echo "Done! WASM file: $(ls -la "$MANIFEST_DIR/terminal-pane.wasm")"
