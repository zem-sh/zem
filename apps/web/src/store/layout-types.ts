// ─── Layout Store Types ───────────────────────────────────────────────────────
// Centralized type definitions for the layout domain.

export type PaneKind = string

export interface Column {
  id: string
  width: number
}

export interface Pane {
  id: number
  title: string
  kind: PaneKind
  icon?: string | null
  cwd?: string
  extra?: Record<string, unknown>
  columnId: string
  rowIndex: number
  height: number
}

export interface Tab {
  id: number
  name: string
  columns: Column[]
  panes: Pane[]
}

export interface Project {
  id: number
  name: string
  customName: boolean
  tabs: Tab[]
  focusedTabId?: number | null
  focusedPaneId?: number | null
  activeEnvironmentId?: number | null
}

export type DropZone = 'top' | 'bottom' | 'left' | 'right'

export interface PaneDragTarget {
  wsIdx: number
  columnId: string
  rowIdx: number
  zone: DropZone
}

export interface DragState {
  wsIdx: number
  paneId: number
}

export interface PaneResizeDrag {
  wsIdx: number
  paneId: number
  columnId: string
  startY: number
  startHeights: number[]
}

export interface ColumnResizeDrag {
  wsIdx: number
  columnId: string
  startX: number
  startWidth: number
}

export interface OverviewSelection {
  wsIdx: number
  columnId: string
  rowIdx: number
}
