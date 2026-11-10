// ─── Layout Store Types ───────────────────────────────────────────────────────
// Centralized type definitions for the layout domain.
//
// Column ids are server-assigned integers (from the `columns` table); panes
// reference their column via `columnId`. The layout is server-authoritative:
// every mutation goes through the layout API and returns a fresh snapshot.

export type PaneKind = string

export interface Column {
  id: number
  width: number
}

export interface Pane {
  id: number
  tabId: number
  title: string
  kind: PaneKind
  icon?: string | null
  cwd?: string
  extra?: Record<string, unknown>
  columnId: number
  rowIndex: number
  height: number
}

export interface Tab {
  id: number
  name: string
  columns: Column[]
  panes: Pane[]
  /** The pane this tab had focused last; restored when the tab is selected. */
  focusedPaneId?: number | null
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
  columnId: number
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
  columnId: number
  startY: number
  startHeights: number[]
}

export interface ColumnResizeDrag {
  wsIdx: number
  columnId: number
  startX: number
  startWidth: number
}

export interface OverviewSelection {
  wsIdx: number
  columnId: number
  rowIdx: number
}
