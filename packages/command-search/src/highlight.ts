// ─── Highlight helpers ────────────────────────────────────────────────────────
// Ranges arrive from several tokens and several fields; merging them here keeps
// the renderer free of overlap handling.

import type { TextRange } from "./types"

export interface Segment {
  text: string
  match: boolean
}

/** Sorts, clamps and merges overlapping or adjacent ranges. */
export function mergeRanges(ranges: readonly TextRange[], length?: number): TextRange[] {
  const limit = length ?? Number.POSITIVE_INFINITY
  const valid = ranges
    .map((range) => ({
      start: Math.max(0, Math.min(range.start, limit)),
      end: Math.max(0, Math.min(range.end, limit)),
    }))
    .filter((range) => range.end > range.start)
    .sort((a, b) => a.start - b.start || a.end - b.end)

  const out: TextRange[] = []
  for (const range of valid) {
    const last = out[out.length - 1]
    if (last !== undefined && range.start <= last.end) {
      if (range.end > last.end) last.end = range.end
      continue
    }
    out.push({ start: range.start, end: range.end })
  }
  return out
}

/** Splits `text` into alternating plain/matched segments covering all of it. */
export function toSegments(text: string, ranges: readonly TextRange[]): Segment[] {
  const merged = mergeRanges(ranges, text.length)
  if (merged.length === 0) return text.length === 0 ? [] : [{ text, match: false }]

  const segments: Segment[] = []
  let cursor = 0
  for (const range of merged) {
    if (range.start > cursor) segments.push({ text: text.slice(cursor, range.start), match: false })
    segments.push({ text: text.slice(range.start, range.end), match: true })
    cursor = range.end
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: false })
  return segments
}
