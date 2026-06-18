import { invoke } from '@tauri-apps/api/core'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ServerInfo {
  id: number
  uuid: string
  name: string
  host: string
  port: number
  is_local: boolean
  status: string
  created_at: string
  updated_at: string
}

function transformServerInfo(data: Record<string, unknown>): ServerInfo {
  return {
    id: (data.id ?? data.uuid ?? 0) as number,
    uuid: (data.uuid ?? String(data.id ?? '')) as string,
    name: data.name as string,
    host: data.host as string,
    port: data.port as number,
    is_local: data.is_local as boolean,
    status: 'unknown',
    created_at: '',
    updated_at: '',
  }
}

export interface WorkspaceInfo {
  id: number
  server_id: number
  name: string
  cwd: string | null
  icon: string | null
  position: number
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
    position: (data.position ?? 0) as number,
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

// ─── Server API (queries servers.json) ───────────────────────────────────────

export const serverApi = {
  list: async () => {
    const data = await runCli<Record<string, unknown>[]>(['server', 'ls'])
    return data.map(transformServerInfo)
  },

  add: (name: string, host: string, port: number, isLocal: boolean) => {
    const args = ['server', 'add', '--name', name, '--host', host, '--port', String(port)]
    if (isLocal) args.push('--local')
    return runCli<ServerInfo>(args)
  },

  remove: (id: number) =>
    runCliVoid(['server', 'remove', String(id)]),

  connect: (id: number) =>
    runCli<ServerInfo>(['server', 'connect', String(id)]),

  status: (serverName: string = 'local') =>
    runCli<{ running: boolean; server: string; user_uuid: string; username: string }>(['server', 'status', '--server', serverName]),
}

// ─── Workspace API ────────────────────────────────────────────────────────────

export const workspaceApi = {
  list: async (serverName: string) => {
    const data = await runCli<Record<string, unknown>[]>(['workspace', 'ls', '--server', serverName])
    return data.map(transformWorkspaceInfo)
  },

  create: async (serverName: string, name: string, cwd?: string, icon?: string) => {
    const args = ['workspace', 'create', '--server', serverName, '--name', name]
    if (cwd) args.push('--cwd', cwd)
    if (icon) args.push('--icon', icon)
    const data = await runCli<Record<string, unknown>>(args)
    return transformWorkspaceInfo(data)
  },

  update: async (id: number, name?: string, cwd?: string, icon?: string) => {
    const args = ['workspace', 'update', String(id)]
    if (name) args.push('--name', name)
    if (cwd) args.push('--cwd', cwd)
    if (icon) args.push('--icon', icon)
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
    position: (data.position ?? 0) as number,
    created_at: (data.created_at ?? '') as string,
    updated_at: (data.updated_at ?? '') as string,
  }
}

export const tabApi = {
  list: async (workspaceId: number) => {
    const data = await runCli<Record<string, unknown>[]>(['tab', 'ls', '--workspace', String(workspaceId)])
    return data.map(transformTabInfo)
  },

  create: async (workspaceId: number, name: string, icon?: string) => {
    const args = ['tab', 'create', '--workspace', String(workspaceId), '--name', name]
    if (icon) args.push('--icon', icon)
    const data = await runCli<Record<string, unknown>>(args)
    return transformTabInfo(data)
  },

  update: async (id: number, name?: string, icon?: string, position?: number) => {
    const args = ['tab', 'update', String(id)]
    if (name) args.push('--name', name)
    if (icon) args.push('--icon', icon)
    if (position !== undefined) args.push('--position', String(position))
    const data = await runCli<Record<string, unknown>>(args)
    return transformTabInfo(data)
  },

  delete: (id: number) =>
    runCliVoid(['tab', 'delete', String(id)]),
}

// ─── Pane API ─────────────────────────────────────────────────────────────

export const paneApi = {
  listByTab: async (tabId: number) => {
    const data = await runCli<Record<string, unknown>[]>(['pane', 'ls', '--tab', String(tabId)])
    return data.map(transformPaneInfo)
  },

  listByWorkspace: async (workspaceId: number) => {
    const data = await runCli<Record<string, unknown>[]>(['pane', 'ls', '--workspace', String(workspaceId)])
    return data.map(transformPaneInfo)
  },

  create: async (args: CreatePaneArgs) => {
    const cliArgs = [
      'pane', 'create',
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
    const cliArgs = ['pane', 'update', String(id)]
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
    runCliVoid(['pane', 'delete', String(id)]),
}

// ─── Session API ──────────────────────────────────────────────────────────────

export const sessionApi = {
  save: (serverId: string | number, data: string, focusedWs?: number, focusedPaneId?: number) => {
    const args = ['session', 'save', '--server', String(serverId), '--data', data]
    if (focusedWs !== undefined) args.push('--focused-ws', String(focusedWs))
    if (focusedPaneId !== undefined) args.push('--focused-pane', String(focusedPaneId))
    return runCliVoid(args)
  },

  load: (serverId: string | number) =>
    runCli<{ data: string; focused_ws: number; focused_pane_id?: number }>(['session', 'load', '--server', String(serverId), '--json']),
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
    const args = ['workspace', 'env', 'ls', String(workspaceId)]
    if (environment) args.push('--environment', environment)
    return runCli<EnvVar[]>(args)
  },

  get: (workspaceId: number, key: string, environment?: string) => {
    const args = ['workspace', 'env', 'get', String(workspaceId), key]
    if (environment) args.push('--environment', environment)
    return runCli<EnvVar>(args)
  },

  set: (workspaceId: number, key: string, value: string, environment: string = 'development') =>
    runCli<EnvVar>(['workspace', 'env', 'set', String(workspaceId), key, value, '--environment', environment]),

  remove: (workspaceId: number, key: string, environment?: string) => {
    const args = ['workspace', 'env', 'remove', String(workspaceId), key]
    if (environment) args.push('--environment', environment)
    return runCliVoid(args)
  },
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

export interface AddonResult {
  success: boolean
  data: Record<string, unknown>
  error?: string
}

export const addonApi = {
  paneCommands: (paneId: number) =>
    runCli<AddonCommandDef[]>(['pane', 'get-commands', String(paneId)]),

  runPaneCommand: (paneId: number, command: string, params: string = '{}') =>
    runCli<AddonResult>(['pane', 'run-command', String(paneId), command, '--params', params]),
  listInstalled: () =>
    runCli<Array<{ name: string; version: string; pane_kinds: string[]; loaded: boolean }>>(['addon', 'pane', 'ls']),
}

// ─── Workspace Addon API ──────────────────────────────────────────────────────

export const workspaceAddonApi = {
  commands: (workspaceId: number) =>
    runCli<AddonCommandDef[]>(['addon', 'workspace', 'get-commands', String(workspaceId)]),

  runCommand: (workspaceId: number, command: string, params: string = '{}') =>
    runCli<AddonResult>(['addon', 'workspace', 'run', String(workspaceId), command, '--params', params]),

  listInstalled: () =>
    runCli<Array<{ name: string; version: string; loaded: boolean }>>(['addon', 'workspace', 'ls']),
}
