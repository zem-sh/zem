import type { Binding, KeyChord, ResolveResult } from "./types"
import { chordKey } from "./keystroke"

// ── Per-scope trie ────────────────────────────────────────────────────────────
// A trie node maps each chord's key => child. Terminal nodes carry the Bindings
// that end there. Bindings are stored (not deduped) so register/unregister by id
// works even when two bindings temporarily share a prefix path.

interface TrieNode {
  children: Map<string, TrieNode>
  bindings: Binding[] // bindings ending exactly at this node
}

function newNode(): TrieNode {
  return { children: new Map(), bindings: [] }
}

/** True when some binding strictly deeper than `node` is eligible. */
function hasEligibleDescendant(
  node: TrieNode,
  eligible: (b: Binding) => boolean,
): boolean {
  for (const child of node.children.values()) {
    for (const b of child.bindings) if (eligible(b)) return true
    if (hasEligibleDescendant(child, eligible)) return true
  }
  return false
}

/**
 * A sequence trie scoped to one Scope. It resolves a typed chord buffer:
 *  - "match" when a binding's full sequence was typed and nothing eligible
 *    continues past it
 *  - "ambiguous" when a binding's full sequence was typed *and* a longer
 *    eligible binding continues from the same node — firing now would make the
 *    longer one unreachable, so the engine holds the match and lets the
 *    sequence timeout decide
 *  - "partial" when the buffer is a strict prefix of some binding(s)
 *  - "none" otherwise
 *
 * The buffer length is fixed, so every terminal binding at the resolved node
 * has the same length — there is no longest-wins rule. Ties between them are
 * broken by insertion order in that node: the first one registered wins, and
 * re-registering an id moves it to the back. Use distinct ids / scopes to
 * disambiguate.
 */
export class ScopeTrie {
  readonly scope: string
  private root: TrieNode = newNode()
  private byId: Map<string, Binding> = new Map()

  constructor(scope: string) {
    this.scope = scope
  }

  register(binding: Binding): boolean {
    if (this.byId.has(binding.id)) {
      // re-register: remove old path then re-add
      this.unregister(binding.id)
    }
    let node = this.root
    for (const c of binding.keys) {
      const k = chordKey(c)
      const child = node.children.get(k) ?? newNode()
      node.children.set(k, child)
      node = child
    }
    node.bindings.push(binding)
    this.byId.set(binding.id, binding)
    return true
  }

  unregister(id: string): boolean {
    const b = this.byId.get(id)
    if (!b) return false
    this.byId.delete(id)
    // walk path, removing node binding + pruning empty nodes
    const path: { node: TrieNode; key: string }[] = []
    let node = this.root
    for (const c of b.keys) {
      const k = chordKey(c)
      const child = node.children.get(k)
      if (!child) return false
      path.push({ node, key: k })
      node = child
    }
    node.bindings = node.bindings.filter((x) => x.id !== id)
    // prune empty nodes bottom-up
    for (let i = path.length - 1; i >= 0; i--) {
      const { node: parent, key } = path[i]!
      const child = parent.children.get(key)!
      if (child.bindings.length === 0 && child.children.size === 0) {
        parent.children.delete(key)
      } else {
        break
      }
    }
    return true
  }

  clear(): void {
    this.root = newNode()
    this.byId.clear()
  }

  has(id: string): boolean {
    return this.byId.has(id)
  }

  get(id: string): Binding | undefined {
    return this.byId.get(id)
  }

  /** Iterate all registered bindings (no ordering guarantees). */
  *entries(): Iterable<Binding> {
    yield* this.byId.values()
  }

  size(): number {
    return this.byId.size
  }

  /**
   * Resolve a typed buffer. Returns the most-specific match or partial/none.
   * `eligible` filters terminal bindings (used to honor `when` / `enabled`).
   */
  resolve(
    buffer: KeyChord[],
    eligible: (b: Binding) => boolean,
  ): ResolveResult {
    let node = this.root
    for (const c of buffer) {
      const child = node.children.get(chordKey(c))
      if (!child) {
        return { status: "none", reason: "no-binding" }
      }
      node = child
    }
    // node corresponds to exactly `buffer`. Any terminal binding here is a match.
    const matches = node.bindings.filter(eligible)
    if (matches.length > 0) {
      // first registered wins (stable)
      const binding = matches[0]!
      // Exact match *and* a longer eligible sequence continues from here: the
      // engine holds the binding and lets the timeout decide.
      if (node.children.size > 0 && hasEligibleDescendant(node, eligible)) {
        return { status: "ambiguous", binding, scope: this.scope as any }
      }
      return { status: "match", binding, scope: this.scope as any }
    }
    // no eligible terminal here — but maybe one that is disabled, or whose
    // `when` guard is false.
    const terminalExists = node.bindings.length > 0
    if (terminalExists) {
      // Some binding *would* match but is disabled / blocked.
      if (node.children.size > 0) return { status: "partial" }
      return { status: "none", reason: "disabled" }
    }
    // node has only children => sequence is a strict prefix
    if (node.children.size > 0) return { status: "partial" }

    // node not found after walking typed buffer (returns early above).
    return { status: "none", reason: "no-binding" }
  }

  /** Distinct chords that can continue the typed `buffer`, for a chord
   *  affordance hint ("<leader> then: s, w, q"). This includes namespace
   *  prefixes whose binding needs additional chords (for example `g` in
   *  `<leader> g 1`). */
  nextChords(buffer: KeyChord[]): KeyChord[] {
    let node = this.root
    for (const c of buffer) {
      const child = node.children.get(chordKey(c))
      if (!child) return []
      node = child
    }
    const out: KeyChord[] = []
    const seen = new Set<string>()
    const visit = (n: TrieNode) => {
      for (const b of n.bindings) {
        if (b.enabled === false) continue
        const next = b.keys[buffer.length]
        if (next && !seen.has(chordKey(next))) {
          seen.add(chordKey(next))
          out.push(next)
        }
      }
      for (const child of n.children.values()) visit(child)
    }
    visit(node)
    return out
  }

  /**
   * Descriptions for bindings completed by exactly one more chord. Longer
   * descendants are namespace prefixes, not immediate actions, so they stay
   * out of the Full hint until the user enters that namespace.
   */
  nextBindings(buffer: KeyChord[]): Array<{ chord: KeyChord; description: string }> {
    let node = this.root
    for (const c of buffer) {
      const child = node.children.get(chordKey(c))
      if (!child) return []
      node = child
    }
    const out: Array<{ chord: KeyChord; description: string }> = []
    const seen = new Set<string>()
    for (const [key, child] of node.children) {
      for (const b of child.bindings) {
        // Disabled bindings should not be advertised by either hint mode.
        // Dynamic `when` predicates are intentionally evaluated by dispatch,
        // since a hint has no KeyboardEvent context to evaluate against.
        if (b.enabled === false || b.keys.length !== buffer.length + 1) continue
        const signature = `${key}\u0000${b.description}`
        if (!seen.has(signature)) {
          seen.add(signature)
          out.push({ chord: b.keys[buffer.length]!, description: b.description })
        }
      }
    }
    return out
  }
}
