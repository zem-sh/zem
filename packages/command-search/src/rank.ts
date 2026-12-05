// ─── Ranking ──────────────────────────────────────────────────────────────────
// Per-token match scores are averaged (so a three-token query and a one-token
// query stay comparable), then static and contextual signals are added on top.
// Ties are broken deterministically so a re-render never reshuffles the list.

import type { FieldKey, RecencyEntry, ScoredDoc, SearchDoc } from "./types"

export const DEFAULT_FIELD_WEIGHTS: Readonly<Record<FieldKey, number>> = {
  title: 1,
  keywords: 0.85,
  description: 0.55,
  meta: 0.4,
  id: 0.35,
  group: 0.3,
}

export const PHRASE_BONUS = 0.25
export const SAME_FIELD_BONUS = 0.1
export const PINNED_BONUS = 0.5
export const RECENCY_WEIGHT = 0.35
/** Frecency half-life-ish decay constant: seven days in milliseconds. */
export const RECENCY_DECAY_MS = 7 * 24 * 60 * 60 * 1000
/** `count` saturates here, so a runaway counter cannot dominate relevance. */
export const RECENCY_COUNT_CAP = 20

export interface RankInput {
  doc: SearchDoc
  /** Best weighted score per positive token, in query order. */
  tokenScores: readonly number[]
  phraseBonus?: number
  sameFieldBonus?: number
  now: number
  recency?: RecencyEntry
  /** Context boost supplied by the host (focused pane, current session, …). */
  boost?: number
}

export function recencyScore(entry: RecencyEntry, now: number): number {
  const age = Math.max(0, now - entry.lastUsedAt)
  const decay = Math.exp(-age / RECENCY_DECAY_MS)
  const count = Math.max(0, entry.count)
  const frequency = Math.min(1, Math.log1p(count) / Math.log1p(RECENCY_COUNT_CAP))
  return RECENCY_WEIGHT * decay * frequency
}

export function rankScore(input: RankInput): number {
  const { tokenScores, doc } = input
  const mean =
    tokenScores.length === 0
      ? 0
      : tokenScores.reduce((sum, value) => sum + value, 0) / tokenScores.length

  let score = mean
  score += input.phraseBonus ?? 0
  score += input.sameFieldBonus ?? 0
  if (input.recency !== undefined) score += recencyScore(input.recency, input.now)
  score += input.boost ?? 0
  score += doc.priority ?? 0
  if (doc.pinned === true) score += PINNED_BONUS
  return Math.max(0, score)
}

/** Score desc → declaration order → title → id. */
export function compareScored(a: ScoredDoc, b: ScoredDoc): number {
  if (a.score !== b.score) return b.score - a.score
  const orderA = a.doc.order ?? 0
  const orderB = b.doc.order ?? 0
  if (orderA !== orderB) return orderA - orderB
  if (a.doc.title !== b.doc.title) return a.doc.title < b.doc.title ? -1 : 1
  if (a.id !== b.id) return a.id < b.id ? -1 : 1
  return 0
}
