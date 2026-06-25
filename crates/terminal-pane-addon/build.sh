#!/bin/bash
# Build the terminal-pane addon as a native dynamic library
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# Build into the workspace root's target directory
WORKSPACE_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
ADDON_DIR="$HOME/.maal/addon"

echo "Building terminal-pane addon..."
cargo build --release --manifest-path "$SCRIPT_DIR/Cargo.toml" --target-dir "$WORKSPACE_ROOT/target"

echo "Copying to $ADDON_DIR..."
mkdir -p "$ADDON_DIR"
cp "$WORKSPACE_ROOT/target/release/libterminal_pane.dylib" "$ADDON_DIR/terminal-pane.dylib"

echo "Done! dylib: $(ls -la "$ADDON_DIR/terminal-pane.dylib")"
