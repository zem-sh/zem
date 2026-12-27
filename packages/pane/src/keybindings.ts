/**
 * Host keybinding integration for panes.
 *
 * A pane registers its own keys into a private `local:<paneId>` scope, which
 * only the host can see — and only the host should render them, since a pane
 * bundle has neither the app's keybinding registry nor its dialog. A pane asks
 * for the dialog with {@link openPaneKeybindings}; the host listens for
 * {@link PANE_KEYBINDINGS_EVENT} and opens its own reference scoped to that
 * pane's bindings.
 *
 * The engine owns scope activation: the host reports the focused pane, which
 * activates exactly that pane's `local:<paneId>` scope, and forgets a closed
 * pane's bindings. Panes therefore only register into their own scope — they
 * never push or pop scopes and never need an `isFocused` gate. Clearing the
 * scope on registration guards against the host reusing a pane id after an
 * unclean teardown.
 */
import type { KeybindingEngine } from '@zem-sh/keybinding'

/** Window event carrying `{ detail: { paneId } }`. */
export const PANE_KEYBINDINGS_EVENT = 'pane:open-keybindings'

/** Ask the host to open its keybinding reference scoped to `paneId`. */
export function openPaneKeybindings(paneId: number): void {
  window.dispatchEvent(new CustomEvent(PANE_KEYBINDINGS_EVENT, { detail: { paneId } }))
}

/** Host-injected keybinding engine, reached through the window bridge. */
export function getPaneKeybindingEngine(): KeybindingEngine | undefined {
  if (typeof window === 'undefined') return undefined
  return (window as unknown as { __zemKeybindingEngine?: KeybindingEngine }).__zemKeybindingEngine
}

/** The private scope name a pane's bindings live in. */
export function paneScopeName(paneId: number): string {
  return `local:${paneId}`
}

export interface PaneKeybindingScope {
  /** Scope name to pass to `registry.register({ scope, ... })`. */
  scope: string
  /** Prefix all binding ids of this pane must start with. */
  idPrefix: string
  /** Unregister this pane's bindings. Activation is engine-owned. Idempotent. */
  close: () => void
}

/** Prepare a pane-private binding scope on the host's keybinding engine. */
export function registerPaneKeybindingScope(engine: KeybindingEngine, paneId: number): PaneKeybindingScope {
  const scope = paneScopeName(paneId)
  const idPrefix = `${scope}:`
  // Drop bindings a previous pane with the same id may have leaked.
  engine.registry.unregisterByPrefix(idPrefix)
  let closed = false
  return {
    scope,
    idPrefix,
    close: () => {
      if (closed) return
      closed = true
      engine.registry.unregisterByPrefix(idPrefix)
    },
  }
}
