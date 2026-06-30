#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
WORKSPACE_ROOT="$SCRIPT_DIR"
ADDON_DIR="$HOME/.maal/addon"

echo "Cleaning $ADDON_DIR ..."
rm -rf "$ADDON_DIR"
mkdir -p "$ADDON_DIR"

echo "Building all addons..."
for addon_dir in "$WORKSPACE_ROOT"/addons/*/; do
    addon_name=$(basename "$addon_dir")
    echo "Building $addon_name..."
    cargo build --release --manifest-path "$addon_dir/Cargo.toml" --target-dir "$WORKSPACE_ROOT/target"
    mkdir -p "$ADDON_DIR/$addon_name"
    cp "$WORKSPACE_ROOT/target/release/addon" "$ADDON_DIR/$addon_name/"
    
    # Generate manifest from code
    echo "Generating manifest for $addon_name..."
    "$ADDON_DIR/$addon_name/addon" --generate-manifest > "$ADDON_DIR/$addon_name/manifest.toml"
done

echo ""
echo "Done! Addons installed to $ADDON_DIR:"
ls -la "$ADDON_DIR"
