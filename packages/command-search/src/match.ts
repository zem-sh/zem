// ─── Token matching ───────────────────────────────────────────────────────────
// Six tiers, best first. Exact tiers answer the common case in one `indexOf`;
// fuzzy and typo tiers only run when nothing matched contiguously. The tiers are
// also exported individually so an index can skip the ones a field cannot
// possibly satisfy (see `search-index.ts`).

import type { NormalizedText } from "./normalize"
import { charMask } from "./normalize"

export type MatchTier = "exact" | "prefix" | "word" | "boundary" | "substring" | "fuzzy" | "typo"

export interface NormMatch {
  tier: MatchTier
  /** Unweighted tier score, including position bonus and length penalty. */
  score: number
  /** `[start, end)` spans in normalized coordinates. */
  ranges: Array<[number, number]>
}

export interface MatchOptions {
  fuzzy: boolean
  typo: boolean
  /** Phrases must match contiguously — no fuzzy, no typo. */
  exactOnly?: boolean
}

export const TIER_SCORES = {
  exact: 1,
  prefix: 0.9,
  word: 0.85,
  boundary: 0.8,
  substring: 0.6,
  fuzzyMin: 0.2,
  fuzzyMax: 0.5,
  /** Hard ceiling for fuzzy, kept below `substring` so tiers never invert. */
  fuzzyCap: 0.55,
  typo: 0.35,
} as const

// Must stay below the smallest tier gap (0.05) so an early match in a lower
// tier can never outscore a later match in a higher one.
const POSITION_BONUS = 0.04
const LONG_FIELD = 40
const LENGTH_PENALTY = 0.05
const FUZZY_MAX_ATTEMPTS = 16
const FUZZY_GAP_PENALTY = 0.02
const FUZZY_RUN_BONUS = 0.02
const FUZZY_BOUNDARY_BONUS = 0.02
/** Widest single gap tolerated in a boundary-aligned fuzzy match. */
const FUZZY_MAX_GAP = 6

/** Longer fields are slightly less likely to be what the user meant. */
function lengthPenalty(len: number): number {
  return LENGTH_PENALTY * Math.max(0, (len - LONG_FIELD) / LONG_FIELD)
}

export function matchToken(field: NormalizedText, token: string, options: MatchOptions): NormMatch | null {
  const text = field.text
  const len = text.length
  if (len === 0 || token.length === 0) return null

  const contiguous = matchContiguous(field, token)
  if (contiguous !== null) return contiguous

  if (options.exactOnly) return null

  let best: NormMatch | null = null
  if (options.fuzzy) {
    best = matchFuzzy(field, token)
  }
  if (options.typo) {
    const typo = matchTypo(field, token)
    if (typo !== null && (best === null || typo.score > best.score)) best = typo
  }
  return best
}

/** The contiguous tiers: exact, prefix, word, boundary, substring. */
export function matchContiguous(field: NormalizedText, token: string): NormMatch | null {
  const text = field.text
  const len = text.length
  if (len === 0 || token.length === 0) return null

  const pos = text.indexOf(token)
  if (pos < 0) return null

  const end = pos + token.length
  let tier: MatchTier
  let base: number
  if (pos === 0 && end === len) {
    tier = "exact"
    base = TIER_SCORES.exact
  } else if (pos === 0) {
    tier = "prefix"
    base = TIER_SCORES.prefix
  } else if (field.boundaries[pos] === 1) {
    const endsWord =
      end === len || text.charCodeAt(end) === 32 || field.boundaries[end] === 1
    tier = endsWord ? "word" : "boundary"
    base = endsWord ? TIER_SCORES.word : TIER_SCORES.boundary
  } else {
    tier = "substring"
    base = TIER_SCORES.substring
  }
  // A match that starts later in the field is a weaker signal. A match at
  // position 0 gets no bonus, which keeps `exact` strictly above `prefix`.
  const bonus = pos > 0 ? POSITION_BONUS * (1 - pos / len) : 0
  return {
    tier,
    score: Math.max(0, base + bonus - lengthPenalty(len)),
    ranges: [[pos, end]],
  }
}

/**
 * Ordered-subsequence match: every token character appears in the field, in
 * order, with gaps allowed. Scoring rewards consecutive runs and matches that
 * land on word boundaries, so `cpane` prefers `close pane` over `copy lane`.
 */
export function matchFuzzy(field: NormalizedText, token: string): NormMatch | null {
  const text = field.text
  const tokenLength = token.length
  if (tokenLength < 2) return null

  // Necessary condition, and much cheaper than the attempt loop: if no ordered
  // subsequence exists at all, no start position can produce a match.
  if (!hasSubsequence(text, token)) return null

  const positions = scratchPositions(tokenLength)
  const first = token.charCodeAt(0)
  let best: NormMatch | null = null
  let bestScore = -1
  let attempts = 0

  for (let i = 0; i < text.length && attempts < FUZZY_MAX_ATTEMPTS; i++) {
    if (text.charCodeAt(i) !== first) continue
    attempts++

    let cursor = i
    let complete = true
    for (let k = 0; k < tokenLength; k++) {
      const idx = text.indexOf(token[k]!, cursor)
      if (idx < 0) {
        complete = false
        break
      }
      positions[k] = idx
      cursor = idx + 1
    }
    if (!complete) continue

    let gaps = 0
    let maxGap = 0
    let longestRun = 1
    let run = 1
    let boundaryHits = 0
    for (let k = 0; k < tokenLength; k++) {
      const p = positions[k]!
      if (field.boundaries[p] === 1) boundaryHits++
      if (k === 0) continue
      const gap = p - positions[k - 1]! - 1
      if (gap === 0) {
        run++
        if (run > longestRun) longestRun = run
      } else {
        gaps += gap
        if (gap > maxGap) maxGap = gap
        run = 1
      }
    }

    // A sparse subsequence is noise, not an abbreviation: `pane` must not match
    // `appearance`, and `theme` must not match `the focused terminal`. A match
    // survives when it is dense (no more gaps than transitions) or when it
    // starts on a word boundary and no single gap is wide.
    const dense = gaps <= tokenLength - 1
    if (!dense && !(field.boundaries[positions[0]!] === 1 && maxGap <= FUZZY_MAX_GAP)) continue

    const score = fuzzyScoreFrom(gaps, longestRun, boundaryHits, text.length)
    if (best === null || score > bestScore) {
      bestScore = score
      best = { tier: "fuzzy", score, ranges: toRanges(positions, tokenLength) }
    }
  }
  return best
}

/** Greedy subsequence test: exact for existence, one pass, no allocation. */
function hasSubsequence(text: string, token: string): boolean {
  const tokenLength = token.length
  let k = 0
  for (let i = 0; i < text.length && k < tokenLength; i++) {
    if (text.charCodeAt(i) === token.charCodeAt(k)) k++
  }
  return k === tokenLength
}

let positionsScratch = new Int32Array(32)

function scratchPositions(length: number): Int32Array {
  if (positionsScratch.length < length) {
    positionsScratch = new Int32Array(Math.max(length, positionsScratch.length * 2))
  }
  return positionsScratch
}

function fuzzyScoreFrom(
  gaps: number,
  longestRun: number,
  boundaryHits: number,
  fieldLength: number,
): number {
  const raw =
    TIER_SCORES.fuzzyMax -
    FUZZY_GAP_PENALTY * Math.min(gaps, 10) +
    FUZZY_RUN_BONUS * Math.min(longestRun - 1, 5) +
    FUZZY_BOUNDARY_BONUS * Math.min(boundaryHits, 5)
  const clamped = Math.min(TIER_SCORES.fuzzyCap, Math.max(TIER_SCORES.fuzzyMin, raw))
  return Math.max(0, clamped - lengthPenalty(fieldLength))
}

function toRanges(positions: Int32Array, length: number): Array<[number, number]> {
  const out: Array<[number, number]> = []
  let start = positions[0]!
  let prev = start
  for (let i = 1; i < length; i++) {
    const p = positions[i]!
    if (p === prev + 1) {
      prev = p
      continue
    }
    out.push([start, prev + 1])
    start = p
    prev = p
  }
  out.push([start, prev + 1])
  return out
}

let rowPrev = new Int32Array(64)
let rowCur = new Int32Array(64)

function ensureRows(size: number): void {
  if (rowPrev.length < size) {
    const next = Math.max(size, rowPrev.length * 2)
    rowPrev = new Int32Array(next)
    rowCur = new Int32Array(next)
  }
}

/**
 * Bounded edit distance between `text[start, end)` and `token`, without slicing
 * either side. Common prefix and suffix are stripped first — Levenshtein
 * distance is invariant under that — and the DP bails out as soon as a row
 * exceeds `max`.
 */
function boundedLevenshteinAt(
  text: string,
  start: number,
  end: number,
  token: string,
  max: number,
): number {
  let s = start
  let t = 0
  while (s < end && t < token.length && text.charCodeAt(s) === token.charCodeAt(t)) {
    s++
    t++
  }
  let e = end
  let te = token.length
  while (e > s && te > t && text.charCodeAt(e - 1) === token.charCodeAt(te - 1)) {
    e--
    te--
  }

  const n = e - s
  const m = te - t
  if (n === 0) return m
  if (m === 0) return n
  if (Math.abs(n - m) > max) return max + 1

  ensureRows(m + 1)
  let prev = rowPrev
  let cur = rowCur
  for (let j = 0; j <= m; j++) prev[j] = j

  for (let i = 1; i <= n; i++) {
    cur[0] = i
    let rowMin = i
    const a = text.charCodeAt(s + i - 1)
    for (let j = 1; j <= m; j++) {
      const cost = a === token.charCodeAt(t + j - 1) ? 0 : 1
      const value = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost)
      cur[j] = value
      if (value < rowMin) rowMin = value
    }
    if (rowMin > max) return max + 1
    const swap = prev
    prev = cur
    cur = swap
  }
  return prev[m]!
}

function maskOfRange(text: string, start: number, end: number): number {
  let mask = 0
  for (let i = start; i < end; i++) {
    const c = text.charCodeAt(i)
    if (c === 32) continue
    mask |= 1 << (c % 32)
  }
  return mask
}

function countBits(value: number): number {
  let v = value
  let count = 0
  while (v !== 0) {
    v &= v - 1
    count++
  }
  return count
}

/** Word-level typo tolerance: `termnal` still finds `terminal`. */
export function matchTypo(field: NormalizedText, token: string): NormMatch | null {
  const max = token.length >= 8 ? 2 : token.length >= 4 ? 1 : 0
  if (max === 0) return null

  const words = field.words
  const text = field.text
  const tokenMask = charMask(token)
  let bestDistance = max + 1
  let bestStart = -1
  let bestEnd = -1
  for (let i = 0; i < words.length; i += 2) {
    const start = words[i]!
    const end = words[i + 1]!
    if (Math.abs(end - start - token.length) > max) continue
    // Necessary condition: every token character missing from the word costs at
    // least one edit, so more than `max` of them cannot be within distance
    // `max`. Mask collisions can only undercount, which keeps this safe.
    if (countBits(tokenMask & ~maskOfRange(text, start, end)) > max) continue
    const distance = boundedLevenshteinAt(text, start, end, token, max)
    if (distance < bestDistance) {
      bestDistance = distance
      bestStart = start
      bestEnd = end
    }
  }
  if (bestStart < 0) return null

  const score = Math.max(
    0,
    TIER_SCORES.typo - 0.05 * (bestDistance - 1) - lengthPenalty(field.text.length),
  )
  return { tier: "typo", score, ranges: [[bestStart, bestEnd]] }
}
