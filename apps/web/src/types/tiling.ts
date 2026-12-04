import type { DragState, DropZone, Pane, PaneDragTarget } from '@/store/layout-store'

export type PaneRect = { left: number; top: number; width: number; height: number; isLastInColumn: boolean }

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
 * `showIndicators` draws the top/bottom strips (the pane shares the target
 * column); `dropZone` is the active zone on this exact pane, or null. Both are
 * primitives, so a memoized tile only re-renders when its own state changes.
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

export function computePaneLayout(
  columns: { id: number; width: number }[],
  panes: Pane[],
): Map<number, PaneRect> {
  const layout = new Map<number, PaneRect>()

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
