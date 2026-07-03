// Backward-compatible re-exports from the new stores
// This file maintains compatibility with existing imports

export { useLayoutStore as useTilingStore } from './layout-store'
export type { LayoutState as TilingState } from './layout-store'
export { useAppearanceStore } from './appearance-store'

// Re-export all types from layout store
export type {
  PaneKind,
  Column,
  Pane,
  Tab,
  Workspace,
  DropZone,
  PaneDragTarget,
  DragState,
  PaneResizeDrag,
  ColumnResizeDrag,
} from './layout-store'

// Re-export helpers from layout store
export {
  newColumnId,
  getActiveColumns,
  getActivePanes,
  makePane,
} from './layout-store'

// Re-export getColumnPanes from types/tiling (canonical location)
export { getColumnPanes } from '@/types/tiling'
