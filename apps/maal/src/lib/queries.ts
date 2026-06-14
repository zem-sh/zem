import { QueryClient, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  serverApi,
  workspaceApi,
  paneApi,
  sessionApi,
  miseApi,
  type WorkspaceInfo,
  type PaneInfo,
  type CreatePaneArgs,
} from './api'

// ─── Module-level QueryClient (set by main.tsx at boot) ───────────────────────

let _qc: QueryClient | null = null

export function setQueryClient(qc: QueryClient) {
  _qc = qc
}

export function invalidateQueries(options: { queryKey: readonly unknown[] }) {
  _qc?.invalidateQueries(options)
}

// ─── Standalone mutation functions (for non-React contexts) ──────────────────

let _localServerId: number | null = null
let _localServerName: string | null = null

export async function getLocalServerId(): Promise<number> {
  if (_localServerId != null) return _localServerId
  const servers = await serverApi.list()
  const local = servers.find(s => s.is_local)
  if (!local) {
    const created = await serverApi.add('local', '127.0.0.1', 50051, true)
    _localServerId = created.id
    _localServerName = created.name
    return created.id
  }
  _localServerId = local.id
  _localServerName = local.name
  return local.id
}

export async function getLocalServerName(): Promise<string> {
  if (_localServerName != null) return _localServerName
  await getLocalServerId()
  return _localServerName!
}

export async function getServerNameById(id: number): Promise<string> {
  const servers = await serverApi.list()
  const server = servers.find(s => s.id === id)
  if (!server) throw new Error(`server with id ${id} not found`)
  return server.name
}

export async function createWorkspace(name: string, cwd?: string, icon?: string) {
  const serverName = await getLocalServerName()
  const result = await workspaceApi.create(serverName, name, cwd, icon)
  invalidateQueries({ queryKey: ['workspaces'] })
  return result
}

export async function deleteWorkspace(id: number) {
  await workspaceApi.delete(id)
  invalidateQueries({ queryKey: ['workspaces'] })
  invalidateQueries({ queryKey: ['panes'] })
}

export async function updateWorkspace(id: number, name?: string, cwd?: string, icon?: string, focusedPaneId?: number | null) {
  const result = await workspaceApi.update(id, name, cwd, icon, focusedPaneId)
  invalidateQueries({ queryKey: ['workspaces'] })
  return result
}

export async function createPane(args: CreatePaneArgs) {
  const result = await paneApi.create(args)
  invalidateQueries({ queryKey: ['panes'] })
  return result
}

export async function deletePane(id: number) {
  await paneApi.delete(id)
  invalidateQueries({ queryKey: ['panes'] })
}

// ─── Query Keys ───────────────────────────────────────────────────────────────

export const queryKeys = {
  servers: ['servers'] as const,
  serverStatus: () => [...queryKeys.servers, 'status'] as const,
  workspaces: (serverId: number) => ['workspaces', serverId] as const,
  panes: (workspaceId: number) => ['panes', workspaceId] as const,
  session: (serverId: number) => ['session', serverId] as const,
  miseEnv: (cwd?: string) => ['mise', 'env', cwd] as const,
  miseTools: (cwd?: string) => ['mise', 'tools', cwd] as const,
} as const

// ─── Server Queries ───────────────────────────────────────────────────────────

export function useServers() {
  return useQuery({
    queryKey: queryKeys.servers,
    queryFn: async () => {
      const servers = await serverApi.list()
      try {
        const statusPromises = servers.map(async (s) => {
          try {
            const status = await serverApi.status(s.name)
            return { name: s.name, status: status.running ? 'connected' : 'disconnected' }
          } catch {
            return { name: s.name, status: 'unknown' }
          }
        })
        const statuses = await Promise.all(statusPromises)
        const statusMap = new Map(statuses.map(s => [s.name, s.status]))
        return servers.map(s => ({
          ...s,
          status: statusMap.get(s.name) || 'unknown'
        }))
      } catch {
        return servers.map(s => ({ ...s, status: 'unknown' }))
      }
    },
    staleTime: 30_000,
  })
}

export function useServerStatus() {
  return useQuery({
    queryKey: queryKeys.serverStatus(),
    queryFn: () => serverApi.status(),
    refetchInterval: 10_000,
  })
}

export function useAddServer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { name: string; host: string; port: number; isLocal: boolean }) =>
      serverApi.add(params.name, params.host, params.port, params.isLocal),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.servers })
    },
  })
}

export function useRemoveServer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => serverApi.remove(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.servers })
    },
  })
}

export function useConnectServer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => serverApi.connect(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.servers })
      qc.invalidateQueries({ queryKey: queryKeys.serverStatus() })
    },
  })
}

// ─── Workspace Queries ────────────────────────────────────────────────────────

export function useWorkspaces(serverId: number | undefined) {
  return useQuery({
    queryKey: queryKeys.workspaces(serverId ?? 0),
    queryFn: async () => {
      const serverName = await getServerNameById(serverId!)
      return workspaceApi.list(serverName)
    },
    enabled: !!serverId,
    staleTime: 10_000,
  })
}

// ─── Workspaces Tree (aggregated across all servers) ──────────────────────────

export interface TreePane {
  id: number
  title: string
  kind: string
  cwd: string | null
}

export interface TreeTile {
  id: string
  panes: TreePane[]
  focusedPane: number
  paneHeights: number[]
}

export interface TreeWorkspace {
  id: number
  name: string
  customName: boolean
  tiles: TreeTile[]
  tileWidths: number[]
  focusedTile: number
  focusedPaneId: number | null
}

export function useWorkspacesTree() {
  const { data: servers, isLoading: serversLoading } = useServers()

  const serverIds = (servers ?? []).map(s => s.id)

  const workspaceQueries = useQueries({
    queries: serverIds.map(sId => ({
      queryKey: queryKeys.workspaces(sId),
      queryFn: async () => {
        const serverName = await getServerNameById(sId)
        return workspaceApi.list(serverName)
      },
      enabled: true,
      staleTime: 10_000,
    })),
  })

  const allWorkspaces: WorkspaceInfo[] = workspaceQueries.flatMap(q => q.data ?? [])

  const wsIds = allWorkspaces.map(w => w.id)

  const paneQueries = useQueries({
    queries: wsIds.map(wId => ({
      queryKey: queryKeys.panes(wId),
      queryFn: () => paneApi.list(wId),
      enabled: true,
      staleTime: 10_000,
    })),
  })

  const allPanes: PaneInfo[] = paneQueries.flatMap(q => q.data ?? [])

  const isReady = !serversLoading && workspaceQueries.every(q => !q.isLoading) && paneQueries.every(q => !q.isLoading)

  // Build tree: group panes by workspace → column_idx
  const panesByWs = new Map<number, PaneInfo[]>()
  for (const p of allPanes) {
    const list = panesByWs.get(p.workspace_id) ?? []
    list.push(p)
    panesByWs.set(p.workspace_id, list)
  }

  const treeWorkspaces = allWorkspaces.map(ws => {
    const wsPanes = panesByWs.get(ws.id) ?? []

    const tileMap = new Map<number, PaneInfo[]>()
    for (const p of wsPanes) {
      const list = tileMap.get(p.column_idx) ?? []
      list.push(p)
      tileMap.set(p.column_idx, list)
    }

    const sortedTileIndices = Array.from(tileMap.keys()).sort((a, b) => a - b)
    const tiles: TreeTile[] = sortedTileIndices.map(tileIdx => {
      const panesInTile = tileMap.get(tileIdx)!
      panesInTile.sort((a, b) => a.row_idx - b.row_idx)
      return {
        id: `${ws.id}-${tileIdx}`,
        panes: panesInTile.map(p => ({
          id: p.id,
          kind: p.kind,
          title: p.name,
          cwd: p.cwd,
        })),
        focusedPane: 0,
        paneHeights: panesInTile.map(p => p.height ?? 1),
      }
    })

    const tileWidths = sortedTileIndices.map(tileIdx => {
      const panesInTile = tileMap.get(tileIdx)!
      return panesInTile[0]?.width ?? 0.5
    })

    return {
      id: ws.id,
      name: ws.name,
      customName: true,
      tiles,
      tileWidths,
      focusedTile: 0,
      focusedPaneId: ws.focused_pane_id,
    }
  })

  return { tree: treeWorkspaces, isReady }
}

// ─── Workspace Mutations ──────────────────────────────────────────────────────

export function useCreateWorkspace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: { serverId: number; name: string; cwd?: string; icon?: string }) => {
      const serverName = await getServerNameById(params.serverId)
      return workspaceApi.create(serverName, params.name, params.cwd, params.icon)
    },
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.workspaces(variables.serverId) })
    },
  })
}

export function useUpdateWorkspace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { id: number; name?: string; cwd?: string; icon?: string; focusedPaneId?: number | null }) =>
      workspaceApi.update(params.id, params.name, params.cwd, params.icon, params.focusedPaneId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workspaces'] })
    },
  })
}

export function useDeleteWorkspace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => workspaceApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workspaces'] })
    },
  })
}

// ─── Pane Queries ─────────────────────────────────────────────────────────────

export function usePanes(workspaceId: number | undefined) {
  return useQuery({
    queryKey: queryKeys.panes(workspaceId ?? 0),
    queryFn: () => paneApi.list(workspaceId!),
    enabled: !!workspaceId,
    staleTime: 10_000,
  })
}

export function useCreatePane() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: {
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
    }) => paneApi.create(params),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.panes(variables.workspace_id) })
    },
  })
}

export function useUpdatePane() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: {
      id: number
      name?: string
      cwd?: string
      status?: string
      width?: number
      height?: number
      column_idx?: number
      row_idx?: number
      position?: number
    }) => paneApi.update(params.id, params),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['panes'] })
    },
  })
}

export function useDeletePane() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => paneApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['panes'] })
    },
  })
}

// ─── Session Queries ──────────────────────────────────────────────────────────

export function useSession(serverId: number | undefined) {
  return useQuery({
    queryKey: queryKeys.session(serverId ?? 0),
    queryFn: () => sessionApi.load(serverId!),
    enabled: !!serverId,
    staleTime: Infinity,
  })
}

export function useSaveSession() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { serverId: number; data: string }) =>
      sessionApi.save(params.serverId, params.data),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.session(variables.serverId) })
    },
  })
}

// ─── Mise Queries ─────────────────────────────────────────────────────────────

export function useMiseEnv(cwd?: string) {
  return useQuery({
    queryKey: queryKeys.miseEnv(cwd),
    queryFn: () => miseApi.resolveEnv(cwd),
    staleTime: 60_000,
  })
}

export function useMiseTools(cwd?: string) {
  return useQuery({
    queryKey: queryKeys.miseTools(cwd),
    queryFn: () => miseApi.tools(cwd),
    staleTime: 30_000,
  })
}

export function useInstallMiseTool() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { name: string; version?: string }) =>
      miseApi.install(params.name, params.version),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['mise', 'tools'] })
    },
  })
}

export function useUninstallMiseTool() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { name: string; version: string }) =>
      miseApi.uninstall(params.name, params.version),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['mise', 'tools'] })
    },
  })
}

export function useInstallMiseAll() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (cwd?: string) => miseApi.installAll(cwd),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['mise', 'tools'] })
    },
  })
}
