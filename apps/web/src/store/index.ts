// ─── Layout Store ─────────────────────────────────────────────────────────────
export { useLayoutStore, getActiveColumns, getActivePanes } from './layout-store'
export type { PaneKind, Column, Pane, Tab, Session, DropZone, PaneDragTarget, DragState, PaneResizeDrag, ColumnResizeDrag, OverviewSelection } from './layout-store'

// ─── Connection Store ────────────────────────────────────────────────────────
export { useConnectionStore, loadFocus, loadFocusIntoStore, setupAutoSave, saveFocus, loadAppearanceFromConfig } from './connection-store'
export type { ServerConfig, FocusData } from './connection-store'

// ─── Settings Store ──────────────────────────────────────────────────────────
export { useSettingsStore } from './settings-store'

// ─── Theme Store ─────────────────────────────────────────────────────────────
export { useThemeStore } from './theme-store'

// ─── Command Palette Store ───────────────────────────────────────────────────
export { useCommandPaletteStore } from './command-palette-store'

// ─── Context Menu Store ──────────────────────────────────────────────────────
export { useContextMenuStore } from './context-menu-store'

// ─── Dialog Store ────────────────────────────────────────────────────────────
export { useDialogStore } from './dialog-store'

// ─── Status Bar Store ────────────────────────────────────────────────────────
export { useStatusBarStore } from './status-bar-store'

// ─── Addon UI Store ──────────────────────────────────────────────────────────
export { useAddonStatusStore } from './addon-status-store'

// ─── Presence Store ──────────────────────────────────────────────────────────
export { usePresenceStore } from './presence-store'
export type { PresenceUser } from './presence-store'
