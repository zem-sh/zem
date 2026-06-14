import { invoke } from '@tauri-apps/api/core'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ServerInfo {
  id: number
  name: string
  host: string
  port: number
  is_local: boolean
  status: string
  created_at: string
  updated_at: string
}

// Transform CLI output to match frontend interface
function transformServerInfo(data: Record<string, unknown>): ServerInfo {
  return {
    id: (data.id ?? data.uuid ?? 0) as number,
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
  focused_pane_id: number | null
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
    focused_pane_id: (data.focused_pane_id ?? null) as number | null,
    created_at: (data.created_at ?? '') as string,
    updated_at: (data.updated_at ?? '') as string,
  }
}

export interface PaneInfo {
  id: number
  workspace_id: number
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
    workspace_id: (data.workspace_id ?? data.workspace_uuid ?? 0) as number,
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
  workspace_id: number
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

// ─── Server API ───────────────────────────────────────────────────────────────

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

  update: async (id: number, name?: string, cwd?: string, icon?: string, focusedPaneId?: number | null) => {
    const args = ['workspace', 'update', String(id)]
    if (name) args.push('--name', name)
    if (cwd) args.push('--cwd', cwd)
    if (icon) args.push('--icon', icon)
    if (focusedPaneId !== undefined && focusedPaneId !== null) args.push('--focused-pane-id', String(focusedPaneId))
    const data = await runCli<Record<string, unknown>>(args)
    return transformWorkspaceInfo(data)
  },

  delete: (id: number) =>
    runCliVoid(['workspace', 'delete', String(id)]),
}

// ─── Pane API ─────────────────────────────────────────────────────────────────

export const paneApi = {
  list: async (workspaceId: number) => {
    const data = await runCli<Record<string, unknown>[]>(['pane', 'ls', '--workspace', String(workspaceId)])
    return data.map(d => {
      const info = transformPaneInfo(d)
      if (!info.workspace_id) info.workspace_id = workspaceId
      return info
    })
  },

  create: async (args: CreatePaneArgs) => {
    const cliArgs = [
      'pane', 'create',
      '--workspace', String(args.workspace_id),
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
  save: (serverId: number, data: string) =>
    runCliVoid(['session', 'save', '--server', String(serverId), '--data', data]),

  load: (serverId: number) =>
    runCli<string>(['session', 'load', '--server', String(serverId), '--json']),
}

// ─── Scrollback API ─────────────────────────────────────────────────────────

export const scrollbackApi = {
  save: (paneId: number, content: Uint8Array) =>
    runCliVoid(['scrollback', 'save', '--pane', String(paneId), '--content', btoa(String.fromCharCode(...content))]),

  load: (paneId: number) =>
    runCli<string>(['scrollback', 'load', '--pane', String(paneId), '--json']),
}

// ─── Session State API ──────────────────────────────────────────────────────

export const sessionStateApi = {
  save: (serverId: number, focusedWs: number, focusedPaneId?: number) => {
    const args = ['session-state', 'save', '--server', String(serverId), '--focused-ws', String(focusedWs)]
    if (focusedPaneId !== undefined) args.push('--focused-pane', String(focusedPaneId))
    return runCliVoid(args)
  },

  load: (serverId: number) =>
    runCli<{ focused_ws: number; focused_pane_id?: number }>(['session-state', 'load', '--server', String(serverId), '--json']),
}

// ─── Mise API ─────────────────────────────────────────────────────────────────

export const miseApi = {
  resolveEnv: (cwd?: string) => {
    const args = ['mise', 'env']
    if (cwd) args.push('--cwd', cwd)
    return runCli<Record<string, string>>(args)
  },

  tools: (cwd?: string) => {
    const args = ['mise', 'tools']
    if (cwd) args.push('--cwd', cwd)
    return runCli<Array<{ name: string; version: string; installed: boolean }>>(args)
  },

  install: (name: string, version?: string) => {
    const args = ['mise', 'install', name]
    if (version) args.push('--version', version)
    return runCliVoid(args)
  },

  uninstall: (name: string, version: string) =>
    runCliVoid(['mise', 'uninstall', name, version]),

  installAll: (cwd?: string) => {
    const args = ['mise', 'install-all']
    if (cwd) args.push('--cwd', cwd)
    return runCliVoid(args)
  },

  trust: (path: string) =>
    runCliVoid(['mise', 'trust', path]),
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

// ─── Tasks API ────────────────────────────────────────────────────────────────

export interface Task {
  name: string
  command: string
  description: string
  depends: string[]
  cwd: string | null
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

  add: (workspaceId: number, name: string, command: string, description?: string, depends?: string[], cwd?: string) => {
    const args = ['workspace', 'tasks', 'add', String(workspaceId), '--name', name, '--command', command]
    if (description) args.push('--description', description)
    if (depends?.length) args.push('--depends', depends.join(','))
    if (cwd) args.push('--cwd', cwd)
    return runCli<Task>(args)
  },

  run: (workspaceId: number, name: string, cwd?: string) => {
    const args = ['workspace', 'tasks', 'run', String(workspaceId), name]
    if (cwd) args.push('--cwd', cwd)
    return runCli<TaskResult>(args)
  },

  remove: (workspaceId: number, name: string) =>
    runCliVoid(['workspace', 'tasks', 'remove', String(workspaceId), name]),
}

// ─── Environment Variables API ────────────────────────────────────────────────

export interface EnvVar {
  key: string
  value: string
}

export const envApi = {
  list: (workspaceId: number) =>
    runCli<EnvVar[]>(['workspace', 'env', 'ls', String(workspaceId)]),

  get: (workspaceId: number, key: string) =>
    runCli<EnvVar>(['workspace', 'env', 'get', String(workspaceId), key]),

  set: (workspaceId: number, key: string, value: string) =>
    runCli<EnvVar>(['workspace', 'env', 'set', String(workspaceId), '--key', key, '--value', value]),

  remove: (workspaceId: number, key: string) =>
    runCliVoid(['workspace', 'env', 'remove', String(workspaceId), key]),
}

// ─── Dev Tools API ────────────────────────────────────────────────────────────

export interface DevTool {
  name: string
  version: string
  installed: boolean
  source: string
}

export const devToolsApi = {
  list: (workspaceId: number) =>
    runCli<DevTool[]>(['workspace', 'tools', 'ls', String(workspaceId)]),

  add: (workspaceId: number, name: string, version?: string) => {
    const args = ['workspace', 'tools', 'add', String(workspaceId), '--name', name]
    if (version) args.push('--version', version)
    return runCli<DevTool>(args)
  },

  install: (workspaceId: number, name: string) =>
    runCliVoid(['workspace', 'tools', 'install', String(workspaceId), name]),

  uninstall: (workspaceId: number, name: string) =>
    runCliVoid(['workspace', 'tools', 'uninstall', String(workspaceId), name]),
}
