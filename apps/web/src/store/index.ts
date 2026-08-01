// ─── Layout Store ─────────────────────────────────────────────────────────────
export { useLayoutStore, getActiveColumns, getActivePanes, newColumnId, makePane } from './layout-store'
export type { PaneKind, Column, Pane, Tab, Project, DropZone, PaneDragTarget, DragState, PaneResizeDrag, ColumnResizeDrag, OverviewSelection } from './layout-store'

// ─── Connection Store ────────────────────────────────────────────────────────
export { useConnectionStore, loadWorkspace, loadWorkspaceIntoStore, setupAutoSave, saveWorkspace, deleteWorkspace, loadAppearanceFromConfig } from './connection-store'
export type { ServerConfig, ActiveWorkspace, WorkspaceData } from './connection-store'

// ─── Settings Store ──────────────────────────────────────────────────────────
export { useSettingsStore } from './settings-store'

// ─── Theme Store ─────────────────────────────────────────────────────────────
export { useThemeVariantStore } from './theme-store'

// ─── Command Palette Store ───────────────────────────────────────────────────
export { useCommandPaletteStore } from './command-palette-store'

// ─── Context Menu Store ──────────────────────────────────────────────────────
export { useContextMenuStore } from './context-menu-store'

// ─── Dialog Store ────────────────────────────────────────────────────────────
export { useDialogStore } from './dialog-store'

// ─── Status Bar Store ────────────────────────────────────────────────────────
export { useStatusBarStore } from './status-bar-store'

// ─── Loader Store ────────────────────────────────────────────────────────────
export { useLoaderStore } from './loader-store'

// ─── Addon UI Store ──────────────────────────────────────────────────────────
export { useActionStore } from './action-store'

// ─── Presence Store ──────────────────────────────────────────────────────────
export { usePresenceStore } from './presence-store'
export type { PresenceUser } from './presence-store'
