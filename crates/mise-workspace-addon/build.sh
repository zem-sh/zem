#!/bin/bash
# Build the mise workspace addon WASM module
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
MANIFEST_DIR="$HOME/.maal/workspace-addons/mise"

echo "Building mise workspace addon..."
cargo build --release --target wasm32-unknown-unknown --manifest-path "$SCRIPT_DIR/Cargo.toml"

echo "Copying to $MANIFEST_DIR..."
cp "$SCRIPT_DIR/target/wasm32-unknown-unknown/release/mise_workspace_addon.wasm" "$MANIFEST_DIR/mise.wasm"

echo "Done! WASM file: $(ls -la "$MANIFEST_DIR/mise.wasm")"
