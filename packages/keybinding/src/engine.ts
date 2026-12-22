import type {
  Binding, BindingContext, KeyChord, ResolveResult, Scope, LeaderConfig,
} from "./types"
import { KeybindingRegistry, orderedScopes } from "./registry"
import { eventToChord as normalizeEvent, isStandaloneModifier, chordKey, standaloneModifierFlag } from "./keystroke"
import { resolveLeaderConfig, isLeaderChord } from "./leader"

// ── Engine: single source of truth for dispatching key events ──────────────────

export interface EngineOptions {
  leader?: Partial<LeaderConfig>
  /** When true, do not actually attach a window listener (test mode). */
  passive?: boolean
  /**
   * How long a pending sequence may sit before it aborts (and flashes as an
   * unknown sequence). `0` disables the timer. Defaults to 750ms.
   */
  sequenceTimeoutMs?: number
}

/** A pending sequence is aborted after this long without a follow-up chord. */
export const DEFAULT_SEQUENCE_TIMEOUT_MS = 750

/** `local:<paneId>` scopes are engine-owned: activation follows the focused
 *  pane (`setFocusedPane`) and panes only *register* into them. */
function isPaneScope(scope: Scope): boolean {
  return /^local:\d+$/.test(scope)
}

export class KeybindingEngine {
  readonly registry: KeybindingRegistry
  private leader: LeaderConfig
  private activeScopes: Scope[] = ["global"]
  private attached = false
  /** How many holders currently want the engine to stand down. */
  private suspendCount = 0
  private buffer: KeyChord[] = []
  private opts: EngineOptions
  private bufferListeners: Set<(buffer: KeyChord[]) => void> = new Set()
  private warnedPaneScopePushes: Set<Scope> = new Set()
  /** Retain counts for scopes pushed through `pushScope` (see `popScope`). */
  private scopeRefs: Map<Scope, number> = new Map()
  /** An exact match that is also a prefix of a longer binding, held until the
   *  sequence times out. Cleared by `resetBuffer()` without firing. */
  private deferred: { binding: Binding; scope: Scope; event: KeyboardEvent } | null = null
  /** True when a leader chord carries no ctrl/meta/alt, i.e. plain typing could
   *  itself be the leader. Gates the editable fast path in `handle()`. */
  private leaderHasUnmodifiedChord = false
  private sequenceTimeoutMs: number
  private seqTimer: ReturnType<typeof setTimeout> | null = null
  /** `KeyboardEvent.code` of every keydown the engine consumed and whose keyup
   *  must therefore be withheld from panes as well. */
  private consumedCodes: Set<string> = new Set()

  constructor(registry: KeybindingRegistry, opts: EngineOptions = {}) {
    this.registry = registry
    this.opts = opts
    this.leader = resolveLeaderConfig(opts.leader)
    this.syncLeaderFlags()
    this.sequenceTimeoutMs = opts.sequenceTimeoutMs ?? DEFAULT_SEQUENCE_TIMEOUT_MS
  }

  private syncLeaderFlags() {
    this.leaderHasUnmodifiedChord = this.leader.keys.some(
      (c) => !c.ctrl && !c.meta && !c.alt,
    )
  }

  // ── Scope stack management ─────────────────────────────────────────────────
  /** Replace the active scope stack. Highest priority first is enforced. */
  setActiveScopes(scopes: Scope[]) {
    const set = new Set<Scope>(scopes)
    // 'global' is always implicitly active
    set.add("global")
    // The focused pane's scope is engine-owned: replacing the stack must not
    // drop it, or `syncPaneScope` — which early-returns while the focused pane
    // is unchanged — would never restore it.
    if (this.activePaneScope) set.add(this.activePaneScope)
    this.activeScopes = orderedScopes(Array.from(set))
    this.notifyActiveScopes()
  }

  pushScope(scope: Scope) {
    // Pane scopes are engine-managed: activation follows the focused pane, and
    // panes only register into them. A manual push (legacy pane code, a
    // third-party extension) would fight `setFocusedPane`, so it really is a
    // no-op — warn once and leave the stack alone.
    if (isPaneScope(scope)) {
      if (!this.warnedPaneScopePushes.has(scope)) {
        this.warnedPaneScopePushes.add(scope)
        console.warn(
          `[keybinding] pushScope('${scope}') is a no-op for pane scopes — activation is engine-owned via setFocusedPane. Register bindings into the scope instead.`,
        )
      }
      return
    }
    // Retain-counted: several components may activate the same scope, and the
    // first one to unmount must not deactivate it for the rest. Activation is
    // re-asserted on every push, so a scope dropped by `setActiveScopes` while
    // still retained comes back.
    const refs = (this.scopeRefs.get(scope) ?? 0) + 1
    this.scopeRefs.set(scope, refs)
    if (!this.activeScopes.includes(scope)) {
      this.activeScopes = orderedScopes([...this.activeScopes, scope])
      this.notifyActiveScopes()
    }
  }

  popScope(scope: Scope) {
    // Engine-owned, exactly as in pushScope: a pane's cleanup must never
    // deactivate the scope the engine activated for the focused pane.
    if (isPaneScope(scope)) return
    if (scope === "global") return
    const refs = this.scopeRefs.get(scope) ?? 0
    // Still retained by another holder: leave the scope active.
    if (refs > 1) {
      this.scopeRefs.set(scope, refs - 1)
      return
    }
    this.scopeRefs.delete(scope)
    if (!this.activeScopes.includes(scope)) return
    this.activeScopes = orderedScopes(this.activeScopes.filter((s) => s !== scope))
    this.notifyActiveScopes()
  }

  /** Remove a scope regardless of retain count: a transient-mode exit (Escape,
   *  `exitTransientModes`) must win over components that merely hold it open. */
  private forcePopScope(scope: Scope) {
    this.scopeRefs.delete(scope)
    if (!this.activeScopes.includes(scope)) return
    this.activeScopes = orderedScopes(this.activeScopes.filter((s) => s !== scope))
    this.notifyActiveScopes()
  }

  /** True when a scope is currently part of the active stack. */
  isScopeActive(scope: Scope): boolean {
    return this.activeScopes.includes(scope)
  }

  /** Exit transient keybinding modes without affecting the focused pane. */
  exitTransientModes(): void {
    this.resetBuffer()
    if (this.activeScopes.includes('zemx')) this.forcePopScope('zemx')
    for (const listener of this.transientExitListeners) listener()
  }

  /** Subscribe to transient-mode exits so UI-only feedback can be dismissed too. */
  subscribeTransientExit(listener: () => void): () => void {
    this.transientExitListeners.add(listener)
    return () => { this.transientExitListeners.delete(listener) }
  }

  private transientExitListeners: Set<() => void> = new Set()

  /** Subscribe to changes in the active scope stack (e.g. for a ZEMX badge). */
  subscribeActiveScopes(fn: (scopes: Scope[]) => void): () => void {
    this.scopeListeners.add(fn)
    return () => { this.scopeListeners.delete(fn) }
  }

  private scopeListeners: Set<(scopes: Scope[]) => void> = new Set()

  private notifyActiveScopes() {
    if (this.scopeListeners.size === 0) return
    const copy = [...this.activeScopes]
    for (const fn of this.scopeListeners) fn(copy)
  }

  // ── Leader configuration ───────────────────────────────────────────────────
  setLeader(cfg: Partial<LeaderConfig>) {
    this.leader = resolveLeaderConfig(cfg)
    this.syncLeaderFlags()
  }

  /** Change the pending-sequence timeout at runtime. `0` (or less) disables
   *  the timer, so a sequence stays open until it resolves or is cancelled. */
  setSequenceTimeout(ms: number) {
    this.sequenceTimeoutMs = ms
    if (this.buffer.length === 0) return
    this.clearSequenceTimeout()
    this.armSequenceTimeout()
  }

  // ── Attaching ───────────────────────────────────────────────────────────────
  attach(win: Window & typeof globalThis = window): () => void {
    if (this.attached || this.opts.passive) return () => {}
    this.attached = true
    const onKey = (e: KeyboardEvent) => this.handle(e)
    // A consumed keydown must not have its keyup reach a pane either: the
    // terminal encodes keyup under the kitty protocol, and `defaultPrevented`
    // is always false on a keyup the engine never looked at.
    const onKeyUp = (e: KeyboardEvent) => {
      if (!e.code || !this.consumedCodes.delete(e.code)) return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    win.addEventListener("keydown", onKey, true)
    win.addEventListener("keyup", onKeyUp, true)
    return () => {
      win.removeEventListener("keydown", onKey, true)
      win.removeEventListener("keyup", onKeyUp, true)
      this.attached = false
    }
  }

  // ── Core dispatch ───────────────────────────────────────────────────────────
  /**
   * Public (also used in tests). Processes one KeyboardEvent. Returns the
   * resolution status so callers/tests can assert.
   */
  handle(e: KeyboardEvent): ResolveResult {
    if (this.isSuspended()) return { status: "none", reason: "disabled" }
    // Lone modifier presses are ignored unless that modifier is the leader.
    if (isStandaloneModifier(e) && !isLeaderChord(normalizeEvent(e), this.leader)) {
      return { status: "none", reason: "disabled" }
    }

    // ZEM (a sequence is pending) and ZEMX (the sticky scope) own the keyboard:
    // while either is active no key may reach a pane or the terminal, whether
    // or not it resolves to a binding.
    const modal = this.buffer.length > 0 || this.activeScopes.includes("zemx")

    // Outside a mode, yield to a window-capture listener that already took the
    // key. Inside a mode the engine owns it: panes deliberately ignore
    // `defaultPrevented`, so honouring it here would leak the key into the pane.
    if (e.defaultPrevented && !modal) return { status: "none", reason: "disabled" }

    // Fast path for the hottest case there is — plain typing in a terminal or a
    // field. With no modifiers held and no unmodified leader chord configured,
    // the key cannot be the leader, so the editable pass-through below applies
    // and there is no reason to build a chord for it.
    if (
      !modal &&
      !this.leaderHasUnmodifiedChord &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      e.key.toLowerCase() !== "escape" &&
      this.targetIsEditable(e)
    ) {
      return { status: "none", reason: "disabled" }
    }

    let chord: KeyChord = this.chordFromEvent(e)
    // A standalone-modifier leader (Cmd, Ctrl, …) is usually held while the
    // next key is pressed, so the browser tags that event with the leader's
    // modifier (`<leader> p` arrives as { key: 'p', meta: true }). While the
    // leader is in the pending buffer, drop that flag so the declared
    // `[leader, { key: 'p' }]` sequence matches whether it was held or tapped.
    if (this.buffer.length > 0) chord = this.stripHeldLeaderModifier(chord)
    // ZEMX is modal, so only its own bindings may fire — otherwise an unbound
    // key falls through to the focused pane's `local:<paneId>` bindings (e.g.
    // Explorer deleting the selected file on `d`).
    const candidateScopes: Scope[] = this.activeScopes.includes("zemx")
      ? ["zemx"]
      : this.activeScopes

    // Escape exits ZEMX (sticky focus) mode even when no sequence is pending.
    if (chord.key === "escape" && this.activeScopes.includes("zemx")) {
      this.forcePopScope("zemx")
      this.resetBuffer()
      this.consume(e)
      return { status: "none", reason: "no-binding" }
    }

    // When the focus is on an editable element (input, textarea,
    // contenteditable), plain typing keys pass through to the element instead
    // of triggering bindings. Modified chords (Cmd+S), the leader key, escape,
    // and in-progress leader sequences still dispatch normally. ZEM (pending
    // sequence) and ZEMX (sticky focus mode) are the exceptions: they own the
    // keyboard, so the editable pass-through is disabled while either is active.
    if (
      !modal &&
      this.targetIsEditable(e) &&
      !chord.ctrl &&
      !chord.meta &&
      !chord.alt &&
      chord.key !== "escape" &&
      !isLeaderChord(chord, this.leader)
    ) {
      return { status: "none", reason: "disabled" }
    }

    // Leader sequences always work — even inside editable targets (terminal,
    // textarea, input). The leader key takes priority over all other handlers.
    if (this.buffer.length > 0) {
      // Escape cancels the pending sequence (exits ZEM/ZEMX mode) without
      // firing an "unknown sequence" flash.
      if (chord.key === "escape") {
        this.resetBuffer()
        this.consume(e)
        return { status: "none", reason: "no-binding" }
      }
      // Re-pressing the leader descends into the deeper (ZEMX) layer. If any
      // binding is registered as `<leader> <leader> …`, the doubled leader stays
      // in the buffer so that sequence can resolve; otherwise the extra leader
      // just re-arms ZEM mode instead of aborting it.
      if (isLeaderChord(chord, this.leader)) {
        const deeper: KeyChord[] = [...this.buffer, chord]
        const r = this.resolveInScopes(candidateScopes, deeper, e)
        if (r.status === "match") {
          return this.dispatchResult(e, r, chord, true)
        }
        if (r.status === "ambiguous") {
          this.buffer = deeper
          this.notifyBuffer()
          return this.dispatchResult(e, r, chord, true)
        }
        if (r.status === "partial") {
          this.buffer = deeper
          this.notifyBuffer()
          this.armSequenceTimeout()
          this.consume(e)
          return r
        }
        // Nothing continues from the doubled leader: a held prefix still runs.
        this.flushDeferred(e)
        this.buffer = [chord]
        this.notifyBuffer()
        this.armSequenceTimeout()
        this.consume(e)
        return { status: "partial" }
      }
      this.buffer.push(chord)
      this.notifyBuffer()
      const r = this.resolveInScopes(candidateScopes, this.buffer, e)
      // The timeout is idle-based: every chord that keeps the sequence alive
      // restarts it, so a slow-but-steady sequence is not cut off mid-flight.
      if (r.status === "partial") this.armSequenceTimeout()
      return this.dispatchResult(e, r, chord, true)
    }

    // Single-chord attempt. An exact match wins immediately; a strict prefix
    // opens a sequence buffer — this covers both the leader (`<leader> s`) and
    // vim-style multi-key sequences (`gg`) that don't start with the leader.
    // A key held together with a standalone-modifier leader expands to that
    // leader's sequence, so the leader stays active for as long as it is held.
    const held = this.heldLeaderSequence(chord)
    const attempt: KeyChord[] = held ?? [chord]
    const r = this.resolveInScopes(candidateScopes, attempt, e)
    if (r.status === "match") {
      return this.dispatchResult(e, r, chord, modal)
    }
    if (r.status === "ambiguous") {
      // Exact match that also continues: open the buffer and hold the binding.
      this.buffer.push(...attempt)
      this.notifyBuffer()
      return this.dispatchResult(e, r, chord, modal)
    }
    if (r.status === "partial") {
      // Any partial opens the sequence buffer — the leader (`<leader> s`) and
      // vim-style multi-key sequences (`gg`) alike. A partial here always means
      // some binding continues from this chord, so there is nothing to
      // disambiguate: see test/stale-leader-branch.test.ts for the invariant.
      this.buffer.push(...attempt)
      this.notifyBuffer()
      this.armSequenceTimeout()
      this.consume(e)
      return { status: "partial" }
    }
    return this.dispatchResult(e, r, chord, modal)
  }

  /**
   * Take ownership of the event: cancel the default action *and* stop it from
   * reaching any downstream listener. `preventDefault` alone is not enough —
   * this listener sits on `window` in the capture phase, so it runs before
   * every pane handler, and panes (plus the terminal's own handlers) are free
   * to ignore `defaultPrevented`.
   */
  private consume(e: KeyboardEvent) {
    e.preventDefault()
    e.stopImmediatePropagation()
    if (e.type === "keydown" && e.code) this.consumedCodes.add(e.code)
  }

  /** (Re)start the pending-sequence timer; a mode must not sit open forever. */
  private armSequenceTimeout() {
    this.clearSequenceTimeout()
    if (this.sequenceTimeoutMs <= 0) return
    this.seqTimer = setTimeout(() => {
      this.seqTimer = null
      if (this.buffer.length === 0) return
      if (this.deferred) {
        // The prefix was a real binding and nothing continued it: run it now.
        this.flushDeferred()
        this.resetBuffer()
        return
      }
      const aborted = this.buffer
      this.resetBuffer()
      this.notifyUnknown(aborted)
    }, this.sequenceTimeoutMs)
  }

  /**
   * Run a held exact match. Eligibility is re-checked: the `when` guard may
   * have gone false while the sequence was waiting.
   */
  private flushDeferred(e?: KeyboardEvent) {
    const d = this.deferred
    if (!d) return
    this.deferred = null
    const ctx: BindingContext = {
      event: e ?? d.event,
      scope: d.scope,
      focusedPaneId: this.focusedPaneId,
      activeScopes: this.activeScopes,
    }
    if (d.binding.enabled === false) return
    if (d.binding.when && !d.binding.when(ctx)) return
    try {
      d.binding.action(ctx)
    } catch (err) {
      // Never let a binding throw abort the pipeline
      console.error("[keybinding] action threw for", d.binding.id, err)
    }
  }

  private clearSequenceTimeout() {
    if (this.seqTimer === null) return
    clearTimeout(this.seqTimer)
    this.seqTimer = null
  }

  private chordFromEvent(e: KeyboardEvent): KeyChord {
    // Defer to keystroke normalizer living in the same module boundary
    return normalizeEvent(e)
  }

  /** Expand a chord pressed while a standalone-modifier leader (Cmd, Ctrl, …)
   *  is held into `[leader, chord-without-flag]`. Returns null for any other
   *  chord, and for combination leaders like Ctrl+B. */
  private heldLeaderSequence(chord: KeyChord): KeyChord[] | null {
    for (const key of this.leader.keys) {
      if (key.ctrl || key.meta || key.alt || key.shift) continue
      const flag = standaloneModifierFlag(key.key)
      if (!flag || !chord[flag]) continue
      const rest: KeyChord = { ...chord }
      delete rest[flag]
      return [key, rest]
    }
    return null
  }

  /** Drop the modifier flag of a held standalone-modifier leader from the
   *  chord that continues its sequence. A leader that is a combination
   *  (Ctrl+B) is never a standalone modifier and is left untouched. */
  private stripHeldLeaderModifier(chord: KeyChord): KeyChord {
    const first = this.buffer[0]
    if (!first || first.ctrl || first.meta || first.alt || first.shift) return chord
    const flag = standaloneModifierFlag(first.key)
    if (!flag || !chord[flag]) return chord
    const next: KeyChord = { ...chord }
    delete next[flag]
    return next
  }

  /** Returns true when the keyboard event target is an element that accepts
   *  text input (input, textarea, select, contenteditable). */
  private targetIsEditable(e: KeyboardEvent): boolean {
    const target = e.target as HTMLElement | null
    if (!target) return false
    const tag = target.tagName
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true
    if (target.isContentEditable) return true
    return false
  }

  private resolveInScopes(
    scopes: Scope[],
    buffer: KeyChord[],
    e: KeyboardEvent,
  ): ResolveResult {
    for (const scope of scopes) {
      // `peekScope`, not `scope`: resolving against a scope that holds no
      // bindings must not create a trie for it.
      const trie = this.registry.peekScope(scope)
      if (!trie) continue
      const eligible = (b: Binding) => {
        if (b.enabled === false) return false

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
      if (r.status === "ambiguous") {
        // With no sequence timeout there is nothing to wait for, so an
        // ambiguous prefix fires immediately — the pre-ambiguity behaviour.
        if (this.sequenceTimeoutMs <= 0) {
          return { status: "match", binding: r.binding, scope: r.scope }
        }
        return r
      }
      if (r.status === "partial") return r
      // 'none' for this scope → try the next lower-priority scope
    }
    return { status: "none", reason: "no-binding" }
  }

  private dispatchResult(
    e: KeyboardEvent,
    r: ResolveResult,
    chord: KeyChord,
    modal: boolean,
  ): ResolveResult {
    if (r.status === "match") {
      const b: Binding = r.binding
      this.consume(e)
      this.resetBuffer()
      const ctx: BindingContext = {
        event: e,
        scope: r.scope,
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
    if (r.status === "ambiguous") {
      // Hold the exact match and let the sequence timeout decide.
      this.deferred = { binding: r.binding, scope: r.scope, event: e }
      this.armSequenceTimeout()
      this.consume(e)
      return r
    }
    if (r.status === "partial") {
      // keep the buffer accumulated; wait for next chord or timeout. The chord
      // is still part of the sequence, so it must not reach a pane either.
      if (modal) this.consume(e)
      return r
    }
    // none — abort the partial sequence
    if (this.deferred) {
      // The held prefix was a real binding and this chord simply continues
      // nothing: run the prefix, then treat this chord as a fresh key rather
      // than swallowing it. Re-entry is bounded — the buffer is empty again, so
      // the fresh attempt can only buffer, never recurse into this branch.
      this.flushDeferred(e)
      this.resetBuffer()
      return this.handle(e)
    }
    const aborted = this.buffer
    this.resetBuffer()
    if (aborted.length > 0) this.notifyUnknown(aborted)
    // ZEMX has no pending buffer, so an unbound key gets its own flash: it is
    // swallowed rather than passed through, and silence would look like a hang.
    else if (modal) this.notifyUnknown([chord])
    // A mode owned the keyboard, so an unbound key must not leak into the
    // focused pane or the terminal.
    if (modal) this.consume(e)
    return r
  }

  // ── Suspension ─────────────────────────────────────────────────────────────
  // The keystroke-capture UI needs the engine to stand down while recording.
  // Calling preventDefault from the recorder is not enough: this listener sits on
  // `window` in the capture phase, so it runs before any dialog's own listener and
  // would fire the shortcut the user is trying to rebind.
  //
  // Retain-counted: overlays nest (the keybinding reference opens the capture
  // modal, the palette can open a dialog), and the first one to close must not
  // hand the keyboard back while another still owns it.

  /** Stop dispatching without detaching. Idempotent per holder. */
  suspend() {
    this.suspendCount += 1
    if (this.suspendCount === 1) this.resetBuffer()
  }

  /** Release one hold. Unbalanced calls (more resumes than suspends) are no-ops. */
  resume() {
    if (this.suspendCount === 0) return
    this.suspendCount -= 1
  }

  isSuspended(): boolean {
    return this.suspendCount > 0
  }

  // ── Buffer ──────────────────────────────────────────────────────────────────
  public resetBuffer() {
    const wasEmpty = this.buffer.length === 0
    this.buffer = []
    // A held match is dropped, not fired: every caller that reaches here is
    // cancelling (escape, suspend, focus change) or has already fired something
    // longer. The paths that *do* want it run `flushDeferred()` first.
    this.deferred = null
    this.clearSequenceTimeout()
    if (!wasEmpty) this.notifyBuffer()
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
  private activePaneScope: Scope | null = null

  /**
   * The host reports which pane has focus; the engine owns the matching
   * `local:<paneId>` scope's activation. Panes only *register* bindings into
   * their own scope — they never push or pop — so a pane (first- or
   * third-party) cannot leak an active scope by forgetting a cleanup, and
   * activation changes only when real focus changes.
   */
  setFocusedPane(id: number | null) {
    this.focusedPaneId = id
    this.syncPaneScope()
  }

  /** The pane whose `local:<paneId>` scope is currently active, if any. */
  getFocusedPane(): number | null {
    return this.focusedPaneId
  }

  /**
   * Drop everything a closed pane left behind: unregister its bindings and
   * deactivate its scope if it was focused. A leaking pane can at worst leave
   * inert registrations, never an active scope. Idempotent.
   */
  forgetPane(paneId: number) {
    this.registry.unregisterByPrefix(`local:${paneId}:`)
    const scope = `local:${paneId}` as Scope
    // Drop the now-empty trie too, so pane churn cannot grow the map every
    // `get` / `register` / `unregister` / `all` walks over.
    this.registry.forgetScope(scope)
    if (this.activePaneScope === scope) {
      this.activePaneScope = null
      this.focusedPaneId = null
      this.activeScopes = orderedScopes(this.activeScopes.filter((s) => s !== scope))
      this.notifyActiveScopes()
    }
  }

  private syncPaneScope() {
    const next: Scope | null =
      this.focusedPaneId == null ? null : (`local:${this.focusedPaneId}` as Scope)
    if (next === this.activePaneScope) return
    const prev = this.activePaneScope
    this.activePaneScope = next
    let changed = false
    if (prev) {
      const filtered = this.activeScopes.filter((s) => s !== prev)
      if (filtered.length !== this.activeScopes.length) {
        this.activeScopes = orderedScopes(filtered)
        changed = true
      }
    }
    if (next && !this.activeScopes.includes(next)) {
      this.activeScopes = orderedScopes([...this.activeScopes, next])
      changed = true
    }
    if (changed) {
      // A pending sequence typed in the old pane must not complete in the new one.
      this.resetBuffer()
      this.notifyActiveScopes()
    }
  }

  /** Snapshot of the current pending buffer (for a UI indicator). Stable
   *  reference between changes. */
  pendingBuffer(): KeyChord[] {
    return this.bufferSnapshot
  }

  /** Possible next chords across the active scopes for a pending buffer, for a
   *  chord affordance hint ("<leader> then: s, w, q"). */
  nextChords(buffer: KeyChord[]): KeyChord[] {
    return this.nextBindings(buffer).map(({ chord }) => chord)
  }

  /**
   * Possible next chords with their binding descriptions. Results are merged by
   * chord and preserve active-scope order, so the UI can render a full hint
   * without coupling the keybinding engine to presentation preferences.
   */
  nextBindings(buffer: KeyChord[]): Array<{ chord: KeyChord; descriptions: string[] }> {
    const out: Array<{ chord: KeyChord; descriptions: string[] }> = []
    const byChord = new Map<string, { chord: KeyChord; descriptions: string[] }>()
    for (const scope of this.activeScopes) {
      const trie = this.registry.peekScope(scope)
      if (!trie) continue
      for (const binding of trie.nextBindings(buffer)) {
        const key = chordKey(binding.chord)
        const existing = byChord.get(key)
        if (existing) {
          if (!existing.descriptions.includes(binding.description)) existing.descriptions.push(binding.description)
        } else {
          const entry = { chord: binding.chord, descriptions: [binding.description] }
          byChord.set(key, entry)
          out.push(entry)
        }
      }
    }
    return out
  }
}
// Re-export the normalizer for engine consumers.
export { normalizeEvent as eventToChord }
