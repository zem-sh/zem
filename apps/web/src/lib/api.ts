import { apiFetch, apiPost, apiPut, apiDelete, WsConnection, decodeJson, encodeJson } from './api-client'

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

export interface Workspace {
  id: number
  name: string
  session_id: number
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
  workspace_id: number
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
  workspace_id: number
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
  workspace_id: number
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
  commands: any[]
  collections: any[]
  panes: string[]
  events: any[]
  statuses: any[]
}

export interface RunTaskResponse {
  exit_code: number
  output: string
  run_id: number
}

export type EnvVar = Variable

// ─── Workspace API ────────────────────────────────────────────────────────────

export const workspaceApi = {
  list: async (sessionId?: number) => {
    const params = sessionId ? `?session_id=${sessionId}` : ''
    const res = await apiFetch<{ data: { items: Workspace[] } }>(`/api/workspaces${params}`)
    return res.data.items
  },

  create: async (name: string, cwd?: string, icon?: string) => {
    const res = await apiPost<{ data: Workspace }>('/api/workspaces', { name, cwd, icon })
    return res.data
  },

  update: async (id: number, name?: string, cwd?: string, icon?: string, pinned?: boolean, activeEnvironment?: number) => {
    const res = await apiPut<{ data: Workspace }>(`/api/workspaces/${id}`, {
      name, cwd, icon, pinned, active_environment_id: activeEnvironment,
    })
    return res.data
  },

  delete: (id: number) =>
    apiDelete(`/api/workspaces/${id}`),
}

// ─── Tab API ────────────────────────────────────────────────────────────────

export const tabApi = {
  list: async (workspaceId: number) => {
    const res = await apiFetch<{ data: { items: Tab[] } }>(`/api/tabs/by-workspace/${workspaceId}`)
    return res.data.items
  },

  create: async (workspaceId: number, name: string, icon?: string) => {
    const res = await apiPost<{ data: Tab }>('/api/tabs', { workspace_id: workspaceId, name, icon })
    return res.data
  },

  update: async (id: number, name?: string, icon?: string, position?: number, pinned?: boolean) => {
    const res = await apiPut<{ data: Tab }>(`/api/tabs/${id}`, { name, icon, position, pinned })
    return res.data
  },

  delete: (id: number) =>
    apiDelete(`/api/tabs/${id}`),
}

// ─── Pane API ─────────────────────────────────────────────────────────────────

export const paneApi = {
  listByTab: async (tabId: number) => {
    const res = await apiFetch<{ data: { items: Pane[] } }>(`/api/panes/by-tab/${tabId}`)
    return res.data.items
  },

  listByWorkspace: async (workspaceId: number) => {
    const res = await apiFetch<{ data: { items: Pane[] } }>(`/api/panes/by-workspace/${workspaceId}`)
    return res.data.items
  },

  create: async (args: {
    tabId: number; kind: string; name: string; cwd?: string; icon?: string;
    description?: string; width: number; height: number; position: number;
    columnIdx: number; rowIdx: number; extra?: string;
  }) => {
    const res = await apiPost<{ data: Pane }>('/api/panes', {
      tab_id: args.tabId, kind: args.kind, name: args.name, cwd: args.cwd,
      icon: args.icon, description: args.description, width: args.width,
      height: args.height, position: args.position, column_idx: args.columnIdx,
      row_idx: args.rowIdx, extra: args.extra,
    })
    return res.data
  },

  update: async (id: number, args?: { name?: string; cwd?: string; status?: string; width?: number; height?: number; columnIdx?: number; rowIdx?: number; position?: number }) => {
    const res = await apiPut<{ data: Pane }>(`/api/panes/${id}`, {
      name: args?.name, cwd: args?.cwd, status: args?.status, width: args?.width,
      height: args?.height, column_idx: args?.columnIdx, row_idx: args?.rowIdx,
      position: args?.position,
    })
    return res.data
  },

  delete: (id: number) =>
    apiDelete(`/api/panes/${id}`),
}

// ─── Env API ──────────────────────────────────────────────────────────────────

export const envApi = {
  list: async (workspaceId: number, environment?: string) => {
    const params = environment ? `?environment=${encodeURIComponent(environment)}` : ''
    const res = await apiFetch<{ data: { items: Variable[] } }>(`/api/variables/by-workspace/${workspaceId}${params}`)
    return res.data.items
  },

  get: async (workspaceId: number, key: string, environment?: string) => {
    const params = environment ? `?environment=${encodeURIComponent(environment)}` : ''
    const res = await apiFetch<{ data: Variable }>(`/api/variables/by-workspace/${workspaceId}/key/${key}${params}`)
    return res.data
  },

  set: async (workspaceId: number, key: string, value: string, environment: string = 'development') =>
    apiPut(`/api/variables/by-workspace/${workspaceId}/key/${key}`, { value, environment }),

  remove: async (workspaceId: number, key: string, environment?: string) => {
    const params = environment ? `?environment=${encodeURIComponent(environment)}` : ''
    await apiDelete(`/api/variables/by-workspace/${workspaceId}/key/${key}${params}`)
  },
}

export const environmentApi = {
  list: async (workspaceId: number) => {
    const res = await apiFetch<{ data: { items: Environment[] } }>(`/api/environments/by-workspace/${workspaceId}`)
    return res.data.items
  },

  create: async (workspaceId: number, name: string) => {
    const res = await apiPost<{ data: Environment }>(`/api/environments/by-workspace/${workspaceId}`, { name })
    return res.data
  },

  delete: (id: number) =>
    apiDelete(`/api/environments/${id}`),

  getActive: async (workspaceId: number) => {
    const res = await apiFetch<{ data: Workspace }>(`/api/workspaces/${workspaceId}`)
    return { workspaceId: res.data.id, activeEnvironmentId: res.data.active_environment_id }
  },

  setActive: async (workspaceId: number, environmentId: number) => {
    const res = await apiPut<{ data: Workspace }>(`/api/workspaces/${workspaceId}`, { active_environment_id: environmentId })
    return { workspaceId: res.data.id, activeEnvironmentId: res.data.active_environment_id }
  },
}

// ─── Tasks API ────────────────────────────────────────────────────────────────

export const tasksApi = {
  list: async (workspaceId: number) => {
    const res = await apiFetch<{ data: { items: Task[] } }>(`/api/tasks/by-workspace/${workspaceId}`)
    return res.data.items
  },

  get: async (workspaceId: number, name: string) => {
    const res = await apiFetch<{ data: Task }>(`/api/tasks/${workspaceId}/${name}`)
    return res.data
  },

  add: async (workspaceId: number, name: string, command: string, description?: string, depends?: string[]) => {
    const res = await apiPost<{ data: Task }>('/api/tasks', {
      workspace_id: workspaceId, name, command, description, depends: depends ?? [],
    })
    return res.data
  },

  run: async (workspaceId: number, name: string) => {
    const res = await apiPost<{ data: RunTaskResponse }>(`/api/tasks/${workspaceId}/${name}/run`, { user_id: '' })
    return { exitCode: res.data.exit_code, output: res.data.output }
  },

  remove: async (workspaceId: number, name: string) =>
    apiDelete(`/api/tasks/${workspaceId}/${name}`),
}

// ─── User API ──────────────────────────────────────────────────────────────────

export const userApi = {
  getUserInfo: async () => {
    try {
      const res = await apiFetch<{ data: { uuid: string; username: string; active_session_id: number | null } }>('/api/user/info')
      return {
        uuid: res.data.uuid,
        username: res.data.username,
        activeSessionId: res.data.active_session_id,
      }
    } catch {
      return null
    }
  },

  setFocus: async (focus: {
    focusedWorkspaceId?: number;
    focusedTabId?: number;
    focusedPaneId?: number;
  }) => {
    await apiPost('/api/user/focus', {
      focused_workspace_id: focus.focusedWorkspaceId,
      focused_tab_id: focus.focusedTabId,
      focused_pane_id: focus.focusedPaneId,
    })
  },
}

// ─── Addon API ────────────────────────────────────────────────────────────────

export const addonApi = {
  listInstalled: async () => {
    const res = await apiFetch<{ data: AddonInfo[] }>('/api/addons')
    return res.data
  },
}

// ─── Command API ──────────────────────────────────────────────────────────────

export const commandApi = {
  run: async (command: string, opts?: { addon?: string; pane?: string; params?: string }) => {
    const res = await apiPost<{ data: { is_final: boolean; result: string; error: string } }>(
      `/api/addons/${opts?.addon ?? ''}/commands/${command}`,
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

// ─── Session API ─────────────────────────────────────────────────────────────

export const sessionApi = {
  list: async () => {
    const res = await apiFetch<{ data: { items: any[] } }>('/api/sessions')
    return res.data.items
  },

  get: async (id: number) => {
    const res = await apiFetch<{ data: any }>(`/api/sessions/${id}`)
    return res.data
  },

  setFocus: async (id: number, focus: {
    focused_workspace_id?: number | null;
    focused_tab_id?: number | null;
    focused_pane_id?: number | null;
  }) => {
    await apiPut(`/api/sessions/${id}/focus`, focus)
  },

  create: async (name: string) => {
    const res = await apiPost<{ data: any }>('/api/sessions', { name })
    return res.data
  },

  delete: async (id: number) => {
    await apiDelete(`/api/sessions/${id}`)
  },

  rename: async (id: number, name: string) => {
    await apiPut(`/api/sessions/${id}/rename`, { name })
  },
}

export interface Event {
  event_type: string
  payload: string
  timestamp: number
}

// ─── WebSocket Streaming ────────────────────────────────────────────────────

export { WsConnection, decodeJson, encodeJson }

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
