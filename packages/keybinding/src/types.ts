// ─── Core public types for the keybinding manager ──────────────────────────────
// A "scope" decides which bindings are eligible during a given keydown. Scopes are
// consulted in priority order (see SCOPE_PRIORITY). Higher-priority scopes swallow
// the event before lower-priority ones get a chance.
// Besides the fixed scopes, panes may open private `local:<paneId>` scopes so a
// leaked binding can never shadow another pane's keys; they rank as `local`.
export type Scope = "zemx" | "local" | "pane" | "app" | "global" | (string & {})

export const SCOPE_PRIORITY: Scope[] = ["zemx", "local", "pane", "app", "global"]
// NOTE: "zemx" is a sticky focus mode (entered via <leader> a) whose single-key
// bindings must swallow keys even inside inputs. "local" (text/explorer) is next
// so input handlers win over app-wide shortcuts. "global" is lowest — it only
// fires if no inner scope claimed the key.

export function scopeRank(scope: Scope): number {
  if (typeof scope === "string" && scope.startsWith("local:")) {
    return SCOPE_PRIORITY.indexOf("local")
  }
  const rank = SCOPE_PRIORITY.indexOf(scope)
  // An unrecognised scope (a third-party pane still declaring `workspace`, say)
  // ranks *last* rather than at -1, which would sort it above `zemx` and let it
  // shadow every app-level mode. Ties between unknown scopes keep insertion
  // order, because Array.prototype.sort is stable.
  return rank === -1 ? SCOPE_PRIORITY.length : rank
}

// A single normalized chord. `key` is always lower-case and uses KeyboardEvent.key
// semantics (e.g. 's', 'escape', 'enter', ' ', 'arrowup').
export interface KeyChord {
  key: string
  ctrl?: boolean
  meta?: boolean // ⌘ on mac / super on linux
  alt?: boolean
  shift?: boolean
}

// A binding is an ordered sequence of chords:
//   length 1    => single stroke        e.g. [{ meta: true, key: 'o' }]
//   length > 1  => chord/leader sequence e.g. [{ key: ' ' }, { key: 's' }] = "<leader> s"
export type KeySeq = KeyChord[]

export interface BindingContext {
  event: KeyboardEvent
  scope: Scope
  focusedPaneId: number | null
  // the active scope stack at dispatch time (highest priority first)
  activeScopes: Scope[]
}

export type BindingSource = "builtin" | "pane" | "addon" | "user"

export interface Binding {
  /** Stable unique id, e.g. 'global:toggle-overview'. */
  id: string
  scope: Scope
  /** Ordered sequence of chords. */
  keys: KeySeq
  description: string
  group: string
  action: (ctx: BindingContext) => void
  /** Dynamic enable/disable predicate evaluated at dispatch time. */
  when?: (ctx: BindingContext) => boolean
  enabled?: boolean
  source?: BindingSource
}

export interface ConflictRecord {
  bindingId: string
  scope: Scope
  keys: KeySeq
  /** Existing binding id/keys this one clashes with. */
  clashesWith: string
}

export interface RegistrySnapshot {
  /** Every registered binding, with `keys` already resolved to the effective
   *  sequence (user override applied on top of the declared default). */
  bindings: Binding[]
  conflicts: ConflictRecord[]
  /** binding id -> user override. Presence means "the user rebound this". */
  overrides: Record<string, KeySeq>
  /** binding id -> the sequence the binding was declared with. */
  defaults: Record<string, KeySeq>
}

/** Result of resolving a typing buffer against the trie. */
export type ResolveResult =
  | { status: "match"; binding: Binding; scope: Scope }
  // An exact match that is *also* a strict prefix of another eligible binding.
  // Firing now would make the longer sequence unreachable, so the engine holds
  // this binding and only runs it if no continuation arrives before the
  // sequence timeout.
  | { status: "ambiguous"; binding: Binding; scope: Scope }
  | { status: "partial" }
  // "no-binding": nothing continues the buffer. "disabled": a binding ends
  // exactly here but is `enabled: false` or its `when` guard said no.
  | { status: "none"; reason: "no-binding" | "disabled" }

export interface LeaderConfig {
  /** The chord(s) that act as a leader prefix. Multiple allowed. */
  keys: KeyChord[]
}
