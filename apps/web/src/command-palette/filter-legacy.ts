// ─── Legacy (v1) filter ───────────────────────────────────────────────────────
// The pre-engine search path, kept verbatim in behaviour: substring AND over
// each item's keywords, `>` to drop sessions and panes, and every match
// flattened into a single `Results` group.

import type { PaletteSource } from './types'

const normalizeSearch = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ')

/** Text terms pulled out of a pane's extra data, normalized and deduplicated. */
export function normalizeTerms(terms: readonly string[]): string[] {
  return [...new Set(terms.map((term) => normalizeSearch(term)).filter(Boolean))]
}

export function filterSources(sources: PaletteSource[], query: string): PaletteSource[] {
  const actionsOnly = query.trimStart().startsWith('>')
  const normalized = normalizeSearch(actionsOnly ? query.trimStart().slice(1) : query)
  const source = actionsOnly
    ? sources.filter((group) => !['sessions', 'panes'].includes(group.id))
    : sources
  if (!normalized) return source

  // Split the query into words; every word must match at least one search
  // term. E.g. "theme light" matches an item with terms ["theme", "light"].
  const queryWords = normalized.split(/\s+/).filter(Boolean)
  const matched = source
    .flatMap((group) => group.items)
    .filter((item) =>
      queryWords.every((word) => item.keywords.some((term) => normalizeSearch(term).includes(word))),
    )
  return matched.length > 0
    ? [{ id: 'results', label: 'Results', order: 0, scopes: [], items: matched }]
    : []
}
