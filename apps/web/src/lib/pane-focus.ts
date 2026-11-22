import { useLayoutEffect } from 'react'

/**
 * Overlays (dialogs, the command palette) move DOM focus into themselves, so
 * the pane the user was writing in loses its caret. Panes focus their own DOM
 * targets — a canvas or a hidden textarea, often with `tabindex="-1"` — which
 * an overlay's built-in focus restore refuses to restore, because it only
 * targets tabbable elements. Remember the last element inside a pane that had
 * focus and hand the caret back when the overlay closes.
 */
let lastPaneFocus: HTMLElement | null = null

/** Overlays currently mounted. A dialog opened from a dialog keeps focus. */
let openOverlays = 0

let tracking = false

function onFocusIn(event: FocusEvent) {
  const target = event.target
  if (!(target instanceof HTMLElement)) return
  const pane = target.closest('[data-pane-id]')
  // The sidebar reuses `data-pane-id` for its pane list, but those rows are not
  // typing targets — the caret belongs to the pane itself.
  if (pane && !pane.closest('[data-slot="sidebar"]')) lastPaneFocus = target
}

/** Track pane focus for the lifetime of the app. Idempotent. */
export function installPaneFocusTracking(): void {
  if (tracking) return
  tracking = true
  document.addEventListener('focusin', onFocusIn)
}

function restorePaneFocus(): void {
  const target = lastPaneFocus
  if (!target || !target.isConnected) return
  target.focus({ preventScroll: true })
}

/**
 * Return the caret to the focused pane when the component using this hook
 * unmounts — i.e. when the overlay it belongs to closes.
 */
export function useRestorePaneFocus(): void {
  // Layout effect: the counter must already include an overlay that mounts in
  // the same commit (e.g. a dialog opened from the palette) before the frame
  // scheduled by a closing overlay runs.
  useLayoutEffect(() => {
    openOverlays += 1
    return () => {
      openOverlays -= 1
      // Defer a frame so the overlay's own teardown (and any focus it moves)
      // settles first. Skip when another overlay is still open on top.
      requestAnimationFrame(() => {
        if (openOverlays === 0) restorePaneFocus()
      })
    }
  }, [])
}
