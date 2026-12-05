// ─── Palette usage ────────────────────────────────────────────────────────────
// What the user actually reaches for: how often and how recently each palette
// item ran, plus the items they pinned. Persisted so the palette opens with the
// same shortcuts after a reload, and bounded — stale entries are dropped on
// write and the map is capped.

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { RECENCY_COUNT_CAP, type RecencyEntry } from '@zem-sh/command-search'

/** Entries kept; the least recently used are pruned beyond this. */
const MAX_ENTRIES = 200
/** An entry untouched for this long is dropped on the next write. */
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000
/** Pins are explicit and few; the oldest falls off past this. */
const MAX_PINS = 50

interface PaletteRecencyState {
  entries: Record<string, RecencyEntry>
  pinned: string[]
  /** Bumped on every write, so the search memo cannot serve a stale ranking. */
  version: number
  record: (id: string) => void
  togglePin: (id: string) => void
}

function prune(entries: Record<string, RecencyEntry>, now: number): Record<string, RecencyEntry> {
  const live = Object.entries(entries).filter(
    ([, entry]) => now - entry.lastUsedAt <= MAX_AGE_MS,
  )
  if (live.length <= MAX_ENTRIES) return Object.fromEntries(live)
  live.sort((a, b) => b[1].lastUsedAt - a[1].lastUsedAt || b[1].count - a[1].count)
  return Object.fromEntries(live.slice(0, MAX_ENTRIES))
}

export const usePaletteRecencyStore = create<PaletteRecencyState>()(
  persist(
    (set) => ({
      entries: {},
      pinned: [],
      version: 0,

      record: (id) =>
        set((state) => {
          const now = Date.now()
          const previous = state.entries[id]
          // The score saturates at RECENCY_COUNT_CAP, so storing more is noise.
          const count = Math.min((previous?.count ?? 0) + 1, RECENCY_COUNT_CAP)
          const entries = { ...state.entries, [id]: { count, lastUsedAt: now } }
          return { entries: prune(entries, now), version: state.version + 1 }
        }),

      togglePin: (id) =>
        set((state) => {
          const pinned = state.pinned.includes(id)
            ? state.pinned.filter((entry) => entry !== id)
            : [...state.pinned, id].slice(-MAX_PINS)
          return { pinned, version: state.version + 1 }
        }),
    }),
    {
      name: 'zem-palette-usage',
      partialize: (state) => ({ entries: state.entries, pinned: state.pinned }),
    },
  ),
)
