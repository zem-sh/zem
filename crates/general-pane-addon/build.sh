#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
MANIFEST_DIR="$HOME/.maal/addons/general-pane"

echo "Building general-pane addon..."
cargo build --release --target wasm32-unknown-unknown --manifest-path "$SCRIPT_DIR/Cargo.toml"

echo "Copying to $MANIFEST_DIR..."
mkdir -p "$MANIFEST_DIR"
cp "$SCRIPT_DIR/target/wasm32-unknown-unknown/release/general_pane.wasm" "$MANIFEST_DIR/general-pane.wasm"

echo "Done! WASM file: $(ls -la "$MANIFEST_DIR/general-pane.wasm")"
