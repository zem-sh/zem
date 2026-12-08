/**
 * Which search path the palette renders.
 *
 * `v1` is the legacy substring filter over each item's keywords.
 * `v2` is `@zem-sh/command-search` (ranking, fuzzy, scopes, negation).
 *
 * Both paths read the same sources, so flipping this is the whole switch.
 */
export const PALETTE_ENGINE: 'v1' | 'v2' = 'v2'

/**
 * Render only the visible window of rows.
 *
 * On: Base UI is told the list is externally virtualized, the rows come from
 * `useVirtualizer`, and the highlighted row is scrolled into view so Enter can
 * still click it. Off: every group renders all of its rows (the 200-row engine
 * limit still bounds the DOM).
 */
export const PALETTE_VIRTUALIZED = true
