// ─── Public shapes ────────────────────────────────────────────────────────────
// The engine is UI-agnostic: it scores plain documents and hands back ranges.
// Rendering (icons, badges, shortcuts, rows) belongs to the host app.

import type { MatchTier } from "./match"

/** Scope name a query prefix maps to (`>` → `actions`, `@` → `panes`, …). */
export type QueryScope = string

/** Searchable field of a document. Weights live in `rank.ts`. */
export type FieldKey = "title" | "keywords" | "description" | "group" | "id" | "meta"

/** Half-open `[start, end)` offsets into the *original* text of a field. */
export interface TextRange {
  start: number
  end: number
}

/**
 * One searchable document. Every field is a plain string — no JSX, no React
 * nodes — so documents can be built lazily, cached, and scored off the render
 * path.
 */
export interface SearchDoc {
  /** Stable and unique within an index. */
  id: string
  title: string
  /** Aliases and synonyms: abbreviations, verbs, legacy names. */
  keywords?: readonly string[]
  description?: string
  /** Sub-group label inside a source (rendered as a section header). */
  group?: string
  /** Extra searchable strings, keyed by label (pane id, session, path, …). */
  meta?: Readonly<Record<string, string>>
  /** Scopes this document answers to. Omitted = every scope. */
  scopes?: readonly QueryScope[]
  /** Small static nudge added to the score. Keep it well below 0.2. */
  priority?: number
  /** Floats the document above unpinned matches. */
  pinned?: boolean
  /** Declaration order, used as the first tie-break and for empty queries. */
  order?: number
}

/** Highlight ranges per field, in original-text coordinates. */
export interface RangeMap {
  title?: TextRange[]
  description?: TextRange[]
  group?: TextRange[]
  id?: TextRange[]
  /** One entry per keyword, indexed like `doc.keywords`. */
  keywords?: TextRange[][]
  meta?: Record<string, TextRange[]>
}

/** The best match of one query token, kept for debugging and rendering. */
export interface FieldMatch {
  field: FieldKey
  /** Index into `doc.keywords` for keyword matches, else 0. */
  part: number
  /** Key into `doc.meta` for meta matches. */
  metaKey?: string
  /** Tier score × field weight. */
  score: number
  tier: MatchTier
}

export interface ScoredDoc {
  id: string
  doc: SearchDoc
  score: number
  /** One entry per positive token, in query order. */
  matches: FieldMatch[]
  ranges: RangeMap
}

export interface ParsedToken {
  /** Normalized token text. */
  text: string
  /** The token as typed. */
  raw: string
  negated: boolean
  /** Quoted tokens only match contiguously. */
  phrase: boolean
}

export interface ParsedQuery {
  raw: string
  scope: QueryScope | null
  /** The prefix character that selected the scope, if any. */
  scopePrefix: string | null
  tokens: ParsedToken[]
  /** True when the query has no positive token to score against. */
  empty: boolean
}

export interface RecencyEntry {
  count: number
  lastUsedAt: number
}

export interface SearchOptions {
  /** Max documents returned. Defaults to the index's `limit`. */
  limit?: number
  fuzzy?: boolean
  typo?: boolean
  /** Timestamp for recency decay. Defaults to `Date.now()`. */
  now?: number
  /** Frecency lookup, usually backed by a persisted MRU store. */
  recency?: (id: string) => RecencyEntry | undefined
  /** Context boost (focused pane, current session, …). */
  boost?: (doc: SearchDoc) => number
  /**
   * Enables result memoization for callers whose `boost`/`recency` closures
   * change identity every render. Without it, dynamic options bypass the memo.
   */
  cacheKey?: string
  /** Overrides the scope parsed from the query. `null` disables scoping. */
  scope?: QueryScope | null
  /**
   * Fields whose highlight ranges are worth collecting. Scoring always uses
   * every field; this only limits the range work, which is pure overhead for
   * fields the host never renders. Omitted = ranges for every field.
   */
  highlightFields?: readonly FieldKey[]
}

export interface SearchTimings {
  parse: number
  /** Candidate filtering plus scoring, in one pass. */
  match: number
  sort: number
  total: number
}

export interface SearchResult {
  items: ScoredDoc[]
  /** Matches before `limit` was applied. */
  total: number
  truncated: boolean
  query: ParsedQuery
  timings: SearchTimings
}

export interface IndexConfig {
  fuzzy?: boolean
  typo?: boolean
  limit?: number
  scopePrefixes?: Readonly<Record<string, QueryScope>>
  fieldWeights?: Partial<Record<FieldKey, number>>
  /** Result cache size. `0` disables memoization. */
  memoSize?: number
}

export interface SearchIndex {
  /** Bumped on every mutation; part of every memo key. */
  readonly version: number
  readonly size: number
  setDocs(docs: readonly SearchDoc[]): void
  upsert(doc: SearchDoc): void
  remove(id: string): boolean
  get(id: string): SearchDoc | undefined
  clear(): void
  search(query: string, options?: SearchOptions): SearchResult
}
