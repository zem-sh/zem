// Public API for @zem-sh/command-search
export type {
  QueryScope, FieldKey, TextRange, SearchDoc, RangeMap, FieldMatch, ScoredDoc,
  ParsedToken, ParsedQuery, RecencyEntry, SearchOptions, SearchTimings,
  SearchResult, IndexConfig, SearchIndex,
} from "./types"

export { normalizeText, normalizeToken, charMask, trigramBloomInto } from "./normalize"
export type { NormalizedText } from "./normalize"

export { parseQuery, DEFAULT_SCOPE_PREFIXES } from "./query"

export { matchToken, matchContiguous, matchFuzzy, matchTypo, TIER_SCORES } from "./match"
export type { MatchTier, NormMatch, MatchOptions } from "./match"

export {
  DEFAULT_FIELD_WEIGHTS, PHRASE_BONUS, SAME_FIELD_BONUS, PINNED_BONUS,
  RECENCY_WEIGHT, RECENCY_DECAY_MS, RECENCY_COUNT_CAP,
  recencyScore, rankScore, compareScored,
} from "./rank"
export type { RankInput } from "./rank"

export { mergeRanges, toSegments } from "./highlight"
export type { Segment } from "./highlight"

export { createIndex, searchDocs, DEFAULT_LIMIT } from "./search-index"
