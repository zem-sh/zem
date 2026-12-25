import { create } from 'zustand'
import type { FloatRect } from '@/lib/api'

/**
 * In-flight geometry for an interactive drag, held outside the layout store.
 *
 * A resize or float drag previews new geometry on every animation frame. If
 * those frames wrote into `useLayoutStore`, every component subscribed to
 * `sessions` (the app shell, tab bar, status bar, sidebar, other tabs) would
 * re-render per pointer frame even though the geometry only concerns the tile
 * being dragged. Only the tiling grid reads this store, so a drag touches the
 * dragged tile and its tab, and nothing else.
 *
 * Previews are local-only. The authoritative layout store catches up when the
 * drag commits and the server snapshot is applied; the preview is cleared only
 * once that snapshot has landed (or failed), so the tile never snaps back to
 * the old geometry while the request is in flight.
 */

export interface PaneHeightsPreview {
  paneId: number
  height: number
  neighborId: number
  neighborHeight: number
}

export interface ColumnWidthPreview {
  columnId: number
  width: number
}

export interface FloatRectPreview {
  paneId: number
  rect: FloatRect
}

interface TilingPreviewState {
  paneHeights: PaneHeightsPreview | null
  columnWidth: ColumnWidthPreview | null
  floatRect: FloatRectPreview | null
  setPaneHeights: (preview: PaneHeightsPreview | null) => void
  setColumnWidth: (preview: ColumnWidthPreview | null) => void
  setFloatRect: (preview: FloatRectPreview | null) => void
  /** Drop the pane-height preview once the committed snapshot landed. */
  settlePaneHeights: (paneId: number) => void
  /** Drop the column-width preview once the committed snapshot landed. */
  settleColumnWidth: (columnId: number) => void
  /** Drop the float-rect preview once the committed snapshot landed. */
  settleFloatRect: (paneId: number) => void
  /** Drop a pane's float preview (used when a drag is torn down). */
  clearFloatRect: (paneId: number) => void
  /** Drop every preview (the grid unmounted mid-drag). */
  clear: () => void
}

function sameHeights(a: PaneHeightsPreview | null, b: PaneHeightsPreview | null): boolean {
  return a === b || (
    !!a && !!b &&
    a.paneId === b.paneId &&
    a.height === b.height &&
    a.neighborId === b.neighborId &&
    a.neighborHeight === b.neighborHeight
  )
}

function sameRect(a: FloatRect, b: FloatRect): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h
}

export const useTilingPreviewStore = create<TilingPreviewState>((set) => ({
  paneHeights: null,
  columnWidth: null,
  floatRect: null,

  setPaneHeights: (preview) => set(s => (sameHeights(s.paneHeights, preview) ? s : { paneHeights: preview })),

  setColumnWidth: (preview) => set(s => {
    const cur = s.columnWidth
    if (cur === preview) return s
    if (cur && preview && cur.columnId === preview.columnId && cur.width === preview.width) return s
    return { columnWidth: preview }
  }),

  setFloatRect: (preview) => set(s => {
    const cur = s.floatRect
    if (cur === preview) return s
    if (cur && preview && cur.paneId === preview.paneId && sameRect(cur.rect, preview.rect)) return s
    return { floatRect: preview }
  }),

  settlePaneHeights: (paneId) => set(s => (
    s.paneHeights && s.paneHeights.paneId === paneId ? { paneHeights: null } : s
  )),

  settleColumnWidth: (columnId) => set(s => (
    s.columnWidth && s.columnWidth.columnId === columnId ? { columnWidth: null } : s
  )),

  settleFloatRect: (paneId) => set(s => (
    s.floatRect && s.floatRect.paneId === paneId ? { floatRect: null } : s
  )),

  clearFloatRect: (paneId) => set(s => (
    s.floatRect && s.floatRect.paneId === paneId ? { floatRect: null } : s
  )),

  clear: () => set(s => (
    s.paneHeights || s.columnWidth || s.floatRect
      ? { paneHeights: null, columnWidth: null, floatRect: null }
      : s
  )),
}))
