import { readRenderStatePtrs, unpackCursor } from "./abi";
import type { RenderState, RenderViewCache, TerminalWasmExports, WasmAbi } from "./types";
import { getCachedView } from "./view-cache";

const textDecoder = new TextDecoder();
const URL_REGEX =
  /https?:\/\/[^\s\x00-\x1f\x7f\u2000-\u200f\u2028-\u202f\u205f\u3000<>"{}|\\^`[\]]+/g;

// Absolute (/...), home (~/...), or relative (./... or ../...) paths
// with optional :line[:col] suffix.
const PATH_REGEX =
  /(?:\/|~\/|\.\.?\/)[\w.\/-]+(?:\.[\w]+)?(?::\d+(?::\d+)?)?/g;

/** Scan row text for a regex pattern and register link IDs for matches. */
function registerMatches(
  pattern: RegExp,
  rowText: string,
  rowStart: number,
  cols: number,
  cellToTextIdx: number[],
  linkIds: Uint32Array,
  uris: string[],
  nextId: number,
): number {
  pattern.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(rowText)) !== null) {
    const uri = match[0];
    const startChar = match.index;
    const endChar = startChar + uri.length;

    const linkId = nextId++;
    uris.push(uri);

    for (let col = 0; col < cols; col++) {
      const cellCharStart = cellToTextIdx[col];
      const cellCharEnd =
        col + 1 < cols ? cellToTextIdx[col + 1] : rowText.length;
      if (cellCharStart < endChar && cellCharEnd > startChar) {
        const idx = rowStart + col;
        if (!linkIds[idx]) {
          linkIds[idx] = linkId;
        }
      }
    }
  }
  return nextId;
}

export function detectClientUrls(
  rows: number,
  cols: number,
  codepoints: Uint32Array,
  existingLinkIds: Uint32Array | null,
  existingOffsets: Uint32Array | null,
  existingLengths: Uint32Array | null,
  existingBuffer: Uint8Array | null,
): {
  linkIds: Uint32Array;
  linkOffsets: Uint32Array;
  linkLengths: Uint32Array;
  linkBuffer: Uint8Array;
} {
  const cellCount = rows * cols;
  const linkIds = new Uint32Array(cellCount);
  // Copy existing OSC 8 link IDs if present
  if (existingLinkIds) {
    linkIds.set(existingLinkIds.subarray(0, Math.min(existingLinkIds.length, cellCount)));
  }

  // Collect all URIs (each occurrence gets its own ID — no deduplication)
  const uris: string[] = [];
  let nextId = 1;

  // Load existing OSC 8 URIs first
  if (existingOffsets && existingLengths && existingBuffer) {
    const existingCount = existingOffsets.length;
    for (let i = 0; i < existingCount; i++) {
      const offset = existingOffsets[i];
      const len = existingLengths[i];
      if (!len) continue;
      const uri = textDecoder.decode(existingBuffer.subarray(offset, offset + len));
      uris.push(uri);
      nextId = Math.max(nextId, i + 2);
    }
  }

  // Build row text and scan for URLs
  for (let row = 0; row < rows; row++) {
    const rowStart = row * cols;
    let rowText = "";
    const cellToTextIdx: number[] = [];
    for (let col = 0; col < cols; col++) {
      const idx = rowStart + col;
      const cp = codepoints[idx];
      cellToTextIdx.push(rowText.length);
      if (cp === 0) {
        rowText += " ";
        continue;
      }
      // Convert codepoint to string (handle BMP and supplementary planes)
      if (cp <= 0xffff) {
        rowText += String.fromCodePoint(cp);
      } else {
        rowText += String.fromCodePoint(cp);
      }
    }

    // Find URLs (higher priority — run first)
    nextId = registerMatches(
      URL_REGEX, rowText, rowStart, cols, cellToTextIdx, linkIds, uris, nextId,
    );
    // Find file paths (don't overwrite URL-matched cells)
    nextId = registerMatches(
      PATH_REGEX, rowText, rowStart, cols, cellToTextIdx, linkIds, uris, nextId,
    );
  }

  // Build link buffer from collected URIs
  const encoder = new TextEncoder();
  let totalBytes = 0;
  const encodedUris: Uint8Array[] = [];
  for (const uri of uris) {
    const encoded = encoder.encode(uri);
    encodedUris.push(encoded);
    totalBytes += encoded.length;
  }

  const linkOffsets = new Uint32Array(uris.length);
  const linkLengths = new Uint32Array(uris.length);
  const linkBuffer = new Uint8Array(totalBytes);

  let byteOffset = 0;
  for (let i = 0; i < uris.length; i++) {
    const encoded = encodedUris[i];
    linkOffsets[i] = byteOffset;
    linkLengths[i] = encoded.length;
    linkBuffer.set(encoded, byteOffset);
    byteOffset += encoded.length;
  }

  return { linkIds, linkOffsets, linkLengths, linkBuffer };
}

export function readRenderState(
  abi: WasmAbi,
  exports: TerminalWasmExports,
  memory: WebAssembly.Memory,
  handle: number,
  cache: RenderViewCache,
): RenderState | null {
  const info = readRenderStatePtrs(abi, exports, handle);
  if (!info) return null;

  const { rows, cols } = info;
  if (!rows || !cols) return null;

  const cellCount = rows * cols;
  const buffer = memory.buffer;
  const codepoints = getCachedView(
    cache.codepoints,
    buffer,
    info.codepointsPtr,
    cellCount,
    Uint32Array,
  );
  const contentTags = getCachedView(
    cache.contentTags,
    buffer,
    info.contentTagsPtr,
    cellCount,
    Uint8Array,
  );
  const wide = getCachedView(cache.wide, buffer, info.widePtr, cellCount, Uint8Array);
  const cellFlags = getCachedView(cache.cellFlags, buffer, info.flagsPtr, cellCount, Uint16Array);
  const styleFlags = getCachedView(
    cache.styleFlags,
    buffer,
    info.styleFlagsPtr,
    cellCount,
    Uint16Array,
  );
  const linkIds = getCachedView(cache.linkIds, buffer, info.linkIdsPtr, cellCount, Uint32Array);
  const fgBytes = getCachedView(cache.fgBytes, buffer, info.fgPtr, cellCount * 4, Uint8Array);
  const bgBytes = getCachedView(cache.bgBytes, buffer, info.bgPtr, cellCount * 4, Uint8Array);
  const ulBytes = getCachedView(cache.ulBytes, buffer, info.ulPtr, cellCount * 4, Uint8Array);
  const ulStyle = getCachedView(cache.ulStyle, buffer, info.ulStylePtr, cellCount, Uint8Array);
  const linkCount = exports.zemterm_link_count ? exports.zemterm_link_count(handle) : 0;
  const linkOffsetsPtr =
    linkCount && exports.zemterm_link_offsets_ptr ? exports.zemterm_link_offsets_ptr(handle) : 0;
  const linkLengthsPtr =
    linkCount && exports.zemterm_link_lengths_ptr ? exports.zemterm_link_lengths_ptr(handle) : 0;
  const linkOffsets = getCachedView(
    cache.linkOffsets,
    buffer,
    linkOffsetsPtr,
    linkCount,
    Uint32Array,
  );
  const linkLengths = getCachedView(
    cache.linkLengths,
    buffer,
    linkLengthsPtr,
    linkCount,
    Uint32Array,
  );
  const linkBufferLen = exports.zemterm_link_buffer_len ? exports.zemterm_link_buffer_len(handle) : 0;
  const linkBufferPtr =
    linkBufferLen && exports.zemterm_link_buffer_ptr ? exports.zemterm_link_buffer_ptr(handle) : 0;
  const linkBuffer = getCachedView(
    cache.linkBuffer,
    buffer,
    linkBufferPtr,
    linkBufferLen,
    Uint8Array,
  );
  const graphemeOffset = getCachedView(
    cache.graphemeOffset,
    buffer,
    info.graphemeOffsetPtr,
    cellCount,
    Uint32Array,
  );
  const graphemeLen = getCachedView(
    cache.graphemeLen,
    buffer,
    info.graphemeLenPtr,
    cellCount,
    Uint32Array,
  );
  const graphemeBuffer = getCachedView(
    cache.graphemeBuffer,
    buffer,
    info.graphemeBufferPtr,
    info.graphemeBufferLen,
    Uint32Array,
  );
  const selectionStart = getCachedView(
    cache.selectionStart,
    buffer,
    info.selectionStartPtr,
    rows,
    Int16Array,
  );
  const selectionEnd = getCachedView(
    cache.selectionEnd,
    buffer,
    info.selectionEndPtr,
    rows,
    Int16Array,
  );
  const cursor = info.cursorPtr ? unpackCursor(buffer, info.cursorPtr) : null;

  // Detect URLs in cell text and merge with OSC 8 links from WASM
  const clientLinks = detectClientUrls(rows, cols, codepoints, linkIds, linkOffsets, linkLengths, linkBuffer);

  return {
    rows,
    cols,
    cellCount,
    codepoints,
    contentTags,
    wide,
    cellFlags,
    styleFlags,
    linkIds: clientLinks.linkIds,
    fgBytes,
    bgBytes,
    ulBytes,
    ulStyle,
    linkOffsets: clientLinks.linkOffsets,
    linkLengths: clientLinks.linkLengths,
    linkBuffer: clientLinks.linkBuffer,
    graphemeOffset,
    graphemeLen,
    graphemeBuffer,
    selectionStart,
    selectionEnd,
    cursor,
  };
}
