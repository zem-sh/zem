import type { Pane } from '@/store/layout-store'
import { useLayoutStore } from '@/store/layout-store'

export type PaneRect = { left: number; top: number; width: number; height: number; isLastInColumn: boolean }

export type PaneTheme = {
  activePaneOpacity: number
  inactivePaneOpacity: number
  borderSize: number
  activeBorderColor: string
  inactiveBorderColor: string
  paneBackgroundColor: string
}

export type DragInfo = {
  dragState: ReturnType<typeof useLayoutStore.getState>['dragState']
  dragTarget: ReturnType<typeof useLayoutStore.getState>['dragTarget']
  paneResizeDrag: ReturnType<typeof useLayoutStore.getState>['paneResizeDrag']
  columnResizeDrag: ReturnType<typeof useLayoutStore.getState>['columnResizeDrag']
}

export function getColumnPanes(panes: Pane[], columnId: string): Pane[] {
  return panes
    .filter(p => p.columnId === columnId)
    .sort((a, b) => a.rowIndex - b.rowIndex)
}

export function computePaneLayout(
  columns: { id: string; width: number }[],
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
