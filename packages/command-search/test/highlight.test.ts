import { test } from "node:test"
import assert from "node:assert/strict"
import { mergeRanges, toSegments } from "../src/highlight"

test("mergeRanges sorts, clamps and merges", () => {
  const merged = mergeRanges(
    [
      { start: 5, end: 8 },
      { start: 0, end: 3 },
      { start: 3, end: 5 },
    ],
    7,
  )
  assert.deepEqual(merged, [{ start: 0, end: 7 }])
})

test("mergeRanges drops empty ranges", () => {
  assert.deepEqual(
    mergeRanges([
      { start: 2, end: 2 },
      { start: 4, end: 1 },
    ]),
    [],
  )
})

test("toSegments covers the whole text", () => {
  assert.deepEqual(toSegments("split pane down", [{ start: 6, end: 10 }]), [
    { text: "split ", match: false },
    { text: "pane", match: true },
    { text: " down", match: false },
  ])
})

test("toSegments merges overlapping ranges", () => {
  assert.deepEqual(
    toSegments("abcdef", [
      { start: 0, end: 3 },
      { start: 2, end: 4 },
    ]),
    [
      { text: "abcd", match: true },
      { text: "ef", match: false },
    ],
  )
})

test("toSegments without ranges returns the text un-matched", () => {
  assert.deepEqual(toSegments("abc", []), [{ text: "abc", match: false }])
  assert.deepEqual(toSegments("", []), [])
})

test("toSegments clamps ranges past the end of the text", () => {
  assert.deepEqual(toSegments("abc", [{ start: 1, end: 99 }]), [
    { text: "a", match: false },
    { text: "bc", match: true },
  ])
})
