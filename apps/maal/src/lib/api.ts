import { invoke } from '@tauri-apps/api/core'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ConnectionInfo {
  name: string
  address: string
  user?: string
}

function transformConnectionInfo(data: Record<string, unknown>): ConnectionInfo {
  return {
    name: data.name as string,
    address: data.address as string,
    user: data.user as string | undefined,
  }
}

export interface WorkspaceInfo {
  id: number
  server_id: number
  name: string
  cwd: string | null
  icon: string | null
  pinned: boolean
  position: number
  active_environment_id: number | null
  created_at: string
  updated_at: string
}

function transformWorkspaceInfo(data: Record<string, unknown>): WorkspaceInfo {
  return {
    id: (data.id ?? data.uuid ?? 0) as number,
    server_id: (data.server_id ?? data.server_uuid ?? 0) as number,
    name: data.name as string,
    cwd: data.cwd as string | null,
    icon: data.icon as string | null,
    pinned: (data.pinned ?? false) as boolean,
    position: (data.position ?? 0) as number,
    active_environment_id: (data.active_environment_id ?? null) as number | null,
    created_at: (data.created_at ?? '') as string,
    updated_at: (data.updated_at ?? '') as string,
  }
}

export interface PaneInfo {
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
  collection: string | null
  extra: Record<string, unknown>
  created_at: string
  updated_at: string
}

function transformPaneInfo(data: Record<string, unknown>): PaneInfo {
  let extra: Record<string, unknown> = {}
  try {
    extra = JSON.parse((data.extra as string) ?? '{}')
  } catch { /* ignore */ }
  return {
    id: (data.id ?? data.uuid ?? 0) as number,
    tab_id: (data.tab_id ?? 0) as number,
    kind: data.kind as string,
    name: data.name as string,
    icon: data.icon as string | null,
    description: data.description as string | null,
    cwd: data.cwd as string | null,
    status: (data.status ?? 'unknown') as string,
    width: data.width as number | null,
    height: data.height as number | null,
    position: (data.position ?? 0) as number,
    column_idx: (data.column_idx ?? 0) as number,
    row_idx: (data.row_idx ?? 0) as number,
    collection: (data.collection ?? null) as string | null,
    extra,
    created_at: (data.created_at ?? '') as string,
    updated_at: (data.updated_at ?? '') as string,
  }
}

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

// ─── CLI Bridge ───────────────────────────────────────────────────────────────

async function runCli<T>(args: string[]): Promise<T> {
  const output = await invoke<string>('run_maal_cli', { args })
  return JSON.parse(output) as T
}

async function runCliVoid(args: string[]): Promise<void> {
  await invoke<string>('run_maal_cli', { args })
}

// ─── Connection API ──────────────────────────────────────────────────────────

export const connectionApi = {
  list: async () => {
    const data = await runCli<Record<string, unknown>[]>(['connection', 'ls'])
    return data.map(transformConnectionInfo)
  },

  add: (name: string, address: string, user: string) => {
    const args = ['connection', 'add', '--name', name, '--address', address, '--user', user]
    return runCli<ConnectionInfo>(args)
  },

  remove: (name: string) =>
    runCliVoid(['connection', 'remove', name]),

  status: (connectionName: string = 'local') =>
    runCli<{ connection: string; user: string; username: string }>(['connection', 'status', '--connection', connectionName]),
}

// ─── Workspace API ────────────────────────────────────────────────────────────

export const workspaceApi = {
  list: async (connectionName: string) => {
    const data = await runCli<Record<string, unknown>[]>(['workspace', 'ls', '--connection', connectionName])
    return data.map(transformWorkspaceInfo)
  },

  create: async (connectionName: string, name: string, cwd?: string, icon?: string) => {
    const args = ['workspace', 'create', '--connection', connectionName, '--name', name]
    if (cwd) args.push('--cwd', cwd)
    if (icon) args.push('--icon', icon)
    const data = await runCli<Record<string, unknown>>(args)
    return transformWorkspaceInfo(data)
  },

  update: async (id: number, name?: string, cwd?: string, icon?: string, pinned?: boolean, activeEnvironment?: number) => {
    const args = ['workspace', 'update', String(id)]
    if (name) args.push('--name', name)
    if (cwd) args.push('--cwd', cwd)
    if (icon) args.push('--icon', icon)
    if (pinned !== undefined) args.push('--pinned', String(pinned))
    if (activeEnvironment !== undefined) args.push('--active-environment', String(activeEnvironment))
    const data = await runCli<Record<string, unknown>>(args)
    return transformWorkspaceInfo(data)
  },

  delete: (id: number) =>
    runCliVoid(['workspace', 'delete', String(id)]),
}

// ─── Tab API ────────────────────────────────────────────────────────────────

export interface TabInfo {
  id: number
  workspace_id: number
  name: string
  icon: string | null
  pinned: boolean
  position: number
  created_at: string
  updated_at: string
}

function transformTabInfo(data: Record<string, unknown>): TabInfo {
  return {
    id: (data.id ?? 0) as number,
    workspace_id: (data.workspace_id ?? 0) as number,
    name: data.name as string,
    icon: data.icon as string | null,
    pinned: (data.pinned ?? false) as boolean,
    position: (data.position ?? 0) as number,
    created_at: (data.created_at ?? '') as string,
    updated_at: (data.updated_at ?? '') as string,
  }
}

export const tabApi = {
  list: async (workspaceId: number) => {
    const data = await runCli<Record<string, unknown>[]>(['workspace', 'tab', 'ls', '--workspace', String(workspaceId)])
    return data.map(transformTabInfo)
  },

  create: async (workspaceId: number, name: string, icon?: string) => {
    const args = ['workspace', 'tab', 'create', '--workspace', String(workspaceId), '--name', name]
    if (icon) args.push('--icon', icon)
    const data = await runCli<Record<string, unknown>>(args)
    return transformTabInfo(data)
  },

  update: async (id: number, name?: string, icon?: string, position?: number, pinned?: boolean) => {
    const args = ['workspace', 'tab', 'update', String(id)]
    if (name) args.push('--name', name)
    if (icon) args.push('--icon', icon)
    if (position !== undefined) args.push('--position', String(position))
    if (pinned !== undefined) args.push('--pinned', String(pinned))
    const data = await runCli<Record<string, unknown>>(args)
    return transformTabInfo(data)
  },

  delete: (id: number) =>
    runCliVoid(['workspace', 'tab', 'delete', String(id)]),
}

// ─── Pane API ─────────────────────────────────────────────────────────────

export const paneApi = {
  listByTab: async (tabId: number) => {
    const data = await runCli<Record<string, unknown>[]>(['workspace', 'pane', 'ls', '--tab', String(tabId)])
    return data.map(transformPaneInfo)
  },

  listByWorkspace: async (workspaceId: number) => {
    const data = await runCli<Record<string, unknown>[]>(['workspace', 'pane', 'ls', '--workspace', String(workspaceId)])
    return data.map(transformPaneInfo)
  },

  create: async (args: CreatePaneArgs) => {
    const cliArgs = [
      'workspace', 'pane', 'create',
      '--tab', String(args.tab_id),
      '--kind', args.kind,
      '--name', args.name,
      '--width', String(args.width),
      '--height', String(args.height),
      '--position', String(args.position),
      '--column-idx', String(args.column_idx),
      '--row-idx', String(args.row_idx),
    ]
    if (args.cwd) cliArgs.push('--cwd', args.cwd)
    if (args.icon) cliArgs.push('--icon', args.icon)
    if (args.description) cliArgs.push('--description', args.description)
    if (args.extra) cliArgs.push('--extra', args.extra)
    const data = await runCli<Record<string, unknown>>(cliArgs)
    return transformPaneInfo(data)
  },

  update: async (id: number, args?: { name?: string; cwd?: string; status?: string; width?: number; height?: number; column_idx?: number; row_idx?: number; position?: number }) => {
    const cliArgs = ['workspace', 'pane', 'update', String(id)]
    if (args?.name) cliArgs.push('--name', args.name)
    if (args?.cwd) cliArgs.push('--cwd', args.cwd)
    if (args?.status) cliArgs.push('--status', args.status)
    if (args?.width !== undefined) cliArgs.push('--width', String(args.width))
    if (args?.height !== undefined) cliArgs.push('--height', String(args.height))
    if (args?.column_idx !== undefined) cliArgs.push('--column-idx', String(args.column_idx))
    if (args?.row_idx !== undefined) cliArgs.push('--row-idx', String(args.row_idx))
    if (args?.position !== undefined) cliArgs.push('--position', String(args.position))
    const data = await runCli<Record<string, unknown>>(cliArgs)
    return transformPaneInfo(data)
  },

  delete: (id: number) =>
    runCliVoid(['workspace', 'pane', 'delete', String(id)]),
}

// ─── Env API ──────────────────────────────────────────────────────────────────

export interface EnvVar {
  key: string
  value: string
  environment: string
  created_at: string
  updated_at: string
}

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

export const envApi = {
  list: (workspaceId: number, environment?: string) => {
    const args = ['workspace', 'variable', 'ls', String(workspaceId)]
    if (environment) args.push('--environment', environment)
    return runCli<EnvVar[]>(args)
  },

  get: (workspaceId: number, key: string, environment?: string) => {
    const args = ['workspace', 'variable', 'get', String(workspaceId), key]
    if (environment) args.push('--environment', environment)
    return runCli<EnvVar>(args)
  },

  set: (workspaceId: number, key: string, value: string, environment: string = 'development') =>
    runCli<EnvVar>(['workspace', 'variable', 'set', String(workspaceId), key, value, '--environment', environment]),

  remove: (workspaceId: number, key: string, environment?: string) => {
    const args = ['workspace', 'variable', 'remove', String(workspaceId), key]
    if (environment) args.push('--environment', environment)
    return runCliVoid(args)
  },
}

export interface Environment {
  id: number
  workspace_id: number
  name: string
  created_at: string
  updated_at: string
}

export const environmentApi = {
  list: (workspaceId: number) =>
    runCli<Environment[]>(['workspace', 'environment', 'ls', String(workspaceId)]),

  create: (workspaceId: number, name: string) =>
    runCli<Environment>(['workspace', 'environment', 'create', String(workspaceId), name]),

  delete: (id: number) =>
    runCliVoid(['workspace', 'environment', 'delete', String(id)]),

  getActive: (workspaceId: number) =>
    runCli<{ workspace_id: number; active_environment_id: number | null }>(
      ['workspace', 'environment', 'current', String(workspaceId)]
    ),

  setActive: (workspaceId: number, environmentId: number) =>
    runCli<{ workspace_id: number; active_environment_id: number }>(
      ['workspace', 'environment', 'change', String(workspaceId), String(environmentId)]
    ),
}

// ─── Tasks API ────────────────────────────────────────────────────────────────

export interface Task {
  name: string
  command: string
  description: string
  depends: string[]
}

export interface TaskResult {
  exit_code: number
  output: string
}

export const tasksApi = {
  list: (workspaceId: number) =>
    runCli<Task[]>(['workspace', 'tasks', 'ls', String(workspaceId)]),

  get: (workspaceId: number, name: string) =>
    runCli<Task>(['workspace', 'tasks', 'get', String(workspaceId), name]),

  add: (workspaceId: number, name: string, command: string, description?: string, depends?: string[]) => {
    const args = ['workspace', 'tasks', 'add', String(workspaceId), '--name', name, '--command', command]
    if (description) args.push('--description', description)
    if (depends?.length) args.push('--depends', depends.join(','))
    return runCli<Task>(args)
  },

  run: (workspaceId: number, name: string) =>
    runCli<TaskResult>(['workspace', 'tasks', 'run', String(workspaceId), name]),

  remove: (workspaceId: number, name: string) =>
    runCliVoid(['workspace', 'tasks', 'remove', String(workspaceId), name]),
}

// ─── User API ──────────────────────────────────────────────────────────────

export interface FocusState {
  focused_workspace_id: number | null
  focused_tab_id: number | null
  focused_pane_id: number | null
}

export const userApi = {
  getUserInfo: async () => {
    try {
      const data = await runCli<Record<string, unknown>>(['user', 'get-info', '--json'])
      return {
        uuid: data.uuid as string,
        username: data.username as string,
        focused_workspace_id: data.focused_workspace_id as number | null,
        focused_tab_id: data.focused_tab_id as number | null,
        focused_pane_id: data.focused_pane_id as number | null,
      }
    } catch {
      return null
    }
  },

  setFocus: async (focus: FocusState) => {
    const args = ['user', 'set-focus']
    if (focus.focused_workspace_id !== null && focus.focused_workspace_id !== undefined) {
      args.push('--workspace-id', String(focus.focused_workspace_id))
    }
    if (focus.focused_tab_id !== null && focus.focused_tab_id !== undefined) {
      args.push('--tab-id', String(focus.focused_tab_id))
    }
    if (focus.focused_pane_id !== null && focus.focused_pane_id !== undefined) {
      args.push('--pane-id', String(focus.focused_pane_id))
    }
    await runCliVoid(args)
  },
}

// ─── Addon API ────────────────────────────────────────────────────────────────

export interface AddonCommandParam {
  name: string
  type: string
  description: string
  optional: boolean
}

export interface AddonCommandDef {
  name: string
  description: string
  parameters: AddonCommandParam[]
  addon_name: string
}

export interface AddonCollectionInfo {
  id: string
  name: string
}

export interface AddonResult {
  success: boolean
  data: Record<string, unknown>
  error?: string
}

export const addonApi = {
  listInstalled: () =>
    runCli<Array<{ id: string; name: string; version: string; description: string; author: string; panes: string[]; loaded: boolean; commands: Array<{ name: string; description: string; pane: string }>; collections: Array<{ id: string; name: string }>; events: Array<{ type: string }> }>>(['addon', 'ls']),
}

// ─── Command API ──────────────────────────────────────────────────────────────

export interface CommandInfo {
  command: string
  addon: string
  pane: string | null
  description: string
  global: boolean
}

export const commandApi = {
  ls: () =>
    runCli<CommandInfo[]>(['command', 'ls']),

  run: (command: string, opts?: { addon?: string; pane?: string; params?: string }) => {
    const args = ['command', 'run', command]
    if (opts?.addon) args.push('--addon', opts.addon)
    if (opts?.pane) args.push('--pane', opts.pane)
    if (opts?.params) args.push('--params', opts.params)
    return runCli<AddonResult>(args)
  },
}
