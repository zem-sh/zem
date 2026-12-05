import { test } from "node:test"
import assert from "node:assert/strict"
import { matchToken, type MatchOptions } from "../src/match"
import { normalizeText } from "../src/normalize"

const all: MatchOptions = { fuzzy: true, typo: true }
const exact: MatchOptions = { fuzzy: false, typo: false }

test("a whole-field match is exact and scores 1", () => {
  const hit = matchToken(normalizeText("theme"), "theme", all)
  assert.equal(hit?.tier, "exact")
  assert.equal(hit?.score, 1)
})

test("tiers stay ordered: prefix > word > substring", () => {
  const prefix = matchToken(normalizeText("theme light"), "theme", all)!
  const word = matchToken(normalizeText("switch theme now"), "theme", all)!
  const substring = matchToken(normalizeText("uninstall"), "install", all)!
  assert.equal(prefix.tier, "prefix")
  assert.equal(word.tier, "word")
  assert.equal(substring.tier, "substring")
  assert.ok(prefix.score > word.score, `${prefix.score} !> ${word.score}`)
  assert.ok(word.score > substring.score, `${word.score} !> ${substring.score}`)
})

test("an earlier match wins inside a tier", () => {
  const early = matchToken(normalizeText("aa theme bb"), "theme", all)!
  const late = matchToken(normalizeText("aaaaaaaaaa theme bb"), "theme", all)!
  assert.equal(early.tier, "word")
  assert.equal(late.tier, "word")
  assert.ok(early.score > late.score)
})

test("a camelCase boundary counts as a word start", () => {
  const hit = matchToken(normalizeText("closePane"), "pane", all)!
  assert.equal(hit.tier, "word")
})

test("a camelCase boundary counts as a word end", () => {
  const hit = matchToken(normalizeText("fooBarBaz"), "bar", all)!
  assert.equal(hit.tier, "word")
})

test("long fields are penalized", () => {
  const short = matchToken(normalizeText("theme"), "theme", all)!
  const long = matchToken(normalizeText(`theme ${"x".repeat(60)}`), "theme", all)!
  assert.equal(long.tier, "prefix")
  assert.ok(long.score < short.score)
})

test("fuzzy matches an ordered subsequence and reports every span", () => {
  const hit = matchToken(normalizeText("zen mode"), "znm", all)!
  assert.equal(hit.tier, "fuzzy")
  assert.deepEqual(hit.ranges, [[0, 1], [2, 3], [4, 5]])
})

test("fuzzy prefers boundary-aligned, consecutive runs", () => {
  const good = matchToken(normalizeText("close pane"), "cpane", all)!
  const worse = matchToken(normalizeText("copy lane"), "cpane", all)!
  assert.equal(good.tier, "fuzzy")
  assert.equal(worse.tier, "fuzzy")
  assert.ok(good.score > worse.score, `${good.score} !> ${worse.score}`)
})

test("fuzzy stays below the substring tier", () => {
  const fuzzy = matchToken(normalizeText("close pane"), "cpane", all)!
  const substring = matchToken(normalizeText("uninstall"), "install", all)!
  assert.ok(fuzzy.score < substring.score)
})

test("fuzzy can be switched off", () => {
  assert.equal(matchToken(normalizeText("zen mode"), "znm", exact), null)
})

test("typo tolerance matches a word within one edit", () => {
  const hit = matchToken(normalizeText("terminal"), "termnal", { fuzzy: false, typo: true })!
  assert.equal(hit.tier, "typo")
  assert.deepEqual(hit.ranges, [[0, 8]])
})

test("typo tolerance can be switched off", () => {
  assert.equal(matchToken(normalizeText("terminal"), "termnal", exact), null)
})

test("short tokens get no typo tolerance", () => {
  assert.equal(matchToken(normalizeText("terminal"), "abd", { fuzzy: false, typo: true }), null)
})

test("phrases only match contiguously", () => {
  const hit = matchToken(normalizeText("split pane down"), "split pane", {
    ...all,
    exactOnly: true,
  })!
  assert.equal(hit.tier, "prefix")
  const miss = matchToken(normalizeText("split the pane down"), "split pane", {
    ...all,
    exactOnly: true,
  })
  assert.equal(miss, null)
})

test("an empty token or field never matches", () => {
  assert.equal(matchToken(normalizeText("theme"), "", all), null)
  assert.equal(matchToken(normalizeText(""), "theme", all), null)
})
