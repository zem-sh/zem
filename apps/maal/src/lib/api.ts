import { invoke } from '@tauri-apps/api/core'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ServerInfo {
  uuid: string // Server name is used as identifier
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
    uuid: data.name as string, // Use name as identifier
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
  uuid: string
  server_uuid: string
  name: string
  cwd: string | null
  icon: string | null
  position: number
  created_at: string
  updated_at: string
}

function transformWorkspaceInfo(data: Record<string, unknown>): WorkspaceInfo {
  return {
    uuid: (data.id ?? data.uuid) as string,
    server_uuid: (data.server_uuid ?? '') as string,
    name: data.name as string,
    cwd: data.cwd as string | null,
    icon: data.icon as string | null,
    position: (data.position ?? 0) as number,
    created_at: (data.created_at ?? '') as string,
    updated_at: (data.updated_at ?? '') as string,
  }
}

export interface PaneInfo {
  uuid: string
  workspace_uuid: string
  kind: string
  name: string
  icon: string | null
  description: string | null
  cwd: string | null
  status: string
  width: number | null
  height: number | null
  position: number
  tile_index: number
  pane_index: number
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
    uuid: (data.id ?? data.uuid) as string,
    workspace_uuid: (data.workspace_uuid ?? '') as string,
    kind: data.kind as string,
    name: data.name as string,
    icon: data.icon as string | null,
    description: data.description as string | null,
    cwd: data.cwd as string | null,
    status: (data.status ?? 'unknown') as string,
    width: data.width as number | null,
    height: data.height as number | null,
    position: (data.position ?? 0) as number,
    tile_index: (data.tile_index ?? 0) as number,
    pane_index: (data.pane_index ?? 0) as number,
    extra,
    created_at: (data.created_at ?? '') as string,
    updated_at: (data.updated_at ?? '') as string,
  }
}

export interface CreatePaneArgs {
  workspace_uuid: string
  kind: string
  name: string
  cwd?: string
  icon?: string
  description?: string
  width: number
  height: number
  position: number
  tile_index: number
  pane_index: number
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

  remove: (uuid: string) =>
    runCliVoid(['server', 'remove', uuid]),

  connect: (uuid: string) =>
    runCli<ServerInfo>(['server', 'connect', uuid]),

  status: (serverName: string = 'local') =>
    runCli<{ running: boolean; server: string; user_uuid: string; username: string }>(['server', 'status', '--server', serverName]),
}

// ─── Workspace API ────────────────────────────────────────────────────────────

export const workspaceApi = {
  list: async (serverUuid: string) => {
    const data = await runCli<Record<string, unknown>[]>(['workspace', 'ls', '--server', serverUuid])
    return data.map(transformWorkspaceInfo)
  },

  create: async (serverUuid: string, name: string, cwd?: string, icon?: string) => {
    const args = ['workspace', 'create', '--server', serverUuid, '--name', name]
    if (cwd) args.push('--cwd', cwd)
    if (icon) args.push('--icon', icon)
    const data = await runCli<Record<string, unknown>>(args)
    return transformWorkspaceInfo(data)
  },

  update: async (uuid: string, name?: string, cwd?: string, icon?: string) => {
    const args = ['workspace', 'update', '--server', 'local', uuid]
    if (name) args.push('--name', name)
    if (cwd) args.push('--cwd', cwd)
    if (icon) args.push('--icon', icon)
    const data = await runCli<Record<string, unknown>>(args)
    return transformWorkspaceInfo(data)
  },

  delete: (uuid: string) =>
    runCliVoid(['workspace', 'delete', '--server', 'local', uuid]),
}

// ─── Pane API ─────────────────────────────────────────────────────────────────

export const paneApi = {
  list: async (workspaceUuid: string) => {
    const data = await runCli<Record<string, unknown>[]>(['pane', 'ls', '--workspace', workspaceUuid])
    return data.map(d => {
      const info = transformPaneInfo(d)
      // CLI output doesn't include workspace_uuid — inject it from the query context
      if (!info.workspace_uuid) info.workspace_uuid = workspaceUuid
      return info
    })
  },

  create: async (args: CreatePaneArgs) => {
    const cliArgs = [
      'pane', 'create',
      '--workspace', args.workspace_uuid,
      '--kind', args.kind,
      '--name', args.name,
      '--width', String(args.width),
      '--height', String(args.height),
      '--position', String(args.position),
      '--tile-index', String(args.tile_index),
      '--pane-index', String(args.pane_index),
    ]
    if (args.cwd) cliArgs.push('--cwd', args.cwd)
    if (args.icon) cliArgs.push('--icon', args.icon)
    if (args.description) cliArgs.push('--description', args.description)
    if (args.extra) cliArgs.push('--extra', args.extra)
    const data = await runCli<Record<string, unknown>>(cliArgs)
    return transformPaneInfo(data)
  },

  update: async (uuid: string, args?: { name?: string; cwd?: string; status?: string; width?: number; height?: number; tile_index?: number; pane_index?: number; position?: number }) => {
    const cliArgs = ['pane', 'update', uuid]
    if (args?.name) cliArgs.push('--name', args.name)
    if (args?.cwd) cliArgs.push('--cwd', args.cwd)
    if (args?.status) cliArgs.push('--status', args.status)
    if (args?.width !== undefined) cliArgs.push('--width', String(args.width))
    if (args?.height !== undefined) cliArgs.push('--height', String(args.height))
    if (args?.tile_index !== undefined) cliArgs.push('--tile-index', String(args.tile_index))
    if (args?.pane_index !== undefined) cliArgs.push('--pane-index', String(args.pane_index))
    if (args?.position !== undefined) cliArgs.push('--position', String(args.position))
    const data = await runCli<Record<string, unknown>>(cliArgs)
    return transformPaneInfo(data)
  },

  delete: (uuid: string) =>
    runCliVoid(['pane', 'delete', uuid]),
}

// ─── Session API ──────────────────────────────────────────────────────────────

export const sessionApi = {
  save: (serverUuid: string, data: string) =>
    runCliVoid(['session', 'save', '--server', serverUuid, '--data', data]),

  load: (serverUuid: string) =>
    runCli<string>(['session', 'load', '--server', serverUuid, '--json']),
}

// ─── Scrollback API ─────────────────────────────────────────────────────────

export const scrollbackApi = {
  save: (paneUuid: string, content: Uint8Array) =>
    runCliVoid(['scrollback', 'save', '--pane', paneUuid, '--content', btoa(String.fromCharCode(...content))]),

  load: (paneUuid: string) =>
    runCli<string>(['scrollback', 'load', '--pane', paneUuid, '--json']),
}

// ─── Session State API ──────────────────────────────────────────────────────

export const sessionStateApi = {
  save: (serverUuid: string, focusedWs: number, focusedPaneUuid?: string) => {
    const args = ['session-state', 'save', '--server', serverUuid, '--focused-ws', String(focusedWs)]
    if (focusedPaneUuid) args.push('--focused-pane', focusedPaneUuid)
    return runCliVoid(args)
  },

  load: (serverUuid: string) =>
    runCli<{ focused_ws: number; focused_pane_uuid?: string }>(['session-state', 'load', '--server', serverUuid, '--json']),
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
  paneCommands: (paneUuid: string) =>
    runCli<AddonCommandDef[]>(['pane', 'get-commands', paneUuid]),

  runPaneCommand: (paneUuid: string, command: string, params: string = '{}') =>
    runCli<AddonResult>(['pane', 'run-command', paneUuid, command, '--params', params]),

  listInstalled: () =>
    runCli<Array<{ name: string; version: string; pane_kinds: string[]; loaded: boolean }>>(['addon', 'pane', 'ls']),
}

// ─── Workspace Addon API ──────────────────────────────────────────────────────

export const workspaceAddonApi = {
  commands: (workspaceUuid: string) =>
    runCli<AddonCommandDef[]>(['addon', 'workspace', 'get-commands', workspaceUuid]),

  runCommand: (workspaceUuid: string, command: string, params: string = '{}') =>
    runCli<AddonResult>(['addon', 'workspace', 'run', workspaceUuid, command, '--params', params]),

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
  list: (workspaceUuid: string) =>
    runCli<Task[]>(['workspace', 'tasks', 'ls', '--server', 'local', workspaceUuid]),

  get: (workspaceUuid: string, name: string) =>
    runCli<Task>(['workspace', 'tasks', 'get', '--server', 'local', workspaceUuid, name]),

  add: (workspaceUuid: string, name: string, command: string, description?: string, depends?: string[], cwd?: string) => {
    const args = ['workspace', 'tasks', 'add', '--server', 'local', workspaceUuid, '--name', name, '--command', command]
    if (description) args.push('--description', description)
    if (depends?.length) args.push('--depends', depends.join(','))
    if (cwd) args.push('--cwd', cwd)
    return runCli<Task>(args)
  },

  run: (workspaceUuid: string, name: string, cwd?: string) => {
    const args = ['workspace', 'tasks', 'run', '--server', 'local', workspaceUuid, name]
    if (cwd) args.push('--cwd', cwd)
    return runCli<TaskResult>(args)
  },

  remove: (workspaceUuid: string, name: string) =>
    runCliVoid(['workspace', 'tasks', 'remove', '--server', 'local', workspaceUuid, name]),
}

// ─── Environment Variables API ────────────────────────────────────────────────

export interface EnvVar {
  key: string
  value: string
}

export const envApi = {
  list: (workspaceUuid: string) =>
    runCli<EnvVar[]>(['workspace', 'env', 'ls', '--server', 'local', workspaceUuid]),

  get: (workspaceUuid: string, key: string) =>
    runCli<EnvVar>(['workspace', 'env', 'get', '--server', 'local', workspaceUuid, key]),

  set: (workspaceUuid: string, key: string, value: string) =>
    runCli<EnvVar>(['workspace', 'env', 'set', '--server', 'local', workspaceUuid, '--key', key, '--value', value]),

  remove: (workspaceUuid: string, key: string) =>
    runCliVoid(['workspace', 'env', 'remove', '--server', 'local', workspaceUuid, key]),
}

// ─── Dev Tools API ────────────────────────────────────────────────────────────

export interface DevTool {
  name: string
  version: string
  installed: boolean
  source: string
}

export const devToolsApi = {
  list: (workspaceUuid: string) =>
    runCli<DevTool[]>(['workspace', 'tools', 'ls', '--server', 'local', workspaceUuid]),

  add: (workspaceUuid: string, name: string, version?: string) => {
    const args = ['workspace', 'tools', 'add', '--server', 'local', workspaceUuid, '--name', name]
    if (version) args.push('--version', version)
    return runCli<DevTool>(args)
  },

  install: (workspaceUuid: string, name: string) =>
    runCliVoid(['workspace', 'tools', 'install', '--server', 'local', workspaceUuid, name]),

  uninstall: (workspaceUuid: string, name: string) =>
    runCliVoid(['workspace', 'tools', 'uninstall', '--server', 'local', workspaceUuid, name]),
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

let localServerUuid: string | null = null

export async function getLocalServerUuid(): Promise<string> {
  if (localServerUuid) return localServerUuid

  const servers = await serverApi.list()
  const local = servers.find(s => s.is_local)
  if (!local) {
    // Create local server if it doesn't exist
    const created = await serverApi.add('local', '127.0.0.1', 50051, true)
    localServerUuid = created.uuid
    return created.uuid
  }

  localServerUuid = local.uuid
  return local.uuid
}
