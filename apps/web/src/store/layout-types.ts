// ─── Layout Store Types ───────────────────────────────────────────────────────
// Centralized type definitions for the layout domain.
//
// Column ids are server-assigned integers (from the `columns` table); panes
// reference their column via `columnId`. The layout is server-authoritative:
// every mutation goes through the layout API and returns a fresh snapshot.

import type { PaneLayoutState } from '@/lib/api/types'

export type PaneKind = string

export type ColumnDisplay = 'normal' | 'tabbed'
export type PinEdge = 'left' | 'right'

export interface Column {
  id: number
  width: number
  display?: ColumnDisplay
  pin?: PinEdge | null
  maximized?: boolean
  restoreWidth?: number | null
  activePaneId?: number | null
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
  /** The pane's own status (idle, running, working, blocked, done, error…). */
  status?: string
  /** Engine-owned state: minimized flag and floating rect. */
  layoutState?: PaneLayoutState
}

export interface Tab {
  id: number
  name: string
  columns: Column[]
  panes: Pane[]
  /** Engine that owns this tab's document (`tiling`, `floating`, or `addon:name`). */
  layoutType?: string
  /** Opaque engine document from the last snapshot. */
  document?: unknown
  /** The pane this tab had focused last; restored when the tab is selected. */
  focusedPaneId?: number | null
  /** Revision of the last layout snapshot applied to this tab. Older
   *  snapshots are dropped instead of overwriting newer state. */
  revision?: number
}

export interface Session {
  id: number
  name: string
  customName: boolean
  tabs: Tab[]
  focusedTabId?: number | null
  focusedPaneId?: number | null
  activeEnvironmentId?: number | null
  /** Layout engine new tabs in this session start on; `null` inherits the server default. */
  defaultLayoutType?: string | null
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
