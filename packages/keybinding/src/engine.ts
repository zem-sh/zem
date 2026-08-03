import type {
  Binding, BindingContext, KeyChord, ResolveResult, Scope, LeaderConfig,
} from "./types"
import { KeybindingRegistry, orderedScopes } from "./registry"
import { ScopeTrie } from "./trie"
import { eventToChord as normalizeEvent, isStandaloneModifier, chordKey } from "./keystroke"
import { resolveLeaderConfig } from "./leader"

// ── Engine: single source of truth for dispatching key events ──────────────────

export interface EngineOptions {
  leader?: Partial<LeaderConfig>
  /** Idle reset timeout for typed sequences (ms). */
  sequenceTimeoutMs?: number
  /** When true, do not actually attach a window listener (test mode). */
  passive?: boolean
}

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"])

function isEditableTarget(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null
  if (!t) return false
  if (EDITABLE_TAGS.has(t.tagName)) return true
  if (t.isContentEditable) return true
  // xterm / monaco wrappers
  if (t.closest(".xterm-screen, .monaco-editor, [role=textbox]") != null) return true
  return false
}

/** True when every chord carries ctrl/meta/alt — i.e. it cannot be plain typing. */
function isModifiedSeq(keys: KeyChord[]): boolean {
  return keys.length > 0 && keys.every((c) => c.ctrl || c.meta || c.alt)
}

export class KeybindingEngine {
  readonly registry: KeybindingRegistry
  private leader: LeaderConfig
  private sequenceTimeoutMs: number
  private activeScopes: Scope[] = ["global"]
  private attached = false
  private suspended = false
  private buffer: KeyChord[] = []
  private timeoutHandle: ReturnType<typeof setTimeout> | null = null
  private opts: EngineOptions
  private bufferListeners: Set<(buffer: KeyChord[]) => void> = new Set()

  constructor(registry: KeybindingRegistry, opts: EngineOptions = {}) {
    this.registry = registry
    this.opts = opts
    this.leader = resolveLeaderConfig(opts.leader)
    this.sequenceTimeoutMs = opts.sequenceTimeoutMs ?? this.leader.timeoutMs ?? 750
  }

  // ── Scope stack management ─────────────────────────────────────────────────
  /** Replace the active scope stack. Highest priority first is enforced. */
  setActiveScopes(scopes: Scope[]) {
    const set = new Set<Scope>(scopes)
    // 'global' is always implicitly active
    set.add("global")
    this.activeScopes = orderedScopes(Array.from(set))
  }

  pushScope(scope: Scope) {
    if (!this.activeScopes.includes(scope)) {
      this.activeScopes = orderedScopes([...this.activeScopes, scope])
    }
  }

  popScope(scope: Scope) {
    if (scope === "global") return
    this.activeScopes = orderedScopes(this.activeScopes.filter((s) => s !== scope))
  }

  // ── Leader / timeout configuration ─────────────────────────────────────────
  setLeader(cfg: Partial<LeaderConfig>) {
    this.leader = resolveLeaderConfig(cfg)
    this.sequenceTimeoutMs = cfg.timeoutMs ?? this.sequenceTimeoutMs
  }

  // ── Attaching ───────────────────────────────────────────────────────────────
  attach(win: Window & typeof globalThis = window): () => void {
    if (this.attached || this.opts.passive) return () => {}
    this.attached = true
    const onKey = (e: KeyboardEvent) => this.handle(e)
    win.addEventListener("keydown", onKey, true)
    return () => {
      win.removeEventListener("keydown", onKey, true)
      this.attached = false
      this.clearTimer()
    }
  }

  // ── Core dispatch ───────────────────────────────────────────────────────────
  /**
   * Public (also used in tests). Processes one KeyboardEvent. Returns the
   * resolution status so callers/tests can assert.
   */
  handle(e: KeyboardEvent): ResolveResult {
    if (this.suspended) return { status: "none", reason: "disabled" }
    if (e.defaultPrevented) return { status: "none", reason: "disabled" }
    if (isStandaloneModifier(e)) return { status: "none", reason: "disabled" }

    const chord: KeyChord = this.chordFromEvent(e)
    const editable = this.isEditable(e)
    // The full active stack is always consulted; `eligible` narrows each scope
    // to global + `force` bindings when the target is editable. Filtering the
    // scope list here instead would make `force` unreachable outside `global`.
    const candidateScopes: Scope[] = this.activeScopes

    // Sequence buffering is skipped entirely inside editable targets: the default
    // leader is Space, and preventDefault-ing it to open a sequence would make
    // text inputs unable to type spaces. A mid-flight sequence dies the moment
    // the user starts typing in an input.
    if (this.buffer.length > 0) {
      if (!editable) {
        this.buffer.push(chord)
        this.armTimer()
        this.notifyBuffer()
        const r = this.resolveInScopes(candidateScopes, this.buffer, e, editable)
        return this.dispatchResult(e, r, chord)
      }
      this.resetBuffer()
    }

    // Single-chord attempt. An exact match wins immediately; a strict prefix
    // opens a sequence buffer — this covers both the leader (`<leader> s`) and
    // vim-style multi-key sequences (`gg`) that don't start with the leader.
    const attempt: KeyChord[] = [chord]
    const r = this.resolveInScopes(candidateScopes, attempt, e, editable)
    if (r.status === "match") {
      return this.dispatchResult(e, r, chord)
    }
    if (r.status === "partial" && !editable) {
      this.buffer.push(chord)
      this.armTimer()
      this.notifyBuffer()
      e.preventDefault()
      return { status: "partial" }
    }
    return this.dispatchResult(e, r, chord)
  }

  private isEditable(e: KeyboardEvent): boolean {
    return isEditableTarget(e)
  }

  private chordFromEvent(e: KeyboardEvent): KeyChord {
    // Defer to keystroke normalizer living in the same module boundary
    return normalizeEvent(e)
  }

  private resolveInScopes(
    scopes: Scope[],
    buffer: KeyChord[],
    e: KeyboardEvent,
    editable: boolean,
  ): ResolveResult {
    for (const scope of scopes) {
      const trie: ScopeTrie = this.registry.scope(scope)
      const eligible = (b: Binding) => {
        if (b.enabled === false) return false
        // Inside a text target, only bindings that cannot be confused with
        // typing stay live: `global`, explicit `force`, or a sequence whose every
        // chord carries a non-shift modifier (⌘J in a terminal is unambiguous).
        if (editable && scope !== "global" && !b.force && !isModifiedSeq(b.keys)) {
          return false
        }
        const ctx: BindingContext = {
          event: e,
          scope,
          focusedPaneId: this.focusedPaneId,
          activeScopes: this.activeScopes,
        }
        if (b.when && !b.when(ctx)) return false
        return true
      }
      const r = trie.resolve(buffer, eligible)
      if (r.status === "match") return r
      if (r.status === "partial") return r
      // 'none' for this scope → try the next lower-priority scope
    }
    return { status: "none", reason: "no-binding" }
  }

  private dispatchResult(e: KeyboardEvent, r: ResolveResult, chord: KeyChord): ResolveResult {
    if (r.status === "match") {
      const b: Binding = (r as any).binding
      e.preventDefault()
      this.resetBuffer()
      const ctx: BindingContext = {
        event: e,
        scope: (r as any).scope,
        focusedPaneId: this.focusedPaneId,
        activeScopes: this.activeScopes,
      }
      try {
        b.action(ctx)
      } catch (err) {
        // Never let a binding throw abort the pipeline
        console.error("[keybinding] action threw for", b.id, err)
      }
      return r
    }
    if (r.status === "partial") {
      // keep the buffer accumulated; wait for next chord or timeout
      return r
    }
    // none — abort the partial sequence
    const aborted = this.buffer
    this.resetBuffer()
    if (aborted.length > 0) this.notifyUnknown(aborted)
    void chord
    return r
  }

  // ── Suspension ─────────────────────────────────────────────────────────────
  // The keystroke-capture UI needs the engine to stand down while recording.
  // Calling preventDefault from the recorder is not enough: this listener sits on
  // `window` in the capture phase, so it runs before any dialog's own listener and
  // would fire the shortcut the user is trying to rebind.

  /** Stop dispatching without detaching. Idempotent. */
  suspend() {
    this.suspended = true
    this.resetBuffer()
  }

  resume() {
    this.suspended = false
  }

  isSuspended(): boolean {
    return this.suspended
  }

  // ── Buffer / timer ─────────────────────────────────────────────────────────
  public resetBuffer() {
    const wasEmpty = this.buffer.length === 0
    this.buffer = []
    this.clearTimer()
    if (!wasEmpty) this.notifyBuffer()
  }

  private armTimer() {
    this.clearTimer()
    if (this.sequenceTimeoutMs <= 0) return
    this.timeoutHandle = setTimeout(() => this.resetBuffer(), this.sequenceTimeoutMs)
  }

  private clearTimer() {
    if (this.timeoutHandle !== null) {
      clearTimeout(this.timeoutHandle)
      this.timeoutHandle = null
    }
  }

  // ── Pending-sequence observation ────────────────────────────────────────────
  /** Immutable copy of the current buffer, stable between changes (for
   *  useSyncExternalStore-style consumers). */
  private bufferSnapshot: KeyChord[] = []

  /** Subscribe to pending-sequence buffer changes (for a live chord indicator). */
  subscribeBuffer(fn: (buffer: KeyChord[]) => void): () => void {
    this.bufferListeners.add(fn)
    return () => { this.bufferListeners.delete(fn) }
  }

  private notifyBuffer() {
    this.bufferSnapshot = [...this.buffer]
    if (this.bufferListeners.size === 0) return
    for (const fn of this.bufferListeners) fn(this.bufferSnapshot)
  }

  /** Subscribe to "unknown sequence" events: a leader sequence was typed whose
   *  full buffer resolves to no binding. The chord list includes the leader. */
  subscribeUnknownSequence(fn: (chords: KeyChord[]) => void): () => void {
    this.unknownListeners.add(fn)
    return () => { this.unknownListeners.delete(fn) }
  }

  private unknownListeners: Set<(chords: KeyChord[]) => void> = new Set()

  private notifyUnknown(chords: KeyChord[]) {
    if (this.unknownListeners.size === 0) return
    const copy = [...chords]
    for (const fn of this.unknownListeners) fn(copy)
  }

  // ── Misc ────────────────────────────────────────────────────────────────────
  private focusedPaneId: number | null = null
  setFocusedPane(id: number | null) {
    this.focusedPaneId = id
  }

  /** Snapshot of the current pending buffer (for a UI indicator). Stable
   *  reference between changes. */
  pendingBuffer(): KeyChord[] {
    return this.bufferSnapshot
  }

  /** Possible next chords across the active scopes for a pending buffer, for a
   *  chord affordance hint ("<leader> then: s, w, q"). */
  nextChords(buffer: KeyChord[]): KeyChord[] {
    const out: KeyChord[] = []
    const seen = new Set<string>()
    for (const scope of this.activeScopes) {
      for (const c of this.registry.scope(scope).nextChords(buffer)) {
        const k = chordKey(c)
        if (!seen.has(k)) {
          seen.add(k)
          out.push(c)
        }
      }
    }
    return out
  }
}
// Re-export the normalizer for engine consumers.
export { normalizeEvent as eventToChord }
