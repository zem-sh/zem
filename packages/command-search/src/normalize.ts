// ─── Text normalization ───────────────────────────────────────────────────────
// One pass produces everything the matcher needs from a field: a folded string
// to compare against, an offset map back into the original text (so highlight
// ranges survive case folding, diacritic stripping and separator rewriting),
// word-boundary flags, and word spans for typo tolerance.

export interface NormalizedText {
  /** Case-folded, diacritics stripped, separators collapsed to single spaces. */
  text: string
  /** `start[i]` / `end[i]`: original offsets of the source character(s) behind `text[i]`. */
  start: Int32Array
  end: Int32Array
  /** `boundaries[i] === 1` when a word starts at `text[i]`. */
  boundaries: Uint8Array
  /** Word spans as flat `[start, end)` pairs in normalized coordinates. */
  words: Int32Array
}

const COMBINING = /[\u0300-\u036f]/g
// Punctuation becomes a space so `ctrl+x`, `ctrl x` and `ctrlx` all compare the
// same way, and so a query token can never straddle a separator.
const SEPARATORS = /[\s\-_./\\:;,|+()[\]{}<>"`~!?*=^%$&#@]/g
// Apostrophes are dropped rather than split: `don't` → `dont`.
const REMOVED = /['\u2018\u2019]/g

const foldCache = new Map<string, string>()

function foldChar(ch: string): string {
  const cached = foldCache.get(ch)
  if (cached !== undefined) return cached
  let out = ch.toLowerCase()
  if (out.length !== 1 || out.charCodeAt(0) > 0x7f) {
    out = out.normalize("NFKD").replace(COMBINING, "")
  }
  out = out.replace(REMOVED, "").replace(SEPARATORS, " ")
  foldCache.set(ch, out)
  return out
}

const CLASS_OTHER = 0
const CLASS_LOWER = 1
const CLASS_UPPER = 2

function classOf(ch: string): number {
  const c = ch.charCodeAt(0)
  if (c >= 97 && c <= 122) return CLASS_LOWER
  if (c >= 65 && c <= 90) return CLASS_UPPER
  // Digits group with lowercase so `pane2` does not read as a camel boundary.
  if (c >= 48 && c <= 57) return CLASS_LOWER
  return CLASS_OTHER
}

/** `closePane` → boundary before `P`; `HTTPServer` → boundary before `S`. */
function isCamelBoundary(prev: number, cur: number, next: number): boolean {
  if (prev === CLASS_LOWER && cur === CLASS_UPPER) return true
  return prev === CLASS_UPPER && cur === CLASS_UPPER && next === CLASS_LOWER
}

export function normalizeText(input: string): NormalizedText {
  const chars: string[] = []
  const starts: number[] = []
  const ends: number[] = []
  const boundaryFlags: number[] = []
  const words: number[] = []

  let pendingBoundary = true
  let wordStart = -1
  let lastWasSpace = true
  let prevClass = CLASS_OTHER

  for (let i = 0; i < input.length; ) {
    const cp = input.codePointAt(i)!
    const size = cp > 0xffff ? 2 : 1
    const raw = String.fromCodePoint(cp)
    const cls = classOf(raw)
    const next = i + size < input.length ? classOf(String.fromCodePoint(input.codePointAt(i + size)!)) : CLASS_OTHER

    if (!lastWasSpace && isCamelBoundary(prevClass, cls, next)) {
      pendingBoundary = true
      if (wordStart >= 0) {
        words.push(wordStart, chars.length)
        wordStart = -1
      }
    }

    const folded = foldChar(raw)
    for (let k = 0; k < folded.length; k++) {
      const c = folded[k]!
      if (c === " ") {
        if (lastWasSpace) continue
        lastWasSpace = true
        if (wordStart >= 0) {
          words.push(wordStart, chars.length)
          wordStart = -1
        }
        chars.push(" ")
        starts.push(i)
        ends.push(i + size)
        boundaryFlags.push(0)
        pendingBoundary = true
        continue
      }
      lastWasSpace = false
      const isWordStart = pendingBoundary
      pendingBoundary = false
      if (isWordStart && wordStart < 0) wordStart = chars.length
      chars.push(c)
      starts.push(i)
      ends.push(i + size)
      boundaryFlags.push(isWordStart ? 1 : 0)
    }

    prevClass = cls
    i += size
  }

  if (wordStart >= 0) words.push(wordStart, chars.length)

  while (chars.length > 0 && chars[chars.length - 1] === " ") {
    chars.pop()
    starts.pop()
    ends.pop()
    boundaryFlags.pop()
  }

  return {
    text: chars.join(""),
    start: Int32Array.from(starts),
    end: Int32Array.from(ends),
    boundaries: Uint8Array.from(boundaryFlags),
    words: Int32Array.from(words),
  }
}

/** Folded text only — for query tokens, which need no offset map. */
export function normalizeToken(raw: string): string {
  return normalizeText(raw).text
}

/**
 * 32-bit character mask used as a candidate prefilter. A document can only
 * contain a token if its mask is a superset of the token's mask, so the test
 * is exact for recall (no false negatives) and cheap enough to run per
 * document per token.
 */
export function charMask(normalized: string): number {
  let mask = 0
  for (let i = 0; i < normalized.length; i++) {
    const c = normalized.charCodeAt(i)
    if (c === 32) continue
    mask |= 1 << (c % 32)
  }
  return mask
}

/**
 * 64-bit trigram Bloom filter, written into `out[0]` (low) and `out[1]` (high).
 *
 * A contiguous occurrence of a token implies every trigram of that token is
 * present, so `field ⊇ token` is a necessary condition with **no false
 * negatives** — a false positive only costs one wasted `indexOf`. That makes it
 * safe to use as a narrowing filter without changing which documents match.
 */
export function trigramBloomInto(normalized: string, out: number[]): void {
  let lo = 0
  let hi = 0
  const last = normalized.length - 3
  for (let i = 0; i <= last; i++) {
    const hash =
      (normalized.charCodeAt(i) * 31 + normalized.charCodeAt(i + 1)!) * 31 +
      normalized.charCodeAt(i + 2)!
    const bit = hash & 63
    if (bit < 32) lo |= 1 << bit
    else hi |= 1 << (bit - 32)
  }
  out[0] = lo
  out[1] = hi
}
