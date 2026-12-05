// ─── Query grammar ────────────────────────────────────────────────────────────
//
//   >  actions only          @  panes          #  sessions        =  settings
//   -term   exclude          "a b"  exact phrase (contiguous, no fuzzy)
//
// An unknown leading character is literal text, never a silent scope. The
// prefix table is data, so a host can add a scope without touching the parser.

import type { ParsedQuery, ParsedToken, QueryScope } from "./types"
import { normalizeToken } from "./normalize"

export const DEFAULT_SCOPE_PREFIXES: Readonly<Record<string, QueryScope>> = {
  ">": "actions",
  "@": "panes",
  "#": "sessions",
  "=": "settings",
}

export function parseQuery(
  raw: string,
  prefixes: Readonly<Record<string, QueryScope>> = DEFAULT_SCOPE_PREFIXES,
): ParsedQuery {
  let scope: QueryScope | null = null
  let scopePrefix: string | null = null
  let rest = raw

  const trimmed = raw.trimStart()
  const head = trimmed[0]
  // `Object.hasOwn` would need an ES2022 lib; consumers compile this source
  // with their own settings, so read the prefix table directly.
  const headScope = head === undefined ? undefined : prefixes[head]
  if (head !== undefined && headScope !== undefined) {
    scope = headScope
    scopePrefix = head
    rest = trimmed.slice(1)
  }

  const tokens: ParsedToken[] = []
  let i = 0
  while (i < rest.length) {
    const ch = rest[i]!
    if (/\s/.test(ch)) {
      i++
      continue
    }

    let negated = false
    if (ch === "-" && i + 1 < rest.length && !/\s/.test(rest[i + 1]!)) {
      negated = true
      i++
    }

    if (rest[i] === '"') {
      const close = rest.indexOf('"', i + 1)
      const body = close < 0 ? rest.slice(i + 1) : rest.slice(i + 1, close)
      i = close < 0 ? rest.length : close + 1
      push(tokens, body, negated, true)
      continue
    }

    let end = i
    while (end < rest.length && !/\s/.test(rest[end]!) && rest[end] !== '"') end++
    push(tokens, rest.slice(i, end), negated, false)
    i = end
  }

  return {
    raw,
    scope,
    scopePrefix,
    tokens,
    empty: !tokens.some((token) => !token.negated),
  }
}

function push(tokens: ParsedToken[], raw: string, negated: boolean, phrase: boolean): void {
  const text = normalizeToken(raw)
  if (!text) return
  tokens.push({ text, raw, negated, phrase })
}
