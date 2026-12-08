import { test } from "node:test"
import assert from "node:assert/strict"
import { createIndex } from "../src/search-index"
import type { FieldKey, SearchDoc } from "../src/types"

const docs: SearchDoc[] = [
  {
    id: "a:new-terminal",
    title: "New Terminal pane",
    keywords: ["shell", "console"],
    description: "Add a terminal pane",
    group: "Actions",
    order: 0,
  },
  {
    id: "a:split",
    title: "Split pane down",
    keywords: ["horizontal split"],
    description: "Split focused pane",
    order: 1,
  },
  {
    id: "p:notes",
    title: "notes.md",
    meta: { session: "work", path: "/tmp/notes.md" },
    order: 2,
  },
]

// ── highlightFields ───────────────────────────────────────────────────────────

test("highlightFields limits ranges without touching scores or matches", () => {
  const index = createIndex(docs)
  const full = index.search("pane")
  const rendered = index.search("pane", { highlightFields: ["title", "description"] })

  assert.deepEqual(
    rendered.items.map((item) => item.id),
    full.items.map((item) => item.id),
  )
  for (let i = 0; i < full.items.length; i++) {
    assert.equal(rendered.items[i]!.score, full.items[i]!.score)
    assert.deepEqual(rendered.items[i]!.matches, full.items[i]!.matches)
  }

  const item = rendered.items.find((entry) => entry.id === "a:new-terminal")!
  assert.ok(item.ranges.title !== undefined)
  assert.ok(item.ranges.description !== undefined)
  assert.equal(item.ranges.keywords, undefined)
  assert.equal(item.ranges.meta, undefined)
  assert.equal(item.ranges.group, undefined)
  assert.equal(item.ranges.id, undefined)
})

test("highlightFields is part of the memo key", () => {
  const index = createIndex(docs)
  const rendered = index.search("pane", { highlightFields: ["title"] })
  const full = index.search("pane")
  assert.notEqual(rendered, full)
  assert.equal(index.search("pane", { highlightFields: ["title"] }), rendered)
})

test("an omitted highlightFields still reports every field", () => {
  const item = createIndex(docs).search("notes.md").items.find((e) => e.id === "p:notes")!
  assert.ok(item.ranges.meta?.path !== undefined)
  assert.ok(item.ranges.title !== undefined)
})

// ── narrowing must not lose recall ───────────────────────────────────────────

test("a typo whose substituted character is missing from the word still matches", () => {
  // `m` appears nowhere in the title, so only a per-word check that allows
  // substitutions can find this; the document-level mask is not enough either.
  const index = createIndex([
    { id: "x", title: "xtern", description: "m", order: 0 },
    { id: "y", title: "unrelated", order: 1 },
  ])
  const result = index.search("xterm")
  assert.deepEqual(
    result.items.map((item) => item.id),
    ["x"],
  )
  assert.equal(result.items[0]!.matches[0]!.tier, "typo")
})

test("a fuzzy-only match survives narrowing at scale", () => {
  const big: SearchDoc[] = []
  for (let i = 0; i < 2000; i++) {
    big.push({
      id: `doc:${i}`,
      title: `Command number ${i} for workspace`,
      keywords: [`alias${i}`, "command"],
      description: `Runs command ${i} in the focused pane`,
      order: i,
    })
  }
  big.push({ id: "doc:fuzzy", title: "Close pane", keywords: ["close"], order: 2000 })
  big.push({ id: "doc:typo", title: "New Terminal", order: 2001 })

  const index = createIndex(big)

  // `cpane` only matches `close pane` as an ordered subsequence.
  const fuzzy = index.search("cpane", { limit: 5 })
  assert.equal(fuzzy.items[0]!.id, "doc:fuzzy")
  assert.equal(fuzzy.items[0]!.matches[0]!.tier, "fuzzy")

  // `termnal` only matches by edit distance (fuzzy off isolates the tier).
  const typo = index.search("termnal", { limit: 5, fuzzy: false })
  assert.equal(typo.items[0]!.id, "doc:typo")
  assert.equal(typo.items[0]!.matches[0]!.tier, "typo")

  // A rare contiguous token is still found among 2000 near-identical rows.
  const rare = index.search("alias1234", { limit: 5 })
  assert.equal(rare.items[0]!.id, "doc:1234")
})

test("a long token's trigrams must all be present for a contiguous match", () => {
  // Guards the Bloom filter: a field missing one trigram of the token cannot
  // contain it contiguously, and must not be reported as a substring hit.
  const index = createIndex([
    { id: "a", title: "abcdefgh", order: 0 },
    { id: "b", title: "abcxefgh", order: 1 },
  ])
  const result = index.search("abcdefgh", { fuzzy: false, typo: false })
  assert.deepEqual(
    result.items.map((item) => item.id),
    ["a"],
  )
  assert.equal(result.items[0]!.matches[0]!.tier, "exact")
})

test("every returned row carries ranges, and rows past the limit are dropped", () => {
  const big: SearchDoc[] = []
  for (let i = 0; i < 500; i++) {
    big.push({ id: `doc:${i}`, title: `Pane ${i}`, description: `row ${i}`, order: i })
  }
  const result = createIndex(big).search("pane", { limit: 10, highlightFields: ["title"] })
  assert.equal(result.items.length, 10)
  assert.equal(result.total, 500)
  assert.equal(result.truncated, true)
  for (const item of result.items) {
    assert.ok(item.ranges.title !== undefined, `${item.id} has no title ranges`)
  }
})

test("an unknown field in highlightFields is simply ignored", () => {
  const result = createIndex(docs).search("pane", {
    highlightFields: ["meta"] as readonly FieldKey[],
  })
  assert.equal(result.items.length, 2)
  for (const item of result.items) assert.deepEqual(item.ranges, {})
})
