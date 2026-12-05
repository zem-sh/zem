import { test } from "node:test"
import assert from "node:assert/strict"
import {
  PINNED_BONUS,
  PHRASE_BONUS,
  RECENCY_DECAY_MS,
  SAME_FIELD_BONUS,
  compareScored,
  rankScore,
  recencyScore,
} from "../src/rank"
import type { ScoredDoc } from "../src/types"

const doc = { id: "a", title: "Alpha" }

test("token scores are averaged so query length does not inflate a score", () => {
  assert.equal(rankScore({ doc, tokenScores: [1, 0.5], now: 0 }), 0.75)
})

test("an empty token list scores zero", () => {
  assert.equal(rankScore({ doc, tokenScores: [], now: 0 }), 0)
})

test("phrase and same-field bonuses are additive", () => {
  const base = rankScore({ doc, tokenScores: [0.6], now: 0 })
  const phrase = rankScore({ doc, tokenScores: [0.6], phraseBonus: PHRASE_BONUS, now: 0 })
  const same = rankScore({ doc, tokenScores: [0.6, 0.6], sameFieldBonus: SAME_FIELD_BONUS, now: 0 })
  assert.ok(Math.abs(phrase - base - PHRASE_BONUS) < 1e-9)
  assert.ok(Math.abs(same - base - SAME_FIELD_BONUS) < 1e-9)
})

test("recency decays with age and saturates with count", () => {
  const now = 1_000_000_000
  const fresh = recencyScore({ count: 20, lastUsedAt: now }, now)
  const week = recencyScore({ count: 20, lastUsedAt: now - RECENCY_DECAY_MS }, now)
  const ancient = recencyScore({ count: 20, lastUsedAt: now - 10 * RECENCY_DECAY_MS }, now)
  assert.ok(fresh > week && week > ancient)
  assert.ok(Math.abs(week / fresh - Math.exp(-1)) < 1e-6)
  assert.ok(recencyScore({ count: 1, lastUsedAt: now }, now) < fresh)
  assert.ok(Math.abs(recencyScore({ count: 500, lastUsedAt: now }, now) - fresh) < 1e-9)
})

test("a future timestamp does not inflate the score", () => {
  const now = 1000
  assert.equal(
    recencyScore({ count: 5, lastUsedAt: now + 10_000 }, now),
    recencyScore({ count: 5, lastUsedAt: now }, now),
  )
})

test("pinned, priority and context boost all add", () => {
  const score = rankScore({
    doc: { id: "a", title: "Alpha", pinned: true, priority: 0.05 },
    tokenScores: [0.5],
    now: 0,
    boost: 0.15,
  })
  assert.ok(Math.abs(score - (0.5 + PINNED_BONUS + 0.05 + 0.15)) < 1e-9)
})

test("ties break deterministically: score, then order, then title, then id", () => {
  const make = (id: string, title: string, order: number, score: number): ScoredDoc => ({
    id,
    doc: { id, title, order },
    score,
    matches: [],
    ranges: {},
  })
  const list = [
    make("b", "Beta", 0, 1),
    make("a", "Alpha", 0, 1),
    make("c", "Gamma", -1, 1),
    make("d", "Delta", 0, 2),
  ]
  list.sort(compareScored)
  assert.deepEqual(list.map((item) => item.id), ["d", "c", "a", "b"])
})
