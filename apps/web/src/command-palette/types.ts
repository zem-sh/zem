// ─── Palette item model ───────────────────────────────────────────────────────
// Items are plain data. No JSX, no React nodes: an item can be built without
// allocating elements for rows that are never rendered, and the search engine
// can score it directly.

import type { PaneIcon } from '@zem-sh/ui'

/** Icon data for a row, resolved to an element only when the row renders. */
export type PaletteIcon =
  | { kind: 'glyph'; icon: PaneIcon; className?: string }
  /** Addon-provided icon text (emoji / nerd font / agent glyph). */
  | { kind: 'addon'; value: string }
  | { kind: 'none' }

/** Small annotations rendered next to the title. */
export type PaletteTitleTag = { kind: 'pane-id'; value: number } | { kind: 'active' }

export interface PaletteItem {
  /** Stable and unique across the whole palette; also the row's listbox value. */
  id: string
  title: string
  description?: string
  /** Search terms: aliases and synonyms. The legacy filter ANDs over these. */
  keywords: string[]
  /** Extra searchable strings for the engine, keyed by label. */
  meta?: Record<string, string>
  icon: PaletteIcon
  badge?: string
  shortcut?: string
  titleTags?: PaletteTitleTag[]
  /** Scope prefixes that surface this item. Defaults to its source's scopes. */
  scopes?: string[]
  /** Static nudge added to the score; orders the variants of one command. */
  priority?: number
  /**
   * Subject that makes this item the primary answer: while a query token names
   * it (a pane kind, …), the item leads the results ahead of every other match.
   */
  leadSubject?: string
  /** Keep the palette open after running (toggles). */
  keepOpen?: boolean
  run: () => void | Promise<void>
}

export interface PaletteSource {
  /** Also the group id: `actions`, `settings`, `sessions`, `panes`, … */
  id: string
  label: string
  /** Group order for an empty query. */
  order: number
  scopes: string[]
  /** Max rows rendered while searching. Defaults to the engine's group cap. */
  cap?: number
  items: PaletteItem[]
}

/** Callbacks the shell owns and the sources need. */
export interface PaletteDeps {
  /** Formatted shortcut for a binding id, or undefined when unbound. */
  shortcut: (bindingId: string) => string | undefined
  onOpenTools: (tab: 'tasks' | 'env') => void
  onOpenWsSettings: (wsId: number, wsName: string) => void
  onOpenAdmin: () => void
  onOpenLaunch: (kind: string) => void
}

/** Shorthand for the common muted glyph. */
export function glyph(icon: PaneIcon, className?: string): PaletteIcon {
  return className === undefined ? { kind: 'glyph', icon } : { kind: 'glyph', icon, className }
}
