import type { DragState, DropZone, Pane, PaneDragTarget } from '@/store/layout-store'

export type PaneRect = { left: number; top: number; width: number; height: number; isLastInColumn: boolean }

/** A pane detached from the column grid (it carries a floating rect). */
export function isFloating(pane: Pane): boolean {
  return !!pane.layoutState?.float
}

/**
 * A pane the user minimized: out of the layout entirely. It takes no space in
 * the grid and is not drawn as a float — the tab bar parks it instead.
 */
export function isMinimized(pane: Pane): boolean {
  return !!pane.layoutState?.minimized
}

export type PaneTheme = {
  activePaneOpacity: number
  inactivePaneOpacity: number
  borderSize: number
  activeBorderColor: string
  inactiveBorderColor: string
}

export function getColumnPanes(panes: Pane[], columnId: number): Pane[] {
  return panes
    .filter(p => p.columnId === columnId)
    .sort((a, b) => a.rowIndex - b.rowIndex)
}

/**
 * Drop-zone highlight state for one pane while a pane drag is in flight.
 * `showIndicators` draws the four half-pane zone overlays inside this pane
 * (all share the drag target's column); `dropZone` is the active zone on this
 * exact pane, or null. Both are primitives, so a memoized tile only re-renders
 * when its own state changes.
 */
export function paneDropState(
  pane: Pane,
  dragState: DragState | null,
  dragTarget: PaneDragTarget | null,
): { showIndicators: boolean; dropZone: DropZone | null } {
  const showIndicators = dragState !== null && dragTarget?.columnId === pane.columnId
  const dropZone = showIndicators && dragTarget!.rowIdx === pane.rowIndex ? dragTarget!.zone : null
  return { showIndicators, dropZone }
}

/**
 * `singlePaneFullWidth` stretches a tab's only pane over the whole tab: its
 * column width is just a fraction of the tab, so honouring it would leave the
 * rest empty. The stored widths apply again as soon as a second pane exists.
 */
export function computePaneLayout(
  columns: { id: number; width: number }[],
  panes: Pane[],
  singlePaneFullWidth = false,
): Map<number, PaneRect> {
  const layout = new Map<number, PaneRect>()

  if (singlePaneFullWidth && panes.length === 1) {
    layout.set(panes[0]!.id, {
      left: 0,
      top: 0,
      width: 100,
      height: 100,
      isLastInColumn: true,
    })
    return layout
  }

  let xOffset = 0
  for (const col of columns) {
    const colPanes = getColumnPanes(panes, col.id)
    const totalH = colPanes.reduce((s, p) => s + p.height, 0) || 1
    let yOffset = 0

    colPanes.forEach((pane, ri) => {
      const hPct = (pane.height / totalH) * 100
      layout.set(pane.id, {
        left: xOffset,
        top: yOffset,
        width: col.width * 100,
        height: hPct,
        isLastInColumn: ri === colPanes.length - 1,
      })
      yOffset += hPct
    })
    xOffset += col.width * 100
  }
  return layout
}
