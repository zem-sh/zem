// ─── Engine path (v2) ─────────────────────────────────────────────────────────
// Builds one index from every source's items and turns a ranked result back
// into grouped rows. The index is rebuilt only when the sources change, never
// per keystroke; ranking, scopes, negation and highlight ranges come from
// @zem-sh/command-search.
//
// Grouping rules:
//   • no positive token  → declared source order, uncapped (today's behaviour),
//                          with the most recently run items lifted into a
//                          `Recent` group on top
//   • searching          → groups ordered by their best item's score, each capped
//                          at `source.cap ?? DEFAULT_GROUP_CAP`, plus a
//                          `Best matches` group holding the top hits across
//                          sources. Items shown there are not repeated in their
//                          own group, so no row appears twice in the listbox.

import { useMemo } from 'react'
import {
  DEFAULT_LIMIT,
  createIndex,
  normalizeToken,
  parseQuery,
  type ParsedQuery,
  type RangeMap,
  type SearchDoc,
  type SearchIndex,
  type SearchTimings,
} from '@zem-sh/command-search'
import { usePaletteRecencyStore } from '@/store/palette-recency-store'
import { usePaletteContext } from './context'
import type { PaletteItem, PaletteSource } from './types'

/** Rows per source while searching; the rest are counted, not rendered. */
export const DEFAULT_GROUP_CAP = 8
/** Cross-source top hits rendered in their own group while searching. */
export const BEST_MATCH_LIMIT = 5
/** Most recently run items shown above the declared order on an empty query. */
export const RECENT_LIMIT = 5
/** The only fields a row highlights, so the engine skips the rest. */
const RENDERED_FIELDS = ['title', 'description'] as const
/** Shortest prefix relationship that counts as naming a subject, so a one or
 *  two character query cannot lead every subject starting with it. */
const NAMES_SUBJECT_MIN = 3

/** A token names a subject when either is a prefix of the other, as a whole or
 *  word by word: `term` names `terminal`, `explorer` names `File Explorer`. */
function namesSubject(token: string, subject: string): boolean {
  const named = (a: string, b: string): boolean =>
    Math.min(a.length, b.length) >= NAMES_SUBJECT_MIN && (a.startsWith(b) || b.startsWith(a))
  return named(token, subject) || subject.split(' ').some((word) => named(token, word))
}

export interface EngineGroup {
  id: string
  label: string
  items: PaletteItem[]
  /** Matches in this source, including any shown in `Best matches`. */
  total: number
  /** Matches this group did not render (cap, or lifted into `Best matches`). */
  hidden: number
}

export interface EngineGroups {
  groups: EngineGroup[]
  /** Rows rendered across every group. */
  shown: number
  /** Matches before any cap. */
  total: number
  /** Matches not rendered anywhere. */
  hidden: number
  /** True when the engine's own result limit dropped matches. */
  truncated: boolean
  query: ParsedQuery
  /** Highlight ranges per item id, for the renderer. */
  ranges: Map<string, RangeMap>
  /** Documents in the index. */
  size: number
  /** Cost of the last index build, in ms. */
  buildMs: number
  /** Cost of the last search, in ms. */
  timings: SearchTimings
}

/** Wraps already-filtered sources (legacy path) in the engine's group shape. */
export function toEngineGroups(sources: readonly PaletteSource[]): EngineGroup[] {
  return sources.map((source) => ({
    id: source.id,
    label: source.label,
    items: source.items,
    total: source.items.length,
    hidden: 0,
  }))
}

interface SourceAccum {
  group: EngineGroup
  /** Matches lifted into `Best matches`, so they are not counted as hidden. */
  lifted: number
}

export function useEngineGroups(
  sources: PaletteSource[],
  query: string,
  enabled: boolean,
): EngineGroups | null {
  const context = usePaletteContext()
  const entries = usePaletteRecencyStore((s) => s.entries)
  const pinned = usePaletteRecencyStore((s) => s.pinned)
  const usageVersion = usePaletteRecencyStore((s) => s.version)

  const built = useMemo(() => {
    const docs: SearchDoc[] = []
    const items = new Map<string, PaletteItem>()
    const sourceOf = new Map<string, PaletteSource>()
    const pinnedIds = new Set(pinned)
    let order = 0
    for (const source of sources) {
      for (const item of source.items) {
        items.set(item.id, item)
        sourceOf.set(item.id, source)
        docs.push({
          id: item.id,
          title: item.title,
          keywords: item.keywords,
          description: item.description,
          group: source.label,
          meta: item.meta,
          scopes: item.scopes ?? source.scopes,
          pinned: pinnedIds.has(item.id),
          priority: item.priority,
          order: order++,
        })
      }
    }
    return { docs, items, sourceOf }
  }, [sources, pinned])

  // Items whose subject the query names. Naming a pane kind means "open one",
  // which the score cannot express: an existing pane of that kind wins on the
  // focused-pane boost, and the variants of the create command differ only by
  // how long their titles are.
  const leadIds = useMemo(() => {
    const tokens = parseQuery(query).tokens.filter((token) => !token.negated)
    const ids = new Set<string>()
    if (tokens.length === 0) return ids
    for (const item of built.items.values()) {
      if (item.leadSubject === undefined) continue
      const subject = normalizeToken(item.leadSubject)
      if (subject === '') continue
      if (tokens.some((token) => namesSubject(token.text, subject))) ids.add(item.id)
    }
    return ids
  }, [query, built])

  // Most recently run items that still exist, newest first.
  const recent = useMemo(() => {
    const list: Array<{ id: string; at: number; count: number }> = []
    for (const id of Object.keys(entries)) {
      if (!built.items.has(id)) continue
      const entry = entries[id]!
      list.push({ id, at: entry.lastUsedAt, count: entry.count })
    }
    list.sort((a, b) => b.at - a.at || b.count - a.count || (a.id < b.id ? -1 : 1))
    return list.slice(0, RECENT_LIMIT).map((entry) => entry.id)
  }, [entries, built.items])

  const index = useMemo((): { index: SearchIndex; buildMs: number } | null => {
    if (!enabled) return null
    const started = performance.now()
    const created = createIndex(built.docs)
    return { index: created, buildMs: performance.now() - started }
  }, [built.docs, enabled])

  return useMemo(() => {
    if (index === null) return null
    const result = index.index.search(query, {
      limit: DEFAULT_LIMIT,
      boost: context.boost,
      recency: (id) => entries[id],
      // Focus and usage both change the ranking, so both belong in the memo key.
      cacheKey: `${context.key}|${usageVersion}`,
      // Rows render the title and the description; ranges for keywords, group,
      // id and meta would be computed and thrown away.
      highlightFields: RENDERED_FIELDS,
    })

    const ranges = new Map<string, RangeMap>()
    const groups: EngineGroup[] = []
    const bySource = new Map<string, SourceAccum>()
    const best: PaletteItem[] = []
    const searching = !result.query.empty
    // A short result set reads better grouped by source than split by score.
    const useBest = searching && result.total > BEST_MATCH_LIMIT
    const recentIds = searching ? null : new Set(recent)

    // Lead items go ahead of everything else, so `Best matches` opens with
    // them, and their declared priority orders them: a query that only matches
    // a variant loosely (`terminals`) scores the variants in any order.
    let ranked = result.items
    if (leadIds.size > 0) {
      const lead = result.items.filter((scored) => leadIds.has(scored.id))
      lead.sort(
        (a, b) => (b.doc.priority ?? 0) - (a.doc.priority ?? 0) || b.score - a.score,
      )
      ranked = [...lead, ...result.items.filter((scored) => !leadIds.has(scored.id))]
    }

    for (const scored of ranked) {
      const item = built.items.get(scored.id)
      const source = built.sourceOf.get(scored.id)
      if (item === undefined || source === undefined) continue
      ranges.set(scored.id, scored.ranges)

      // Groups are created on first encounter, and results arrive score-ordered,
      // so this is already "ordered by best item score".
      let accum = bySource.get(source.id)
      if (accum === undefined) {
        accum = {
          group: { id: source.id, label: source.label, items: [], total: 0, hidden: 0 },
          lifted: 0,
        }
        bySource.set(source.id, accum)
        groups.push(accum.group)
      }
      const group = accum.group
      group.total++

      if (recentIds !== null && recentIds.has(item.id)) {
        accum.lifted++
        continue
      }

      if (useBest && best.length < BEST_MATCH_LIMIT) {
        best.push(item)
        accum.lifted++
        continue
      }

      const cap = searching ? (source.cap ?? DEFAULT_GROUP_CAP) : Number.POSITIVE_INFINITY
      if (group.items.length < cap) group.items.push(item)
    }

    for (const { group, lifted } of bySource.values()) {
      group.hidden = group.total - group.items.length - lifted
    }

    // A source whose every match made the best group has nothing left to show.
    const visible = groups.filter((group) => group.items.length > 0)
    if (recentIds !== null) {
      const items = recent
        .map((id) => built.items.get(id))
        .filter((item): item is PaletteItem => item !== undefined)
      if (items.length > 0) {
        visible.unshift({ id: 'recent', label: 'Recent', items, total: items.length, hidden: 0 })
      }
    }
    if (best.length > 0) {
      visible.unshift({
        id: 'best',
        label: 'Best matches',
        items: best,
        total: best.length,
        hidden: 0,
      })
    }

    const shown = visible.reduce((sum, group) => sum + group.items.length, 0)
    return {
      groups: visible,
      shown,
      total: result.total,
      hidden: Math.max(0, result.total - shown),
      truncated: result.truncated,
      query: result.query,
      ranges,
      size: index.index.size,
      buildMs: index.buildMs,
      timings: result.timings,
    }
  }, [index, query, built, context, entries, recent, usageVersion, leadIds])
}
