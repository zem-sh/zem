import { test } from "node:test"
import assert from "node:assert/strict"
import { charMask, normalizeText, normalizeToken } from "../src/normalize"

test("folds case and collapses whitespace", () => {
  assert.equal(normalizeToken("  Close   Pane  "), "close pane")
})

test("separators become single spaces", () => {
  assert.equal(normalizeToken("ctrl+x"), "ctrl x")
  assert.equal(normalizeToken("pane:12"), "pane 12")
  assert.equal(normalizeToken("a/b/c"), "a b c")
  assert.equal(normalizeToken("move-pane_up"), "move pane up")
})

test("apostrophes are dropped rather than split", () => {
  assert.equal(normalizeToken("don't"), "dont")
  assert.equal(normalizeToken("don\u2019t"), "dont")
})

test("diacritics are stripped", () => {
  assert.equal(normalizeToken("Café"), "cafe")
  assert.equal(normalizeToken("naïve"), "naive")
})

test("camelCase marks a word boundary without inserting a space", () => {
  const norm = normalizeText("closePane")
  assert.equal(norm.text, "closepane")
  assert.equal(norm.boundaries[5], 1)
  assert.deepEqual([...norm.words], [0, 5, 5, 9])
})

test("acronyms split before the last capital", () => {
  const norm = normalizeText("HTTPServer")
  assert.equal(norm.text, "httpserver")
  assert.equal(norm.boundaries[4], 1)
  assert.deepEqual([...norm.words], [0, 4, 4, 10])
})

test("offsets map back to the original text", () => {
  const norm = normalizeText("Café")
  assert.equal(norm.text, "cafe")
  assert.deepEqual([...norm.start], [0, 1, 2, 3])
  assert.deepEqual([...norm.end], [1, 2, 3, 4])
})

test("astral characters map both surrogate units to one source character", () => {
  const norm = normalizeText("a😀b")
  assert.equal(norm.text.length, 4)
  assert.deepEqual([...norm.start], [0, 1, 1, 3])
  assert.deepEqual([...norm.end], [1, 3, 3, 4])
})

test("empty input normalizes to empty", () => {
  const norm = normalizeText("")
  assert.equal(norm.text, "")
  assert.equal(norm.start.length, 0)
  assert.equal(norm.words.length, 0)
})

test("punctuation-only input normalizes to empty", () => {
  assert.equal(normalizeToken("---"), "")
  assert.equal(normalizeToken(">"), "")
})

test("word spans cover every word", () => {
  const norm = normalizeText("split pane down")
  assert.deepEqual([...norm.words], [0, 5, 6, 10, 11, 15])
})

test("charMask is a superset test", () => {
  const token = charMask("abc")
  assert.equal((charMask("xxabcxx") & token) === token, true)
  assert.equal((charMask("xyz") & token) === token, false)
})
