// ─── Search index ─────────────────────────────────────────────────────────────
// A mutable set of documents with precomputed normalized fields. Queries filter
// candidates with cheap necessary conditions (document character mask, then per
// field a character mask and a trigram Bloom filter) and score the survivors.
//
// Narrowing never changes which documents match: every test is a necessary
// condition for the tier it guards, so false positives only cost a little work.
// Highlight ranges are collected after ranking, for the documents actually
// returned and (optionally) only for the fields the host renders.
//
// Per-source indexes are the intended usage: a host keeps one index per source
// and merges the ranked results, so a change in one source never rebuilds the
// others.

import type {
  FieldKey,
  FieldMatch,
  IndexConfig,
  ParsedToken,
  RangeMap,
  ScoredDoc,
  SearchDoc,
  SearchIndex,
  SearchOptions,
  SearchResult,
  TextRange,
} from "./types"
import type { MatchTier, NormMatch } from "./match"
import type { NormalizedText } from "./normalize"
import { charMask, normalizeText, trigramBloomInto } from "./normalize"
import { DEFAULT_SCOPE_PREFIXES, parseQuery } from "./query"
import { matchContiguous, matchFuzzy, matchTypo } from "./match"
import { DEFAULT_FIELD_WEIGHTS, PHRASE_BONUS, SAME_FIELD_BONUS, compareScored, rankScore } from "./rank"
import { mergeRanges } from "./highlight"

export const DEFAULT_LIMIT = 200
const DEFAULT_MEMO_SIZE = 32

interface IndexedField {
  key: FieldKey
  /** Index into `doc.keywords` for keyword fields, else 0. */
  part: number
  metaKey?: string
  norm: NormalizedText
  weight: number
  /** Character mask of this field alone. */
  mask: number
  /** Trigram Bloom filter of this field: low and high 32 bits. */
  gramsLo: number
  gramsHi: number
}

interface IndexedDoc {
  doc: SearchDoc
  fields: IndexedField[]
  /** Union of every field's character mask. */
  mask: number
  slot: number
}

interface ScoreContext {
  fuzzy: boolean
  typo: boolean
  now: number
  options: SearchOptions
}

/** Per-token narrowing data, computed once per query. */
interface TokenInfo {
  token: ParsedToken
  mask: number
  gramsLo: number
  gramsHi: number
}

const clock = (): number =>
  typeof performance !== "undefined" ? performance.now() : Date.now()

const bloomScratch = [0, 0]

export function createIndex(
  docs: readonly SearchDoc[] = [],
  config: IndexConfig = {},
): SearchIndex {
  const fieldWeights: Record<FieldKey, number> = { ...DEFAULT_FIELD_WEIGHTS }
  const weightOverrides = config.fieldWeights
  if (weightOverrides !== undefined) {
    for (const key of Object.keys(weightOverrides) as FieldKey[]) {
      const value = weightOverrides[key]
      if (typeof value === "number") fieldWeights[key] = value
    }
  }
  const scopePrefixes = config.scopePrefixes ?? DEFAULT_SCOPE_PREFIXES
  const defaultFuzzy = config.fuzzy ?? true
  const defaultTypo = config.typo ?? true
  const defaultLimit = config.limit ?? DEFAULT_LIMIT
  const memoSize = config.memoSize ?? DEFAULT_MEMO_SIZE

  let slots: Array<IndexedDoc | null> = []
  let idToSlot = new Map<string, number>()
  let version = 0
  const memo = new Map<string, SearchResult>()

  function build(doc: SearchDoc, slot: number): IndexedDoc {
    const fields: IndexedField[] = []
    let mask = 0

    const push = (key: FieldKey, part: number, text: string, metaKey?: string): void => {
      if (!text) return
      const norm = normalizeText(text)
      if (!norm.text) return
      const fieldMask = charMask(norm.text)
      trigramBloomInto(norm.text, bloomScratch)
      fields.push({
        key,
        part,
        metaKey,
        norm,
        weight: fieldWeights[key],
        mask: fieldMask,
        gramsLo: bloomScratch[0]!,
        gramsHi: bloomScratch[1]!,
      })
      mask |= fieldMask
    }

    push("title", 0, doc.title)
    const keywords = doc.keywords
    if (keywords !== undefined) {
      for (let i = 0; i < keywords.length; i++) push("keywords", i, keywords[i]!)
    }
    push("description", 0, doc.description ?? "")
    push("group", 0, doc.group ?? "")
    push("id", 0, doc.id)
    const meta = doc.meta
    if (meta !== undefined) {
      for (const [metaKey, value] of Object.entries(meta)) push("meta", 0, value, metaKey)
    }

    return { doc, fields, mask, slot }
  }

  function invalidate(): void {
    version++
    memo.clear()
  }

  function setDocs(next: readonly SearchDoc[]): void {
    slots = []
    idToSlot = new Map()
    for (const doc of next) {
      // First declaration wins, so a duplicated id cannot silently shadow.
      if (idToSlot.has(doc.id)) continue
      const slot = slots.length
      idToSlot.set(doc.id, slot)
      slots.push(build(doc, slot))
    }
    invalidate()
  }

  function upsert(doc: SearchDoc): void {
    const existing = idToSlot.get(doc.id)
    if (existing === undefined) {
      const slot = slots.length
      idToSlot.set(doc.id, slot)
      slots.push(build(doc, slot))
    } else {
      slots[existing] = build(doc, existing)
    }
    invalidate()
  }

  function remove(id: string): boolean {
    const slot = idToSlot.get(id)
    if (slot === undefined) return false
    slots[slot] = null
    idToSlot.delete(id)
    invalidate()
    return true
  }

  function clear(): void {
    slots = []
    idToSlot = new Map()
    invalidate()
  }

  function get(id: string): SearchDoc | undefined {
    const slot = idToSlot.get(id)
    return slot === undefined ? undefined : slots[slot]?.doc
  }

  function isExcluded(
    entry: IndexedDoc,
    negative: readonly ParsedToken[],
    masks: readonly number[],
  ): boolean {
    for (let i = 0; i < negative.length; i++) {
      const mask = masks[i]!
      if ((entry.mask & mask) !== mask) continue
      const token = negative[i]!
      for (const field of entry.fields) {
        if ((field.mask & mask) !== mask) continue
        // Negation is strict: a scattered subsequence must never silently hide
        // a row the user can see.
        if (matchContiguous(field.norm, token.text) !== null) return true
      }
    }
    return false
  }

  function recordRanges(ranges: RangeMap, field: IndexedField, normRanges: Array<[number, number]>): void {
    const converted: TextRange[] = []
    for (const [rawStart, rawEnd] of normRanges) {
      // Separators collapse to spaces in normalized text; trimming them keeps a
      // highlight from swallowing the punctuation around the match.
      let start = rawStart
      let end = rawEnd
      while (start < end && field.norm.text.charCodeAt(start) === 32) start++
      while (end > start && field.norm.text.charCodeAt(end - 1) === 32) end--
      if (end <= start) continue
      converted.push({ start: field.norm.start[start]!, end: field.norm.end[end - 1]! })
    }
    if (converted.length === 0) return

    if (field.key === "keywords") {
      const list = (ranges.keywords ??= [])
      list[field.part] = mergeRanges([...(list[field.part] ?? []), ...converted])
      return
    }
    if (field.key === "meta") {
      const map = (ranges.meta ??= {})
      const key = field.metaKey ?? ""
      map[key] = mergeRanges([...(map[key] ?? []), ...converted])
      return
    }
    if (field.key === "title") {
      ranges.title = mergeRanges([...(ranges.title ?? []), ...converted])
      return
    }
    if (field.key === "description") {
      ranges.description = mergeRanges([...(ranges.description ?? []), ...converted])
      return
    }
    if (field.key === "group") {
      ranges.group = mergeRanges([...(ranges.group ?? []), ...converted])
      return
    }
    ranges.id = mergeRanges([...(ranges.id ?? []), ...converted])
  }

  /**
   * Best match of one token in one field, using the cheapest tier the field can
   * possibly satisfy:
   *   • a contiguous match needs every token character, and (for tokens of three
   *     or more characters) every token trigram — both are Bloom/mask tests;
   *   • a fuzzy match needs every token character in this one field;
   *   • a typo match needs no character at all, so it always stays reachable.
   * Phrases are contiguous-only. Every skipped tier is one that provably cannot
   * match, so the outcome is identical to running all of them.
   */
  function matchField(
    field: IndexedField,
    info: TokenInfo,
    ctx: ScoreContext,
  ): NormMatch | null {
    const token = info.token
    let hit: NormMatch | null = null

    if ((field.mask & info.mask) === info.mask) {
      const gramsPossible =
        (field.gramsLo & info.gramsLo) === info.gramsLo &&
        (field.gramsHi & info.gramsHi) === info.gramsHi
      if (gramsPossible) hit = matchContiguous(field.norm, token.text)
      if (hit === null && ctx.fuzzy && !token.phrase) hit = matchFuzzy(field.norm, token.text)
    }

    if (hit === null || hit.tier === "fuzzy") {
      if (ctx.typo && !token.phrase) {
        const typo = matchTypo(field.norm, token.text)
        if (typo !== null && (hit === null || typo.score > hit.score)) hit = typo
      }
    }
    return hit
  }

  function scoreDoc(
    entry: IndexedDoc,
    positive: readonly TokenInfo[],
    ctx: ScoreContext,
  ): ScoredDoc | null {
    const matches: FieldMatch[] = []
    const tokenScores: number[] = []
    let phraseBonus = 0
    let firstField: FieldKey | null = null
    let sameField = true

    for (const info of positive) {
      const token = info.token
      let bestScore = -1
      let bestField: FieldKey | null = null
      let bestTier: MatchTier = "substring"
      let bestPart = 0
      let bestMetaKey: string | undefined

      for (const field of entry.fields) {
        const hit = matchField(field, info, ctx)
        if (hit === null) continue
        const weighted = hit.score * field.weight
        if (weighted > bestScore) {
          bestScore = weighted
          bestField = field.key
          bestTier = hit.tier
          bestPart = field.part
          bestMetaKey = field.metaKey
        }
      }

      // AND semantics: a token that matches nothing rejects the document.
      if (bestField === null) return null

      tokenScores.push(bestScore)
      const match: FieldMatch = { field: bestField, part: bestPart, score: bestScore, tier: bestTier }
      if (bestMetaKey !== undefined) match.metaKey = bestMetaKey
      matches.push(match)
      if (token.phrase) phraseBonus += PHRASE_BONUS
      if (firstField === null) firstField = bestField
      else if (firstField !== bestField) sameField = false
    }

    const score = rankScore({
      doc: entry.doc,
      tokenScores,
      phraseBonus,
      sameFieldBonus: sameField && positive.length > 1 ? SAME_FIELD_BONUS : 0,
      now: ctx.now,
      recency: ctx.options.recency?.(entry.doc.id),
      boost: ctx.options.boost?.(entry.doc),
    })

    // Ranges are filled in after ranking, for the documents actually returned.
    return { id: entry.doc.id, doc: entry.doc, score, matches, ranges: {} }
  }

  /**
   * Highlight ranges for one ranked document. Only called for documents that
   * survived the limit, and only for the fields the host asked for.
   */
  function collectRanges(
    entry: IndexedDoc,
    positive: readonly TokenInfo[],
    ctx: ScoreContext,
    ranges: RangeMap,
    highlight: ReadonlySet<FieldKey> | null,
  ): void {
    for (const info of positive) {
      for (const field of entry.fields) {
        if (highlight !== null && !highlight.has(field.key)) continue
        const hit = matchField(field, info, ctx)
        if (hit === null) continue
        recordRanges(ranges, field, hit.ranges)
      }
    }
  }

  function search(query: string, options: SearchOptions = {}): SearchResult {
    const started = clock()

    const highlightFields = options.highlightFields
    const highlight = highlightFields === undefined ? null : new Set(highlightFields)

    const dynamic = options.boost !== undefined || options.recency !== undefined
    const memoKey =
      memoSize > 0 && (options.cacheKey !== undefined || !dynamic)
        ? [
            version,
            query,
            options.limit ?? defaultLimit,
            options.fuzzy ?? defaultFuzzy,
            options.typo ?? defaultTypo,
            options.scope ?? "",
            options.cacheKey ?? "",
            highlightFields === undefined ? "" : highlightFields.join(","),
          ].join("|")
        : null

    if (memoKey !== null) {
      const hit = memo.get(memoKey)
      if (hit !== undefined) return hit
    }

    const parseStart = clock()
    const parsed = parseQuery(query, scopePrefixes)
    const parseMs = clock() - parseStart

    const scope = options.scope !== undefined ? options.scope : parsed.scope
    const fuzzy = options.fuzzy ?? defaultFuzzy
    const typo = options.typo ?? defaultTypo
    const limit = Math.max(0, options.limit ?? defaultLimit)
    const ctx: ScoreContext = { fuzzy, typo, now: options.now ?? Date.now(), options }

    const positive: TokenInfo[] = []
    const negative: ParsedToken[] = []
    const negativeMasks: number[] = []
    for (const token of parsed.tokens) {
      if (token.negated) {
        negative.push(token)
        negativeMasks.push(charMask(token.text))
        continue
      }
      const mask = charMask(token.text)
      trigramBloomInto(token.text, bloomScratch)
      positive.push({
        token,
        mask,
        gramsLo: bloomScratch[0]!,
        gramsHi: bloomScratch[1]!,
      })
    }

    const matchStart = clock()
    const scored: ScoredDoc[] = []
    const declared: ScoredDoc[] = []
    let total = 0

    for (const entry of slots) {
      if (entry === null) continue
      if (scope !== null && entry.doc.scopes !== undefined && !entry.doc.scopes.includes(scope)) {
        continue
      }
      if (negative.length > 0 && isExcluded(entry, negative, negativeMasks)) continue

      if (positive.length === 0) {
        // Nothing to score against: keep declaration order.
        declared.push({ id: entry.doc.id, doc: entry.doc, score: 0, matches: [], ranges: {} })
        total++
        continue
      }

      let pass = true
      for (let i = 0; i < positive.length; i++) {
        const mask = positive[i]!.mask
        if ((entry.mask & mask) !== mask) {
          pass = false
          break
        }
      }
      if (!pass) continue

      const hit = scoreDoc(entry, positive, ctx)
      if (hit === null) continue
      scored.push(hit)
      total++
    }
    const matchMs = clock() - matchStart

    const sortStart = clock()
    const list = positive.length === 0 ? declared : scored
    if (positive.length === 0) {
      list.sort((a, b) => (a.doc.order ?? 0) - (b.doc.order ?? 0) || a.doc.title.localeCompare(b.doc.title))
    } else {
      list.sort(compareScored)
    }
    const truncated = list.length > limit
    const items = truncated ? list.slice(0, limit) : list

    // Range collection is deferred to the rows that are actually returned: for
    // a query that matches everything, most of the work above would otherwise
    // be spent on highlights nobody renders.
    if (positive.length > 0) {
      for (const item of items) {
        const slot = idToSlot.get(item.id)
        const entry = slot === undefined ? undefined : slots[slot]
        if (entry === undefined || entry === null) continue
        collectRanges(entry, positive, ctx, item.ranges, highlight)
      }
    }
    const sortMs = clock() - sortStart

    const result: SearchResult = {
      items,
      total,
      truncated,
      query: parsed,
      timings: { parse: parseMs, match: matchMs, sort: sortMs, total: clock() - started },
    }

    if (memoKey !== null) {
      memo.set(memoKey, result)
      while (memo.size > memoSize) {
        const oldest = memo.keys().next()
        if (oldest.done === true) break
        memo.delete(oldest.value)
      }
    }

    return result
  }

  setDocs(docs)

  return {
    get version() {
      return version
    },
    get size() {
      return idToSlot.size
    },
    setDocs,
    upsert,
    remove,
    get,
    clear,
    search,
  }
}

/** One-shot convenience: build an index, run one query, throw it away. */
export function searchDocs(
  docs: readonly SearchDoc[],
  query: string,
  options?: SearchOptions,
  config?: IndexConfig,
): SearchResult {
  return createIndex(docs, config).search(query, options)
}
