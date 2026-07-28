// ─── Utilities ────────────────────────────────────────────────────────────────
export { cn } from './utils'

// ─── API ──────────────────────────────────────────────────────────────────────
export * from './api'

// ─── Queries ──────────────────────────────────────────────────────────────────
export {
  useEventsWatcher,
  setQueryClient,
  invalidateQueries,
  useProjects,
  useProjectsTree,
  createProject,
  updateProject,
  deleteProject,
  createPane,
  deletePane,
  updatePane,
  updateTab,
  queryKeys,
} from './queries'
export type { TreePane, TreeTile, TreeTab, TreeProject } from './queries'

// ─── Platform ─────────────────────────────────────────────────────────────────
export * from './platform'

// ─── Config ───────────────────────────────────────────────────────────────────
export * from './config'

// ─── Theme ────────────────────────────────────────────────────────────────────
export { getThemeColors } from './theme'

// ─── Shortcuts ────────────────────────────────────────────────────────────────
export { registerGlobalActions, globalShortcuts, getShortcutsByGroup } from './shortcuts'

// ─── Keybindings ──────────────────────────────────────────────────────────────
export { keybindings } from './keybindings'

// ─── Nerd Icons ───────────────────────────────────────────────────────────────
export { nerdIconMap, nerdIconCategories, nerdIconKeys } from './nerd-icons'

// ─── Pane Icons ───────────────────────────────────────────────────────────────
export * from './pane-icons'

// ─── Dialogs ──────────────────────────────────────────────────────────────────
export { confirmDialog } from './confirm-dialog'
export { textEditDialog } from './text-edit-dialog'

// ─── Slot ─────────────────────────────────────────────────────────────────────
export { Slot } from './slot'

// ─── Ease ─────────────────────────────────────────────────────────────────────
export * from './ease'

// ─── Compose Refs ─────────────────────────────────────────────────────────────
export { composeRefs } from './compose-refs'

// ─── Dotmatrix ────────────────────────────────────────────────────────────────
export * from './dotmatrix-core'
export * from './dotmatrix-hooks'
