import { test } from "node:test"
import assert from "node:assert/strict"
import { createIndex, searchDocs } from "../src/search-index"
import type { SearchDoc } from "../src/types"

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
    id: "s:theme-light",
    title: "Theme: Light",
    description: "Switch to light appearance",
    scopes: ["settings"],
    order: 2,
  },
  {
    id: "p:notes",
    title: "notes.md",
    meta: { session: "work", path: "/tmp/notes.md" },
    order: 3,
  },
  {
    id: "a:zen",
    title: "Toggle zen mode",
    keywords: ["focus", "distraction free"],
    order: 4,
  },
  {
    id: "a:close",
    title: "Close pane",
    description: "Close the focused terminal pane",
    order: 5,
  },
]

const ids = (result: { items: Array<{ id: string }> }): string[] =>
  result.items.map((item) => item.id)

test("an empty query returns every document in declaration order", () => {
  const result = createIndex(docs).search("")
  assert.deepEqual(ids(result), [
    "a:new-terminal",
    "a:split",
    "s:theme-light",
    "p:notes",
    "a:zen",
    "a:close",
  ])
  assert.equal(result.total, 6)
  assert.equal(result.truncated, false)
  assert.equal(result.query.empty, true)
  assert.equal(result.items[0]!.score, 0)
})

test("a title match outranks a description match", () => {
  const result = createIndex(docs).search("terminal")
  assert.equal(result.total, 2)
  assert.equal(result.items[0]!.id, "a:new-terminal")
  assert.equal(result.items[1]!.id, "a:close")
  assert.ok(result.items[0]!.score > result.items[1]!.score)
})

test("every token must match (AND)", () => {
  const index = createIndex(docs)
  assert.deepEqual(ids(index.search("split down")), ["a:split"])
  assert.deepEqual(ids(index.search("theme light")), ["s:theme-light"])
  assert.equal(index.search("split light").total, 0)
})

test("a negated token excludes documents", () => {
  const result = createIndex(docs).search("pane -terminal")
  assert.deepEqual(ids(result), ["a:split"])
})

test("negation is strict, so a scattered subsequence never hides a row", () => {
  const result = createIndex(docs).search("-pane")
  assert.deepEqual(ids(result), ["s:theme-light", "p:notes", "a:zen"])
})

test("a scope prefix filters documents that declare scopes", () => {
  const index = createIndex(docs)
  assert.deepEqual(ids(index.search("= theme")), ["s:theme-light"])
  assert.equal(index.search("> theme").total, 0)
  assert.equal(index.search("theme", { scope: null }).total, 1)
})

test("documents without scopes answer to every scope", () => {
  const index = createIndex(docs)
  assert.deepEqual(ids(index.search("> zen")), ["a:zen"])
  assert.deepEqual(ids(index.search("= zen")), ["a:zen"])
})

test("a scope prefix with no tokens still filters", () => {
  const result = createIndex(docs).search(">")
  assert.deepEqual(ids(result), ["a:new-terminal", "a:split", "p:notes", "a:zen", "a:close"])
})

test("limit truncates without losing the total", () => {
  const result = createIndex(docs).search("pane", { limit: 1 })
  assert.equal(result.items.length, 1)
  assert.equal(result.total, 3)
  assert.equal(result.truncated, true)
})

test("highlight ranges come back in original coordinates", () => {
  const result = createIndex([{ id: "x", title: "Café Notes" }]).search("cafe")
  assert.deepEqual(result.items[0]!.ranges.title, [{ start: 0, end: 4 }])
})

test("keyword ranges are reported per keyword", () => {
  const result = createIndex(docs).search("horizontal")
  assert.deepEqual(result.items[0]!.ranges.keywords?.[0], [{ start: 0, end: 10 }])
})

test("meta ranges are reported per key and exclude the separator", () => {
  const result = createIndex(docs).search("notes.md")
  const item = result.items.find((entry) => entry.id === "p:notes")!
  const path = "/tmp/notes.md"
  assert.deepEqual(item.ranges.meta?.path, [{ start: 5, end: 13 }])
  assert.equal(path.slice(5, 13), "notes.md")
})

test("fuzzy finds an abbreviation", () => {
  const result = createIndex(docs).search("trm")
  assert.equal(result.items[0]!.id, "a:new-terminal")
  assert.equal(result.total, 2)
})

test("typo tolerance finds a misspelled word", () => {
  const index = createIndex(docs)
  const hit = index.search("termnal", { fuzzy: false })
  assert.equal(hit.items[0]!.id, "a:new-terminal")
  assert.equal(index.search("termnal", { fuzzy: false, typo: false }).total, 0)
})

test("a phrase must match contiguously", () => {
  const index = createIndex(docs)
  assert.deepEqual(ids(index.search('"split pane"')), ["a:split"])
  assert.equal(index.search('"split the pane"').total, 0)
})

test("recency can reorder equal matches", () => {
  const index = createIndex([
    { id: "x", title: "Open settings", order: 0 },
    { id: "y", title: "Open settings", order: 1 },
  ])
  const result = index.search("settings", {
    now: 1000,
    recency: (id) => (id === "y" ? { count: 10, lastUsedAt: 1000 } : undefined),
  })
  assert.equal(result.items[0]!.id, "y")
})

test("a context boost can reorder equal matches", () => {
  const index = createIndex([
    { id: "x", title: "Open settings", order: 0 },
    { id: "y", title: "Open settings", order: 1 },
  ])
  const result = index.search("settings", { boost: (doc) => (doc.id === "x" ? 0.5 : 0) })
  assert.equal(result.items[0]!.id, "x")
})

// ── Composite bounds the palette relies on ────────────────────────────────────
// The palette adds a focused-pane boost (0.15) and frecency (≤0.35) on top of
// the tier scores. These tests pin the orderings that must survive that.

test("a context boost cannot lift a substring match above an exact title match", () => {
  const index = createIndex([
    { id: "exact", title: "theme", order: 0 },
    { id: "sub", title: "mytheme", order: 1 },
  ])
  const result = index.search("theme", { boost: (doc) => (doc.id === "sub" ? 0.15 : 0) })
  assert.equal(result.items[0]!.id, "exact")
})

test("a context boost cannot lift a substring match above a word-boundary match", () => {
  const index = createIndex([
    { id: "word", title: "dark theme", order: 0 },
    { id: "sub", title: "mytheme", order: 1 },
  ])
  const result = index.search("theme", { boost: (doc) => (doc.id === "sub" ? 0.15 : 0) })
  assert.equal(result.items[0]!.id, "word")
})

test("saturated recency cannot lift a substring match above an exact title match", () => {
  const index = createIndex([
    { id: "exact", title: "theme", order: 0 },
    { id: "sub", title: "mytheme", order: 1 },
  ])
  const now = 1_000_000
  const result = index.search("theme", {
    now,
    recency: (id) => (id === "sub" ? { count: 20, lastUsedAt: now } : undefined),
  })
  assert.equal(result.items[0]!.id, "exact")
})

test("recency breaks a tie in favour of the item used more recently", () => {
  const index = createIndex([
    { id: "old", title: "Open settings", order: 0 },
    { id: "new", title: "Open settings", order: 1 },
  ])
  const now = 1_000_000
  const result = index.search("settings", {
    now,
    recency: (id) =>
      id === "new"
        ? { count: 1, lastUsedAt: now }
        : { count: 1, lastUsedAt: now - 30 * 24 * 60 * 60 * 1000 },
  })
  assert.equal(result.items[0]!.id, "new")
})

test("a pin does lift a weaker match above a stronger unpinned one", () => {
  const index = createIndex([
    { id: "exact", title: "theme", order: 0 },
    { id: "sub", title: "mytheme", pinned: true, order: 1 },
  ])
  assert.equal(index.search("theme").items[0]!.id, "sub")
})

test("mutations bump the version and are reflected immediately", () => {
  const index = createIndex([{ id: "a", title: "Alpha" }])
  const v0 = index.version
  index.upsert({ id: "b", title: "Beta" })
  assert.equal(index.size, 2)
  assert.ok(index.version > v0)
  assert.equal(index.search("beta").total, 1)

  index.upsert({ id: "a", title: "Alpha renamed" })
  assert.equal(index.search("renamed").total, 1)
  assert.equal(index.get("a")?.title, "Alpha renamed")

  assert.equal(index.remove("b"), true)
  assert.equal(index.remove("b"), false)
  assert.equal(index.size, 1)
  assert.equal(index.search("beta").total, 0)

  index.clear()
  assert.equal(index.size, 0)
  assert.equal(index.search("alpha").total, 0)
})

test("setDocs lets the first declaration of an id win", () => {
  const index = createIndex([
    { id: "dup", title: "First" },
    { id: "dup", title: "Second" },
  ])
  assert.equal(index.size, 1)
  assert.equal(index.get("dup")?.title, "First")
})

test("results are memoized until the index changes", () => {
  const index = createIndex(docs)
  const first = index.search("pane")
  const second = index.search("pane")
  assert.equal(first, second)
  index.upsert({ id: "z", title: "pane z" })
  assert.notEqual(first, index.search("pane"))
})

test("dynamic options bypass the memo unless a cache key is given", () => {
  const index = createIndex(docs)
  assert.notEqual(index.search("pane", { boost: () => 0 }), index.search("pane", { boost: () => 0 }))
  const keyed = { boost: () => 0, cacheKey: "k" }
  assert.equal(index.search("pane", keyed), index.search("pane", keyed))
})

test("a different cache key never reuses a memoized result", () => {
  // The palette keys its memo on the focused pane, so moving focus must not
  // hand back the ranking computed for the previous context.
  const index = createIndex([
    { id: "x", title: "Open settings", order: 0 },
    { id: "y", title: "Open settings", order: 1 },
  ])
  const focusedOnX = index.search("settings", {
    boost: (doc) => (doc.id === "x" ? 0.15 : 0),
    cacheKey: "pane:1",
  })
  const focusedOnY = index.search("settings", {
    boost: (doc) => (doc.id === "y" ? 0.15 : 0),
    cacheKey: "pane:2",
  })
  assert.equal(focusedOnX.items[0]!.id, "x")
  assert.equal(focusedOnY.items[0]!.id, "y")
})

test("a custom scope prefix table is honoured", () => {
  const index = createIndex([{ id: "a", title: "Alpha", scopes: ["custom"] }], {
    scopePrefixes: { ":": "custom" },
  })
  assert.equal(index.search(":alpha").query.scope, "custom")
  assert.equal(index.search(":alpha").total, 1)
  assert.equal(index.search(">alpha").query.scope, null)
})

test("searchDocs is a one-shot wrapper", () => {
  assert.equal(searchDocs(docs, "pane").total, 3)
})

test("2000 documents stay well inside the interactive budget", () => {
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
  big.push({ id: "doc:target", title: "Toggle zen mode", order: 2000 })

  const result = createIndex(big).search("zen mode toggle", { limit: 50 })
  assert.equal(result.items[0]!.id, "doc:target")
  assert.equal(result.total, 1)
  assert.ok(result.timings.total < 500, `search took ${result.timings.total}ms`)
})
