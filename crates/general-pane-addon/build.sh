#!/bin/bash
# Build the general-pane addon as a native dynamic library
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
WORKSPACE_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
ADDON_DIR="$HOME/.maal/addon"

echo "Building general-pane addon..."
cargo build --release --manifest-path "$SCRIPT_DIR/Cargo.toml" --target-dir "$WORKSPACE_ROOT/target"

echo "Copying to $ADDON_DIR..."
mkdir -p "$ADDON_DIR"
cp "$WORKSPACE_ROOT/target/release/libgeneral_pane.dylib" "$ADDON_DIR/general-pane.dylib"

echo "Done! dylib: $(ls -la "$ADDON_DIR/general-pane.dylib")"
