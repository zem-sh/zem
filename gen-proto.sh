#!/bin/bash
# Regenerate proto TypeScript files from .proto sources.
# Uses buf with v2 codegen plugins (protoc-gen-es + protoc-gen-connect-query).
# Compatible with @bufbuild/protobuf@2, @connectrpc/connect@2, @connectrpc/connect-web@2.
set -e
cd "$(dirname "$0")"

buf generate crates/zem/proto
echo "Generated TypeScript proto files in gen/"
