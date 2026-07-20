import { apiFetch, apiPost, apiPut, apiDelete, WsConnection, requestWsToken, decodeJson, encodeJson } from './api-client'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface CreatePaneArgs {
  tab_id: number
  kind: string
  name: string
  cwd?: string
  icon?: string
  description?: string
  width: number
  height: number
  position: number
  column_idx: number
  row_idx: number
  extra?: string
}

export interface Pane {
  id: number
  tab_id: number
  kind: string
  name: string
  icon: string | null
  description: string | null
  cwd: string | null
  status: string
  width: number | null
  height: number | null
  position: number
  column_idx: number
  row_idx: number
  extra: any
  collection: string | null
  created_at: string
  updated_at: string
}

export interface Project {
  id: number
  name: string
  workspace_id: number
  cwd: string | null
  icon: string | null
  position: number
  pinned: boolean
  active_environment_id: number | null
  created_at: string
  updated_at: string
}

export interface Tab {
  id: number
  project_id: number
  name: string
  icon: string | null
  position: number
  pinned: boolean
  created_at: string
  updated_at: string
}

export interface Task {
  name: string
  command: string
  description: string
  depends: string[]
  status: string
  last_exit_code: number | null
  last_output: string
  last_run_at: string | null
  last_run_by: string
  allowed_runners: string[]
}

export interface TaskRun {
  id: number
  project_id: number
  task_name: string
  status: string
  exit_code: number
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
  project_id: number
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
  read: boolean
  created_at: string
}

export interface AddonInfo {
  id: string
  name: string
  version: string
  description: string
  author: string
  source?: string
  source_url?: string
  commands: any[]
  collections: any[]
  panes: string[]
  events: any[]
  statuses: any[]
  config: AddonConfigField[]
}

export interface AddonConfigField {
  name: string
  label: string
  type: string
  default: string
  description: string
  choices: Array<{ value: string; label: string }>
}

export interface RunTaskResponse {
  exit_code: number
  output: string
  run_id: number
}

export type EnvVar = Variable

// ─── Project API ────────────────────────────────────────────────────────────

export const projectApi = {
  list: async (workspaceId?: number) => {
    const params = workspaceId ? `?workspace_id=${workspaceId}` : ''
    const res = await apiFetch<{ data: { items: Project[] } }>(`/api/project${params}`)
    return res.data.items
  },

  create: async (name: string, workspaceId?: number, cwd?: string, icon?: string) => {
    const res = await apiPost<{ data: Project }>('/api/project', { name, workspace_id: workspaceId, cwd, icon })
    return res.data
  },

  update: async (id: number, name?: string, cwd?: string, icon?: string, pinned?: boolean, activeEnvironment?: number) => {
    const res = await apiPut<{ data: Project }>(`/api/project/${id}`, {
      name, cwd, icon, pinned, active_environment_id: activeEnvironment,
    })
    return res.data
  },

  delete: (id: number) =>
    apiDelete(`/api/project/${id}`),
}

// ─── Tab API ────────────────────────────────────────────────────────────────

export const tabApi = {
  list: async (projectId: number) => {
    const res = await apiFetch<{ data: { items: Tab[] } }>(`/api/tab?pid=${projectId}`)
    return res.data.items
  },

  create: async (projectId: number, name: string, icon?: string) => {
    const res = await apiPost<{ data: Tab }>('/api/tab', { project_id: projectId, name, icon })
    return res.data
  },

  update: async (id: number, name?: string, icon?: string, position?: number, pinned?: boolean) => {
    const res = await apiPut<{ data: Tab }>(`/api/tab/${id}`, { name, icon, position, pinned })
    return res.data
  },

  delete: (id: number) =>
    apiDelete(`/api/tab/${id}`),
}

// ─── Pane API ─────────────────────────────────────────────────────────────────

export const paneApi = {
  listByTab: async (tabId: number) => {
    const res = await apiFetch<{ data: { items: Pane[] } }>(`/api/pane?tid=${tabId}`)
    return res.data.items
  },

  listByProject: async (projectId: number) => {
    const res = await apiFetch<{ data: { items: Pane[] } }>(`/api/pane?pid=${projectId}`)
    return res.data.items
  },

  create: async (args: {
    tabId: number; kind: string; name: string; cwd?: string; icon?: string;
    description?: string; width: number; height: number; position: number;
    columnIdx: number; rowIdx: number; extra?: string;
  }) => {
    const res = await apiPost<{ data: Pane }>('/api/pane', {
      tab_id: args.tabId, kind: args.kind, name: args.name, cwd: args.cwd,
      icon: args.icon, description: args.description, width: args.width,
      height: args.height, position: args.position, column_idx: args.columnIdx,
      row_idx: args.rowIdx, extra: args.extra,
    })
    return res.data
  },

  update: async (id: number, args?: { name?: string; cwd?: string; status?: string; width?: number; height?: number; columnIdx?: number; rowIdx?: number; position?: number }) => {
    const res = await apiPut<{ data: Pane }>(`/api/pane/${id}`, {
      name: args?.name, cwd: args?.cwd, status: args?.status, width: args?.width,
      height: args?.height, column_idx: args?.columnIdx, row_idx: args?.rowIdx,
      position: args?.position,
    })
    return res.data
  },

  delete: (id: number) =>
    apiDelete(`/api/pane/${id}`),
}

// ─── Env API ──────────────────────────────────────────────────────────────────

export const envApi = {
  list: async (projectId: number, environment?: string) => {
    const params = new URLSearchParams({ pid: projectId.toString() })
    if (environment) params.set('environment', environment)
    const res = await apiFetch<{ data: { items: Variable[] } }>(`/api/variable?${params}`)
    return res.data.items
  },

  get: async (projectId: number, key: string, environment?: string) => {
    const params = new URLSearchParams({ pid: projectId.toString(), key })
    if (environment) params.set('environment', environment)
    const res = await apiFetch<{ data: Variable }>(`/api/variable?${params}`)
    return res.data
  },

  set: async (projectId: number, key: string, value: string, environment: string = 'development') =>
    apiPut('/api/variable', { project_id: projectId, key, value, environment }),

  remove: async (projectId: number, key: string, environment?: string) => {
    const params = new URLSearchParams({ pid: projectId.toString(), key })
    if (environment) params.set('environment', environment)
    await apiDelete(`/api/variable?${params}`)
  },
}

export const environmentApi = {
  list: async (projectId: number) => {
    const res = await apiFetch<{ data: { items: Environment[] } }>(`/api/environment?pid=${projectId}`)
    return res.data.items
  },

  create: async (projectId: number, name: string) => {
    const res = await apiPost<{ data: Environment }>(`/api/environment?pid=${projectId}`, { name })
    return res.data
  },

  delete: (id: number) =>
    apiDelete(`/api/environment/${id}`),

  getActive: async (projectId: number) => {
    const res = await apiFetch<{ data: Project }>(`/api/project/${projectId}`)
    return { projectId: res.data.id, activeEnvironmentId: res.data.active_environment_id }
  },

  setActive: async (projectId: number, environmentId: number) => {
    const res = await apiPut<{ data: Project }>(`/api/project/${projectId}`, { active_environment_id: environmentId })
    return { projectId: res.data.id, activeEnvironmentId: res.data.active_environment_id }
  },
}

// ─── Tasks API ────────────────────────────────────────────────────────────────

export const tasksApi = {
  list: async (projectId: number) => {
    const res = await apiFetch<{ data: { items: Task[] } }>(`/api/task?pid=${projectId}`)
    return res.data.items
  },

  get: async (projectId: number, name: string) => {
    const res = await apiFetch<{ data: { items: Task[] } }>(`/api/task?pid=${projectId}&name=${encodeURIComponent(name)}`)
    return res.data.items[0]
  },

  add: async (projectId: number, name: string, command: string, description?: string, depends?: string[]) => {
    const res = await apiPost<{ data: Task }>('/api/task', {
      project_id: projectId, name, command, description, depends: depends ?? [],
    })
    return res.data
  },

  run: async (projectId: number, name: string) => {
    const res = await apiPost<{ data: RunTaskResponse }>(`/api/task/run?pid=${projectId}&name=${encodeURIComponent(name)}`, { user_id: '' })
    return { exitCode: res.data.exit_code, output: res.data.output }
  },

  remove: async (projectId: number, name: string) =>
    apiDelete(`/api/task?pid=${projectId}&name=${encodeURIComponent(name)}`),
}

// ─── User API ──────────────────────────────────────────────────────────────────

export const userApi = {
  getUserInfo: async () => {
    try {
      const res = await apiFetch<{ data: { uuid: string; username: string; role: string } }>('/api/user/info')
      return {
        uuid: res.data.uuid,
        username: res.data.username,
        role: res.data.role,
      }
    } catch {
      return null
    }
  },

  setFocus: async (focus: {
    focusedProjectId?: number;
    focusedTabId?: number;
    focusedPaneId?: number;
  }) => {
    await apiPost('/api/user/focus', {
      focused_project_id: focus.focusedProjectId,
      focused_tab_id: focus.focusedTabId,
      focused_pane_id: focus.focusedPaneId,
    })
  },
}

// ─── Addon API ────────────────────────────────────────────────────────────────

export const addonApi = {
  listInstalled: async () => {
    const res = await apiFetch<{ data: AddonInfo[] }>('/api/addon')
    return res.data
  },

  getById: async (addonId: string) => {
    const res = await apiFetch<{ data: AddonInfo }>(`/api/addon/${addonId}`)
    return res.data
  },

  install: async (source: string) => {
    const res = await apiPost<{ data: AddonInfo }>('/api/addon/install', { source })
    return res.data
  },

  uninstall: async (addonId: string) => {
    await apiDelete(`/api/addon/${addonId}`)
  },

  update: async (addonId: string) => {
    const res = await apiPost<{ data: AddonInfo }>(`/api/addon/${addonId}/update`, {})
    return res.data
  },

  getSettings: async (addonId: string) => {
    const res = await apiFetch<{ data: Record<string, any> }>(`/api/addon/${addonId}/settings`)
    return res.data
  },

  updateSettings: async (addonId: string, settings: Record<string, any>) => {
    await apiPut(`/api/addon/${addonId}/settings`, { settings })
  },
}

// ─── Addon UI Settings API ────────────────────────────────────────────────

export interface AddonUiSetting {
  addon_id: string
  item_type: 'status' | 'command'
  item_id: string
  location: 'statusbar-left' | 'statusbar-right' | 'tabbar' | 'disabled'
  sort_order: number
}

export interface EffectiveAddonUiItem {
  addon_id: string
  item_id: string
  item_type: 'status' | 'command'
  location: 'statusbar-left' | 'statusbar-right' | 'tabbar' | 'disabled'
  sort_order: number
  is_global: boolean
}

export interface AddonWorkspaceOverride {
  addon_id: string
  item_type: 'status' | 'command'
  item_id: string
  location: 'statusbar-left' | 'statusbar-right' | 'tabbar' | 'disabled'
  sort_order: number
}

export const addonUiApi = {
  getGlobalSettings: async () => {
    const res = await apiFetch<{ data: AddonUiSetting[] }>('/api/addon/ui-settings')
    return res.data
  },

  updateGlobalSettings: async (settings: AddonUiSetting[]) => {
    await apiPut('/api/addon/ui-settings', { settings })
  },

  getEffectiveSettings: async (workspaceId: number) => {
    const res = await apiFetch<{ data: EffectiveAddonUiItem[] }>(`/api/addon/ui-settings/${workspaceId}`)
    return res.data
  },

  updateWorkspaceOverrides: async (workspaceId: number, overrides: AddonWorkspaceOverride[]) => {
    await apiPut(`/api/addon/ui-settings/${workspaceId}/overrides`, { overrides })
  },
}

// ─── Preset API ────────────────────────────────────────────────────────────────

export const presetApi = {
  list: async () => {
    const res = await apiFetch<{ data: string[] }>('/api/preset')
    return res.data
  },

  load: async (name: string) => {
    const res = await apiPost<{ data: { workspace_id: number } }>('/api/preset/load', { name })
    return res.data
  },

  delete: async (name: string) => {
    await apiDelete(`/api/preset/${name}`)
  },
}

// ─── Admin API ─────────────────────────────────────────────────────────────────

export interface AdminUser {
  uuid: string
  username: string
  role: string
}

export const adminApi = {
  listUsers: async () => {
    const res = await apiFetch<{ data: { items: AdminUser[] } }>('/api/admin/users')
    return res.data.items
  },

  addUser: async (username: string, role: string = 'user') => {
    const res = await apiPost<{ data: AdminUser }>('/api/admin/users', { username, role })
    return res.data
  },

  removeUser: async (identifier: string) => {
    await apiDelete(`/api/admin/users/${identifier}`)
  },

  streamLogs: () => {
    return new WsConnection('/api/admin/ws/logs')
  },

  getLogLevel: async () => {
    const res = await apiFetch<{ data: { level: string } }>('/api/admin/log-level')
    return res.data.level
  },

  setLogLevel: async (level: string) => {
    const res = await apiPost<{ data: { level: string } }>('/api/admin/log-level', { level })
    return res.data.level
  },
}

// ─── Command API ──────────────────────────────────────────────────────────────

export const commandApi = {
  run: async (command: string, opts?: { addon?: string; pane?: string; params?: string }) => {
    const res = await apiPost<{ data: { is_final: boolean; result: string; error: string } }>(
      `/api/addon/${opts?.addon ?? ''}/commands/${command}`,
      { params: opts?.params ?? '', pane: opts?.pane ?? '' },
    )
    const result = res.data
    return {
      success: !result.error,
      data: (() => { try { return JSON.parse(result.result ?? '{}'); } catch { return {}; } })(),
      error: result.error || undefined,
    }
  },
}

// ─── Workspace API ───────────────────────────────────────────────────────────

export const workspaceApi = {
  list: async () => {
    const res = await apiFetch<{ data: { items: any[] } }>('/api/workspace')
    return res.data.items
  },

  get: async (id: number) => {
    const res = await apiFetch<{ data: any }>(`/api/workspace/${id}`)
    return res.data
  },

  setFocus: async (id: number, focus: {
    focused_project_id?: number | null;
    focused_tab_id?: number | null;
    focused_pane_id?: number | null;
  }) => {
    await apiPut(`/api/workspace/${id}/focus`, focus)
  },

  create: async (name: string) => {
    const res = await apiPost<{ data: any }>('/api/workspace', { name })
    return res.data
  },

  delete: async (id: number) => {
    await apiDelete(`/api/workspace/${id}`)
  },

  rename: async (id: number, name: string) => {
    await apiPut(`/api/workspace/${id}/rename`, { name })
  },
}

export interface Event {
  event_type: string
  payload: string
  timestamp: number
  workspace_id?: number
}

// ─── WebSocket Streaming ────────────────────────────────────────────────────

export { WsConnection, requestWsToken, decodeJson, encodeJson }

// ─── Utility ──────────────────────────────────────────────────────────────────

export function timeAgo(dateStr: string): string {
  if (!dateStr) return '-'
  try {
    const date = new Date(dateStr)
    if (isNaN(date.getTime())) return '-'
    const now = new Date()
    const seconds = Math.floor((now.getTime() - date.getTime()) / 1000)

    if (seconds < 0) return 'just now'
    if (seconds < 60) return 'just now'
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`
    if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`
    return `${Math.floor(seconds / 604800)}w ago`
  } catch {
    return '-'
  }
}
