/**
 * Host → pane notification that a tile's layout spring finished.
 *
 * The host animates tile resizes with a FLIP transform: the tile's box snaps
 * to its final size and the visual difference is a `scale()` on the tile. A
 * pane's `ResizeObserver` therefore fires once, mid-spring, and anything that
 * measures its own box with `getBoundingClientRect()` reads the transformed
 * (still old) size. Nothing fires again when the transform is removed, because
 * a transform is not a layout change.
 *
 * Panes that size a surface from their own box — a terminal canvas, a canvas
 * chart — subscribe here and re-measure once the spring has settled.
 */

/** Window event the host dispatches when a tile's layout spring ends. */
export const PANE_LAYOUT_SETTLED_EVENT = 'pane:layout-settled'

export interface PaneLayoutSettledDetail {
  /** The tile element whose spring settled or was snapped to its layout box. */
  tile: HTMLElement
}

/**
 * Run `onSettled` whenever the tile containing `target` finishes a layout
 * spring. Returns the unsubscribe function.
 */
export function onPaneLayoutSettled(target: HTMLElement, onSettled: () => void): () => void {
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<PaneLayoutSettledDetail>).detail
    if (!detail?.tile || !detail.tile.contains(target)) return
    onSettled()
  }
  window.addEventListener(PANE_LAYOUT_SETTLED_EVENT, listener)
  return () => window.removeEventListener(PANE_LAYOUT_SETTLED_EVENT, listener)
}
