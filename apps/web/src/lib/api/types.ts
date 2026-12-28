// ─── Domain Types ─────────────────────────────────────────────────────────────

export interface CreatePaneArgs {
  tab_id: number
  kind: string
  name: string
  /** JSON-serializable launch/state payload passed to the pane on mount. */
  extra?: string
  cwd?: string
  icon?: string
  description?: string
  /** The new pane's column width (defaults to 0.5 server-side). */
  width?: number
  /** When set, the new column is inserted to the right of this pane's column. */
  afterPaneId?: number
  /** Engine placement hint. */
  hint?: Record<string, unknown>
}

/** A floating pane's rectangle, in fractions (0..1) of the tab's viewport. */
export interface FloatRect {
  x: number
  y: number
  w: number
  h: number
  /** Stacking order; higher is on top. */
  z: number
}

/** Host-owned flags plus tiling overlay fields derived from the tab document. */
export interface PaneLayoutState {
  /** Hidden: out of the layout, parked in the tab bar until it is restored. */
  minimized?: boolean
  /** Present when the pane is detached from the column grid, or when the tab
   *  uses the floating desktop engine. */
  float?: FloatRect | null
  /** Where the pane came from, so docking restores its slot. */
  dock?: {
    column_id: number
    row_idx: number
    column_position?: number | null
    column_width?: number | null
  } | null
}

export interface Pane {
  id: number
  tab_id: number
  kind: string
  name: string
  icon: string | null
  /** Effective display name, resolved server-side (manual name → addon-set temp name). */
  resolved_name: string | null
  /** Effective display icon, resolved server-side (manual icon → addon-set temp icon). */
  resolved_icon: string | null
  description: string | null
  cwd: string | null
  status: string
  extra: any
  /** Host-owned layout flags (`{ minimized: true }`). */
  layout_state?: PaneLayoutState
  collection: string | null
  collections: string[]
  pinned: boolean
  created_at: string
  updated_at: string
}

export interface PaneMeta {
  id: number
  tab_id: number
  kind: string
  name: string
  icon: string | null
  /** Effective display name, resolved server-side (manual name → addon-set temp name). */
  resolved_name: string | null
  /** Effective display icon, resolved server-side (manual icon → addon-set temp icon). */
  resolved_icon: string | null
  description: string | null
  cwd: string | null
  status: string
  extra: any
  /** Host-owned layout flags (`{ minimized: true }`). */
  layout_state?: PaneLayoutState
  collection: string | null
  collections: string[]
  pinned: boolean
  created_at: string
  updated_at: string
}

export interface Session {
  id: number
  name: string
  cwd: string | null
  base_directory: string | null
  /** The effective working directory, resolved server-side (manual cwd → auto → base directories). */
  resolved_cwd: string | null
  icon: string | null
  /** Sidebar background color (may include alpha). `null`/`"transparent"` = none. */
  color: string | null
  position: number
  pinned: boolean
  active_environment_id: number | null
  /** The tab this session had focused last. */
  focused_tab_id: number | null
  /** Layout engine new tabs in this session start on; `null` inherits the server default. */
  default_layout_type: string | null
  created_at: string
  updated_at: string
}

export interface Tab {
  id: number
  session_id: number
  name: string
  icon: string | null
  /** Optional per-tab working directory (e.g. a worktree tab). */
  cwd?: string | null
  position: number
  pinned: boolean
  layout_type: string
  layout_document?: unknown
  layout_revision?: number
  /** The pane this tab had focused last. */
  focused_pane_id: number | null
  created_at: string
  updated_at: string
}

// ─── Layout ──────────────────────────────────────────────────────────────────

export interface LayoutPresentation {
  order: number[]
  hidden: number[]
}

/** A tab's complete layout state as returned by the layout API. */
export interface LayoutSnapshot {
  tab_id: number
  layout_type: string
  /** The tab's layout revision. Every layout write bumps it, so a snapshot
   *  with a lower revision than the one already applied is stale. */
  revision: number
  document: unknown
  presentation: LayoutPresentation
  panes: PaneMeta[]
  focused_pane_id: number | null
}

/** The compact authoritative result of a focus-only layout update. */
export interface LayoutFocusUpdate {
  tab_id: number
  pane_id: number
  revision: number
}


export type TaskSchedule =
  | { type: 'manual' }
  | { type: 'once'; run_at: string }
  | { type: 'interval'; every_seconds: number; next_run_at: string }

export type TaskOperationKind = 'query' | 'mutation'
export type TaskOperationScope = 'server' | 'session'
export type TaskExecutor =
  | { type: 'script' }
  | {
      type: 'addon_operation'
      addon_id: string
      operation: string
      kind: TaskOperationKind
      scope: TaskOperationScope
      params?: string
    }

export interface Task {
  name: string
  script: string
  executor?: TaskExecutor
  description: string
  depends: string[]
  status: string
  last_exit_code: number | null
  last_output: string
  last_run_at: string | null
  last_run_by: string
  allowed_runners: string[]
  schedule: TaskSchedule
}

export interface TaskMeta {
  name: string
  script: string
  executor?: TaskExecutor
  description: string
  depends: string[]
  status: string
  last_exit_code: number | null
  last_run_at: string | null
  last_run_by: string
  allowed_runners: string[]
  schedule: TaskSchedule
}

export interface TaskRun {
  id: number
  session_id: number
  task_name: string
  status: string
  exit_code: number | null
  output: string
  started_at: string
  finished_at: string | null
  duration_secs: number | null
  run_by: string
}

export interface Variable {
  key: string
  value: string
  environment: string
  created_at: string
  updated_at: string
}

export interface Environment {
  id: number
  session_id: number
  name: string
  created_at: string
  updated_at: string
}

export interface Notification {
  id: number
  title: string
  body: string
  level: string
  source: string
  scope_type: string
  scope_id: number | null
  for_user: string[] | null
  read_by: Record<string, boolean> | null
  silent: boolean
  action: string | null
  created_at: string
}

/** A launch variant declared by an addon for one of its panes. */
export interface AddonPaneVariant {
  id: string
  title: string
  icon: string
  description: string
  /** Launch parameters stored as `extra.launch` on the created pane. */
  params: Record<string, unknown>
}

/** A pane an addon provides, addressed by its qualified id. */
export interface AddonPaneRef {
  /** `<addon id>:<pane name>`, e.g. `sh.zem.base:terminal`. */
  id: string
  /** The pane name, unique within its addon. */
  name: string
  /** Launch variants offered beside the pane in creation menus and the palette. */
  variants?: AddonPaneVariant[]
}

export interface AddonMeta {
  id: string
  name: string
  version: string
  description: string
  author: string
  /** Source repository declared in the addon manifest (e.g. a github.com URL). */
  repository?: string
  panes: AddonPaneRef[]
  /** The addon the server treats as built-in core; cannot be removed. */
  is_core: boolean
  /** Install source; absent for builtin (core) addons. */
  source?: string
  source_url?: string
}

export interface AddonInfo {
  id: string
  name: string
  version: string
  description: string
  author: string
  source?: string
  source_url?: string
  installed_at?: string
  updated_at?: string
}

export interface AddonReloadFailure {
  /** Directory the failed addon was read from. */
  path: string
  error: string
}

/** Result of reconciling the running addons with the addon directory. */
export interface AddonReloadReport {
  /** Already-loaded addons restarted from changed on-disk files. */
  reloaded: string[]
  /** Addons found on disk that were not loaded before. */
  added: string[]
  /** Addons left running because their files did not change. */
  unchanged: string[]
  /** Addons unloaded because their directory disappeared. */
  removed: string[]
  /** Directories that could not be started; any running version is kept. */
  failed: AddonReloadFailure[]
}

export type AddonOperationTarget =
  | { scope: 'server' }
  | { scope: 'session'; session_id: number }
  | { scope: 'pane'; pane: string; pane_id?: number }

export type AddonOperationParamType =
  | 'string'
  | 'textarea'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'select'
  | 'path'

export interface AddonOperationParamChoice {
  value: string
  label: string
}

export interface AddonOperationParam {
  name: string
  type: AddonOperationParamType
  title: string
  description: string
  required: boolean
  default: string
  placeholder: string
  choices: AddonOperationParamChoice[]
}

export interface AddonManifest {
  id: string
  name: string
  version: string
  description: string
  author: string
  operations: Array<{
    name: string
    kind: 'query' | 'mutation'
    description: string
    scope: 'server' | 'session' | 'pane'
    pane?: string
    requires_instance?: boolean
    title: string
    icon: string
    params?: AddonOperationParam[]
  }>
  collections: any[]
  panes: AddonPaneRef[]
  events: any[]
  statuses: AddonStatus[]
  config: AddonConfigField[]
}

export interface AddonStatus {
  id: string
  location: string
  requires_write: boolean
  executable: boolean
  view: Array<{ type: string; value: string; color: string; data?: { pane_id?: number; title?: string } | null }>
  options_json: string
  badge?: { value: string; color: string }
  ui_action?: { type?: 'click' | 'select'; command?: string; current_value?: string; options?: Array<{ value: string; label: string }> }
}

export interface AddonConfigField {
  name: string
  label: string
  type: string
  default: string
  description: string
  /** Qualified pane id this setting is scoped to; absent/empty means addon-level. */
  pane?: string
  /** Accordion section title; absent/empty means General. */
  section?: string
  /** Optional labelled group inside the section (e.g. one coding agent). */
  group?: string
  choices: Array<{ value: string; label: string }>
}

export interface RunTaskResponse {
  exit_code: number
  output: string
  run_id: number
}

export type EnvVar = Variable

export interface Collection {
  id: string
  name: string
  managed_by: 'user' | 'addon'
  addon_id: string | null
  enabled: boolean
  is_global: boolean
  rule_count: number
}

export interface CollectionRule {
  id?: number
  collection_id?: string
  addon_id: string
  addon_name?: string
  match_key: string
  match_value: string
  priority?: number
}

export interface CollectionOverride {
  collection_id: string
  enabled: boolean
}

export interface StatusPosition {
  addon_id: string
  item_type: 'status'
  item_id: string
  title: string
  icon: string
  description: string
  location: 'statusbar-left' | 'statusbar-right' | 'disabled'
  sort_order: number
}

export interface AddonMetaBody {
  id: string
  name: string
  version: string
  description: string
  author: string
}

export interface StatusPositionGroup {
  addon: AddonMetaBody
  statuses: StatusPosition[]
}

export interface EffectiveStatusPosition {
  addon_id: string
  item_id: string
  item_type: 'status'
  title: string
  icon: string
  description: string
  location: 'statusbar-left' | 'statusbar-right' | 'disabled'
  sort_order: number
  is_global: boolean
}

export interface EffectiveStatusPositionGroup {
  addon: AddonMetaBody
  statuses: EffectiveStatusPosition[]
}

export interface AdminUser {
  uuid: string
  username: string
  role: string
}

// ── Access / connection credentials ────────────────────────────────────────

/** A paired device. The token itself is only ever shown at creation. */
export interface AccessDevice {
  id: string
  user_uuid: string
  username?: string
  label: string
  hint: string
  created_at: string
  last_used_at?: string
  expires_at?: string
  revoked_at?: string
}

export interface AccessPairingCode {
  id: string
  user_uuid: string
  username?: string
  created_by: string
  note: string
  created_at: string
  expires_at: string
  used_at?: string
  active: boolean
}

/** A tailnet login, approved or waiting for approval. */
export interface AccessTailnetIdentity {
  login: string
  user_uuid?: string
  username?: string
  display_name: string
  allowed: boolean
  added_at: string
  last_seen_at?: string
}

export interface AccessRemoteStatus {
  installed: boolean
  connected: boolean
  https_enabled: boolean
  tailnet?: string
  device_name?: string
  dns_name?: string
  serve_url?: string
  error?: string
}

export interface Event {
  event_type: string
  payload: string
  timestamp: number
}

// ─── Coded addon errors ──────────────────────────────────────────────
//
// `code` is host-owned (1-9) or authored by the addon (>= 100). Clients should
// switch on `code` rather than parse `message` text.
export const ERR_ADDON_INVALID_PAYLOAD = 5
export const ERR_ADDON_PROCESS_DEAD = 7
export const ERR_ADDON_PERMISSION_DENIED = 9
export const ERR_ADDON_BASE = 100

export interface AddonError {
  code: number
  message: string
}
