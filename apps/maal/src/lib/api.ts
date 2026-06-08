import { invoke } from '@tauri-apps/api/core'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ServerInfo {
  uuid: string
  name: string
  host: string
  port: number
  is_local: boolean
  status: string
  created_at: string
  updated_at: string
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
  list: () => runCli<ServerInfo[]>(['server', 'list']),

  add: (name: string, host: string, port: number, isLocal: boolean) => {
    const args = ['server', 'add', '--name', name, '--host', host, '--port', String(port)]
    if (isLocal) args.push('--local')
    return runCli<ServerInfo>(args)
  },

  remove: (uuid: string) =>
    runCliVoid(['server', 'remove', uuid]),

  connect: (uuid: string) =>
    runCli<ServerInfo>(['server', 'connect', uuid]),

  status: () => runCli<ServerInfo[]>(['server', 'status']),
}

// ─── Workspace API ────────────────────────────────────────────────────────────

export const workspaceApi = {
  list: (serverUuid: string) =>
    runCli<WorkspaceInfo[]>(['workspace', 'list', '--server', serverUuid]),

  create: (serverUuid: string, name: string, cwd?: string, icon?: string) => {
    const args = ['workspace', 'create', '--server', serverUuid, '--name', name]
    if (cwd) args.push('--cwd', cwd)
    if (icon) args.push('--icon', icon)
    return runCli<WorkspaceInfo>(args)
  },

  update: (uuid: string, name?: string, cwd?: string, icon?: string) => {
    const args = ['workspace', 'update', '--server', 'local', uuid]
    if (name) args.push('--name', name)
    if (cwd) args.push('--cwd', cwd)
    if (icon) args.push('--icon', icon)
    return runCli<WorkspaceInfo>(args)
  },

  delete: (uuid: string) =>
    runCliVoid(['workspace', 'delete', '--server', 'local', uuid]),
}

// ─── Pane API ─────────────────────────────────────────────────────────────────

export const paneApi = {
  list: (workspaceUuid: string) =>
    runCli<PaneInfo[]>(['pane', 'list', '--workspace', workspaceUuid]),

  create: (args: CreatePaneArgs) => {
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
    return runCli<PaneInfo>(cliArgs)
  },

  update: (uuid: string, args?: { name?: string; cwd?: string; status?: string; width?: number; height?: number; tile_index?: number; pane_index?: number; position?: number }) => {
    const cliArgs = ['pane', 'update', uuid]
    if (args?.name) cliArgs.push('--name', args.name)
    if (args?.cwd) cliArgs.push('--cwd', args.cwd)
    if (args?.status) cliArgs.push('--status', args.status)
    if (args?.width !== undefined) cliArgs.push('--width', String(args.width))
    if (args?.height !== undefined) cliArgs.push('--height', String(args.height))
    if (args?.tile_index !== undefined) cliArgs.push('--tile-index', String(args.tile_index))
    if (args?.pane_index !== undefined) cliArgs.push('--pane-index', String(args.pane_index))
    if (args?.position !== undefined) cliArgs.push('--position', String(args.position))
    return runCli<PaneInfo>(cliArgs)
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

// ─── PTY Proxy API ────────────────────────────────────────────────────────────

export const ptyApi = {
  startProxy: () =>
    invoke<number>('start_pty_proxy'),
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
