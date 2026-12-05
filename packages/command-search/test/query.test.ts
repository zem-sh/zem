import { test } from "node:test"
import assert from "node:assert/strict"
import { parseQuery } from "../src/query"

const texts = (raw: string): string[] => parseQuery(raw).tokens.map((token) => token.text)

test("an empty query has no scope and no tokens", () => {
  const query = parseQuery("")
  assert.equal(query.scope, null)
  assert.equal(query.scopePrefix, null)
  assert.deepEqual(query.tokens, [])
  assert.equal(query.empty, true)
})

test("scope prefixes map to scopes", () => {
  assert.equal(parseQuery(">").scope, "actions")
  assert.equal(parseQuery("@ x").scope, "panes")
  assert.equal(parseQuery("# x").scope, "sessions")
  assert.equal(parseQuery("= x").scope, "settings")
  assert.equal(parseQuery("> x").scopePrefix, ">")
})

test("leading whitespace before a prefix still scopes", () => {
  const query = parseQuery("   >  theme light ")
  assert.equal(query.scope, "actions")
  assert.deepEqual(texts("   >  theme light "), ["theme", "light"])
})

test("an unknown prefix is literal text", () => {
  const query = parseQuery("!foo")
  assert.equal(query.scope, null)
  assert.deepEqual(query.tokens.map((token) => token.text), ["foo"])
})

test("a dash negates the next token", () => {
  const query = parseQuery("-theme light")
  assert.equal(query.tokens.length, 2)
  assert.equal(query.tokens[0]!.negated, true)
  assert.equal(query.tokens[1]!.negated, false)
  assert.equal(query.empty, false)
})

test("a lone dash is literal and drops out", () => {
  const query = parseQuery("-")
  assert.deepEqual(query.tokens, [])
  assert.equal(query.empty, true)
})

test("a query of only negations counts as empty", () => {
  const query = parseQuery("-theme")
  assert.equal(query.tokens.length, 1)
  assert.equal(query.empty, true)
})

test("quoted text is one phrase token", () => {
  const query = parseQuery('"split pane" down')
  assert.equal(query.tokens.length, 2)
  assert.equal(query.tokens[0]!.phrase, true)
  assert.equal(query.tokens[0]!.text, "split pane")
  assert.equal(query.tokens[1]!.text, "down")
})

test("an unterminated quote runs to the end of the query", () => {
  const query = parseQuery('"split pane')
  assert.equal(query.tokens.length, 1)
  assert.equal(query.tokens[0]!.phrase, true)
  assert.equal(query.tokens[0]!.text, "split pane")
})

test("a phrase can be negated", () => {
  const token = parseQuery('-"split pane"').tokens[0]!
  assert.equal(token.negated, true)
  assert.equal(token.phrase, true)
})

test("the prefix table is configurable", () => {
  assert.equal(parseQuery(":foo", { ":": "custom" }).scope, "custom")
  assert.equal(parseQuery(">foo", { ":": "custom" }).scope, null)
})

test("tokens keep the raw text they were typed as", () => {
  assert.equal(parseQuery("Close-Pane").tokens[0]!.raw, "Close-Pane")
  assert.equal(parseQuery("Close-Pane").tokens[0]!.text, "close pane")
})
