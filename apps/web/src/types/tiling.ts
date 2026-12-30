import type { DragState, Pane, PaneDragTarget } from '@/store/layout-store'
import type { Column, PinEdge } from '@/store/layout-types'

export type PaneRect = {
  left: number
  top: number
  width: number
  height: number
  isLastInColumn: boolean
  pinned?: PinEdge | null
  hidden?: boolean
}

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
}

export type PaneInsets = {
  top: number
  right: number
  bottom: number
  left: number
}

export type TilingSpacing = {
  gaps: number
  outerTop: number
  outerRight: number
  outerBottom: number
  outerLeft: number
}

/** Padding between tiled panes. Horizontal outer gaps sit at the ends of the strip, so they scroll away with the columns. Vertical outer gaps inset the tab. */
export function paneSpacingInsets(
  columns: Column[],
  pane: Pane,
  pos: PaneRect,
  spacing: TilingSpacing,
): PaneInsets {
  const order = visualColumnOrder(columns)
  const colIndex = order.findIndex(c => c.id === pane.columnId)
  const column = columns.find(c => c.id === pane.columnId)
  const tabbed = column?.display === 'tabbed'
  const lastInColumn = tabbed || pos.isLastInColumn
  const firstInColumn = pane.rowIndex === 0
  const half = spacing.gaps / 2
  // Split each inner gap between the two panes it separates. Charging the whole
  // gap to the leading column/row made that pane narrower/shorter than its
  // neighbour, so equal columns looked unevenly spaced.
  return {
    top: firstInColumn ? 0 : half,
    bottom: lastInColumn ? 0 : half,
    left: colIndex <= 0 ? 0 : half,
    right: colIndex === -1 || colIndex === order.length - 1 ? 0 : half,
  }
}

/** Place a docked tile inside the tab. Horizontal outer gaps offset the strip; vertical outer gaps inset it. */
export function insetTileBox(
  pos: Pick<PaneRect, 'left' | 'top' | 'width' | 'height'>,
  spacing: TilingSpacing,
): { left: string; top: string; width: string; height: string } {
  const x = spacing.outerLeft + spacing.outerRight
  const y = spacing.outerTop + spacing.outerBottom
  return {
    left: `calc(${spacing.outerLeft}px + (100% - ${x}px) * ${pos.left / 100})`,
    top: `calc(${spacing.outerTop}px + (100% - ${y}px) * ${pos.top / 100})`,
    width: `calc((100% - ${x}px) * ${pos.width / 100})`,
    height: `calc((100% - ${y}px) * ${pos.height / 100})`,
  }
}

/** Horizontal position of a docked chrome piece, matching `insetTileBox`. */
export function insetTileLeft(leftPct: number, spacing: TilingSpacing): string {
  const x = spacing.outerLeft + spacing.outerRight
  return `calc(${spacing.outerLeft}px + (100% - ${x}px) * ${leftPct / 100})`
}

export function getColumnPanes(panes: Pane[], columnId: number): Pane[] {
  return panes
    .filter(p => p.columnId === columnId)
    .sort((a, b) => a.rowIndex - b.rowIndex)
}

/**
 * Drop-zone highlight state for one pane while a pane drag is in flight.
 * `showIndicators` draws the top/bottom half-pane zone overlays inside this
 * pane; `dropZone` is the active zone on this exact pane, or null. Left/right
 * drops insert a column beside the target, so they are highlighted for the
 * whole column by the layout instead of per pane. Both are primitives, so a
 * memoized tile only re-renders when its own state changes.
 */
export function paneDropState(
  pane: Pane,
  dragState: DragState | null,
  dragTarget: PaneDragTarget | null,
): { showIndicators: boolean; dropZone: 'top' | 'bottom' | null } {
  if (dragState === null || dragTarget === null) return { showIndicators: false, dropZone: null }
  if (dragTarget.columnId !== pane.columnId || dragTarget.rowIdx !== pane.rowIndex) {
    return { showIndicators: false, dropZone: null }
  }
  if (dragTarget.zone !== 'top' && dragTarget.zone !== 'bottom') {
    return { showIndicators: false, dropZone: null }
  }
  return { showIndicators: true, dropZone: dragTarget.zone }
}

export function pinnedColumns(columns: Column[]): { left: Column | null; right: Column | null; strip: Column[] } {
  const left = columns.find(c => c.pin === 'left') ?? null
  const right = columns.find(c => c.pin === 'right') ?? null
  const strip = columns.filter(c => c.pin !== 'left' && c.pin !== 'right')
  return { left, right, strip }
}

/** Left pin, then the scrolling strip, then the right pin. */
export function visualColumnOrder(columns: Column[]): Column[] {
  const { left, right, strip } = pinnedColumns(columns)
  return [...(left ? [left] : []), ...strip, ...(right ? [right] : [])]
}

/** Widest a pinned column may be: half the tab, or a third when both edges are pinned. */
export function pinMaxWidth(bothPinned: boolean): number {
  return bothPinned ? 1 / 3 : 0.5
}

/** Displayed pin width: half the tab alone, a third when both edges are pinned. */
export function pinDisplayWidth(column: Column, bothPinned: boolean): number {
  return Math.min(column.width, pinMaxWidth(bothPinned))
}

export function visibleTabPaneId(column: Column, colPanes: Pane[], focusedPaneId?: number | null): number | undefined {
  if (focusedPaneId && colPanes.some(p => p.id === focusedPaneId)) return focusedPaneId
  if (column.activePaneId && colPanes.some(p => p.id === column.activePaneId)) return column.activePaneId
  return colPanes[0]?.id
}

/** Pane to focus when landing on a column: the visible tab, or the remembered row. */
export function paneToFocusInColumn(
  panes: Pane[],
  column: Column,
  rowIndex: number,
  focusedPaneId?: number | null,
): Pane | undefined {
  const colPanes = getColumnPanes(panes, column.id)
  if (colPanes.length === 0) return undefined
  if (column.display === 'tabbed') {
    const id = visibleTabPaneId(column, colPanes, focusedPaneId)
    return colPanes.find(p => p.id === id) ?? colPanes[0]
  }
  return colPanes[Math.min(rowIndex, colPanes.length - 1)]
}

function layoutColumnPanes(
  layout: Map<number, PaneRect>,
  column: Column,
  colPanes: Pane[],
  left: number,
  width: number,
  focusedPaneId: number | null | undefined,
  pinned: PinEdge | null,
) {
  if (colPanes.length === 0) return
  if (column.display === 'tabbed') {
    const visibleId = visibleTabPaneId(column, colPanes, focusedPaneId)
    for (const pane of colPanes) {
      layout.set(pane.id, {
        left,
        top: 0,
        width,
        height: 100,
        isLastInColumn: true,
        pinned,
        hidden: pane.id !== visibleId,
      })
    }
    return
  }

  const totalH = colPanes.reduce((s, p) => s + p.height, 0) || 1
  let yOffset = 0
  colPanes.forEach((pane, ri) => {
    const hPct = (pane.height / totalH) * 100
    layout.set(pane.id, {
      left,
      top: yOffset,
      width,
      height: hPct,
      isLastInColumn: ri === colPanes.length - 1,
      pinned,
    })
    yOffset += hPct
  })
}

/**
 * `singlePaneFullWidth` stretches a tab's only pane over the whole tab: its
 * column width is just a fraction of the tab, so honouring it would leave the
 * rest empty. The stored widths apply again as soon as a second pane exists.
 *
 * Pinned columns sit on the viewport edges. Strip columns keep their stored
 * widths and scroll in the space that remains. A column wider than that space
 * fills the remaining room.
 */
export function computePaneLayout(
  columns: Column[],
  panes: Pane[],
  singlePaneFullWidth = false,
  focusedPaneId?: number | null,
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

  const { left, right, strip } = pinnedColumns(columns)
  const bothPinned = !!left && !!right
  const leftW = left ? pinDisplayWidth(left, bothPinned) : 0
  const rightW = right ? pinDisplayWidth(right, bothPinned) : 0
  const stripRoom = Math.max(0, (1 - leftW - rightW) * 100)

  if (left) {
    layoutColumnPanes(layout, left, getColumnPanes(panes, left.id), 0, leftW * 100, focusedPaneId, 'left')
  }

  let xOffset = leftW * 100
  for (const col of strip) {
    const width = Math.min(col.width * 100, stripRoom || col.width * 100)
    layoutColumnPanes(
      layout,
      col,
      getColumnPanes(panes, col.id),
      xOffset,
      width,
      focusedPaneId,
      null,
    )
    xOffset += width
  }

  if (right) {
    layoutColumnPanes(
      layout,
      right,
      getColumnPanes(panes, right.id),
      (1 - rightW) * 100,
      rightW * 100,
      focusedPaneId,
      'right',
    )
  }
  return layout
}

/** Insets the strip leaves for pinned columns, as fractions of the tab. */
export function pinInsets(columns: Column[]): { left: number; right: number } {
  const pins = pinnedColumns(columns)
  const bothPinned = !!pins.left && !!pins.right
  return {
    left: pins.left ? pinDisplayWidth(pins.left, bothPinned) : 0,
    right: pins.right ? pinDisplayWidth(pins.right, bothPinned) : 0,
  }
}

/** Max width a column may take, honouring pin limits. */
export function columnMaxWidth(columns: Column[], column: Column): number {
  if (!column.pin) return 1
  const pins = pinnedColumns(columns)
  return pinMaxWidth(!!pins.left && !!pins.right)
}
