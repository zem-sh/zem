import type { Binding, KeySeq } from "./types"
import { chordEquals, seqEquals } from "./keystroke"

// ─── Sequence conflicts: what a rebind would collide with ─────────────────────
// The rebind UI needs to know, before it writes an override, whether the
// recorded sequence clashes with a binding that already lives in the same
// scope. Exact clashes are obvious; prefix clashes matter because the engine
// resolves them by waiting — one sequence being a strict prefix of another makes
// the shorter binding fire only after the sequence timeout.

/**
 * How a recorded sequence collides with an existing binding in the same scope.
 *
 * `exact` is a plain clash. The two prefix kinds are the ones the engine
 * resolves by waiting: when one sequence is a strict prefix of another, the
 * shorter binding is held until the sequence timeout before it fires, so both
 * stay reachable but the shorter one gets slower.
 */
export type ConflictKind = "exact" | "recorded-is-prefix" | "existing-is-prefix"

export interface SequenceConflict {
  binding: Binding
  kind: ConflictKind
}

/** True when `a` is a strict prefix of `b`. */
function isStrictPrefix(a: KeySeq, b: KeySeq): boolean {
  return a.length < b.length && a.every((chord, i) => chordEquals(chord, b[i]!))
}

/**
 * Bindings in the same scope whose sequence collides with `target.keys`,
 * ignoring the binding being rebound and anything that cannot resolve — a
 * disabled binding never reaches the trie, so it cannot clash.
 *
 * Pass `registry.all()` as `bindings`; `target` is the binding being rebound
 * with `keys` replaced by the recorded sequence.
 */
export function findSequenceConflicts(
  bindings: Binding[],
  target: Pick<Binding, "id" | "scope" | "keys">,
): SequenceConflict[] {
  const out: SequenceConflict[] = []
  for (const binding of bindings) {
    if (binding.id === target.id) continue
    if (binding.scope !== target.scope) continue
    if (binding.enabled === false) continue
    const keys = binding.keys
    if (seqEquals(keys, target.keys)) {
      out.push({ binding, kind: "exact" })
    } else if (isStrictPrefix(target.keys, keys)) {
      out.push({ binding, kind: "recorded-is-prefix" })
    } else if (isStrictPrefix(keys, target.keys)) {
      out.push({ binding, kind: "existing-is-prefix" })
    }
  }
  return out
}

/** One line per conflict, in the order they were found. */
export function describeConflicts(conflicts: SequenceConflict[], pretty: string): string[] {
  return conflicts.map(({ binding, kind }) => {
    switch (kind) {
      case "exact":
        return `${pretty} is already bound to "${binding.description}".`
      case "recorded-is-prefix":
        return `${pretty} is a prefix of "${binding.description}" — pressing it now waits for the sequence timeout before firing.`
      case "existing-is-prefix":
        return `"${binding.description}" is a prefix of ${pretty} — that binding now waits for the sequence timeout before firing.`
    }
  })
}
