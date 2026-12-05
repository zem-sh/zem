import { useEffect } from 'react'

/**
 * Make DOM focus follow app-level pane focus.
 *
 * Pane focus has two layers: the layout store's `focusedPaneId` (what the
 * keybinding engine and pane chrome use) and the browser's
 * `document.activeElement` (what CodeMirror, terminals and inputs use).
 * Clicking a pane keeps them in sync naturally, but switching panes via a
 * keybinding only updates the store — the editor in the *previous* pane keeps
 * document focus and swallows every key (e.g. CodeMirror's vim j/k moving the
 * cursor in an unfocused notes pane).
 *
 * After each focus change, if document focus sits outside the newly focused
 * pane, move it to the pane's container (`tabIndex={-1}` in PaneItem). Focus
 * is never stolen on mount or from dialogs/popovers: the effect only acts when
 * activeElement is inside some *other* pane.
 */
export function useDomPaneFocusSync(focusedPaneId: number | null | undefined) {
  useEffect(() => {
    if (focusedPaneId == null) return
    // `data-pane-tile-id` is unique to the tiling tile — sidebar entries also
    // carry `data-pane-id`, and document order would match those first.
    const el = document.querySelector<HTMLElement>(`[data-pane-tile-id="${focusedPaneId}"]`)
    if (!el) return
    const active = document.activeElement as HTMLElement | null
    if (!active || active === document.body) return
    if (el.contains(active)) return
    // Only act when focus is stuck in a different pane, not in app chrome
    // (dialogs, palette, sidebar) where moving it would break that UI.
    if (!active.closest('[data-pane-id]')) return
    el.focus({ preventScroll: true })
  }, [focusedPaneId])
}
