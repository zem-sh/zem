// ─── Dev HUD ──────────────────────────────────────────────────────────────────
// Temporary instrumentation for Phase 5: engine cost per keystroke, index build
// cost, and how many rows are actually mounted. Dev builds only.

import type { SearchTimings } from '@zem-sh/command-search'

export interface PaletteHudData {
  docs: number
  buildMs: number
  timings: SearchTimings
  /** Rows the result asks for. */
  rows: number
  /** Rows mounted in the DOM. */
  mounted: number
  matches: number
}

export function PaletteHud({ docs, buildMs, timings, rows, mounted, matches }: PaletteHudData) {
  return (
    <div className="relative shrink-0 border-t border-border px-3 py-1 font-mono text-xs text-muted-foreground tabular-nums">
      docs {docs} · build {buildMs.toFixed(1)}ms · search {timings.total.toFixed(2)}ms (parse{' '}
      {timings.parse.toFixed(2)} / match {timings.match.toFixed(2)} / sort{' '}
      {timings.sort.toFixed(2)}) · mounted {mounted}/{rows} rows · matches {matches}
    </div>
  )
}
