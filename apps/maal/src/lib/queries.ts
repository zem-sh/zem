import { QueryClient, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  serverApi,
  workspaceApi,
  paneApi,
  sessionApi,
  miseApi,
  getLocalServerUuid,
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

export async function createWorkspace(name: string, cwd?: string, icon?: string) {
  const serverUuid = await getLocalServerUuid()
  const result = await workspaceApi.create(serverUuid, name, cwd, icon)
  invalidateQueries({ queryKey: ['workspaces'] })
  return result
}

export async function deleteWorkspace(uuid: string) {
  await workspaceApi.delete(uuid)
  invalidateQueries({ queryKey: ['workspaces'] })
  invalidateQueries({ queryKey: ['panes'] })
}

export async function updateWorkspace(uuid: string, name?: string, cwd?: string, icon?: string) {
  const result = await workspaceApi.update(uuid, name, cwd, icon)
  invalidateQueries({ queryKey: ['workspaces'] })
  return result
}

export async function createPane(args: CreatePaneArgs) {
  const result = await paneApi.create(args)
  invalidateQueries({ queryKey: ['panes'] })
  return result
}

export async function deletePane(uuid: string) {
  await paneApi.delete(uuid)
  invalidateQueries({ queryKey: ['panes'] })
}

// ─── Query Keys ───────────────────────────────────────────────────────────────

export const queryKeys = {
  servers: ['servers'] as const,
  serverStatus: () => [...queryKeys.servers, 'status'] as const,
  workspaces: (serverUuid: string) => ['workspaces', serverUuid] as const,
  panes: (workspaceUuid: string) => ['panes', workspaceUuid] as const,
  session: (serverUuid: string) => ['session', serverUuid] as const,
  miseEnv: (cwd?: string) => ['mise', 'env', cwd] as const,
  miseTools: (cwd?: string) => ['mise', 'tools', cwd] as const,
} as const

// ─── Server Queries ───────────────────────────────────────────────────────────

export function useServers() {
  return useQuery({
    queryKey: queryKeys.servers,
    queryFn: async () => {
      const servers = await serverApi.list()
      // Fetch status for each server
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
    mutationFn: (uuid: string) => serverApi.remove(uuid),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.servers })
    },
  })
}

export function useConnectServer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (uuid: string) => serverApi.connect(uuid),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.servers })
      qc.invalidateQueries({ queryKey: queryKeys.serverStatus() })
    },
  })
}

// ─── Workspace Queries ────────────────────────────────────────────────────────

export function useWorkspaces(serverUuid: string | undefined) {
  return useQuery({
    queryKey: queryKeys.workspaces(serverUuid ?? ''),
    queryFn: () => workspaceApi.list(serverUuid!),
    enabled: !!serverUuid,
    staleTime: 10_000,
  })
}

// ─── Workspaces Tree (aggregated across all servers) ──────────────────────────

export interface TreePane {
  uuid: string
  title: string
  kind: string
  cwd: string | null
}

export interface TreeTile {
  uuid: string
  panes: TreePane[]
  focusedPane: number
  paneHeights: number[]
}

export interface TreeWorkspace {
  uuid: string
  name: string
  customName: boolean
  tiles: TreeTile[]
  tileWidths: number[]
  focusedTile: number
}

export function useWorkspacesTree() {
  const { data: servers, isLoading: serversLoading } = useServers()

  const serverUuids = (servers ?? []).map(s => s.uuid)

  const workspaceQueries = useQueries({
    queries: serverUuids.map(sUuid => ({
      queryKey: queryKeys.workspaces(sUuid),
      queryFn: () => workspaceApi.list(sUuid),
      enabled: !!sUuid,
      staleTime: 10_000,
    })),
  })

  const allWorkspaces: WorkspaceInfo[] = workspaceQueries.flatMap(q => q.data ?? [])

  const wsUuids = allWorkspaces.map(w => w.uuid)

  const paneQueries = useQueries({
    queries: wsUuids.map(wUuid => ({
      queryKey: queryKeys.panes(wUuid),
      queryFn: () => paneApi.list(wUuid),
      enabled: !!wUuid,
      staleTime: 10_000,
    })),
  })

  const allPanes: PaneInfo[] = paneQueries.flatMap(q => q.data ?? [])

  const isReady = !serversLoading && workspaceQueries.every(q => !q.isLoading) && paneQueries.every(q => !q.isLoading)

  // Build tree: group panes by workspace → tile_index
  const panesByWs = new Map<string, PaneInfo[]>()
  for (const p of allPanes) {
    const list = panesByWs.get(p.workspace_uuid) ?? []
    list.push(p)
    panesByWs.set(p.workspace_uuid, list)
  }

  const treeWorkspaces = allWorkspaces.map(ws => {
    const wsPanes = panesByWs.get(ws.uuid) ?? []

    const tileMap = new Map<number, PaneInfo[]>()
    for (const p of wsPanes) {
      const list = tileMap.get(p.tile_index) ?? []
      list.push(p)
      tileMap.set(p.tile_index, list)
    }

    const sortedTileIndices = Array.from(tileMap.keys()).sort((a, b) => a - b)
    const tiles: TreeTile[] = sortedTileIndices.map(tileIdx => {
      const panesInTile = tileMap.get(tileIdx)!
      panesInTile.sort((a, b) => a.pane_index - b.pane_index)
      return {
        uuid: panesInTile[0]?.uuid ?? '',
        panes: panesInTile.map(p => ({
          uuid: p.uuid,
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
      uuid: ws.uuid,
      name: ws.name,
      customName: true,
      tiles,
      tileWidths,
      focusedTile: 0,
    }
  })

  return { tree: treeWorkspaces, isReady }
}

// ─── Workspace Mutations ──────────────────────────────────────────────────────

export function useCreateWorkspace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { serverUuid: string; name: string; cwd?: string; icon?: string }) =>
      workspaceApi.create(params.serverUuid, params.name, params.cwd, params.icon),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.workspaces(variables.serverUuid) })
    },
  })
}

export function useUpdateWorkspace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { uuid: string; name?: string; cwd?: string; icon?: string }) =>
      workspaceApi.update(params.uuid, params.name, params.cwd, params.icon),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workspaces'] })
    },
  })
}

export function useDeleteWorkspace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (uuid: string) => workspaceApi.delete(uuid),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workspaces'] })
    },
  })
}

// ─── Pane Queries ─────────────────────────────────────────────────────────────

export function usePanes(workspaceUuid: string | undefined) {
  return useQuery({
    queryKey: queryKeys.panes(workspaceUuid ?? ''),
    queryFn: () => paneApi.list(workspaceUuid!),
    enabled: !!workspaceUuid,
    staleTime: 10_000,
  })
}

export function useCreatePane() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: {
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
    }) => paneApi.create(params),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.panes(variables.workspace_uuid) })
    },
  })
}

export function useUpdatePane() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: {
      uuid: string
      name?: string
      cwd?: string
      status?: string
      width?: number
      height?: number
      tile_index?: number
      pane_index?: number
      position?: number
    }) => paneApi.update(params.uuid, params),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['panes'] })
    },
  })
}

export function useDeletePane() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (uuid: string) => paneApi.delete(uuid),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['panes'] })
    },
  })
}

// ─── Session Queries ──────────────────────────────────────────────────────────

export function useSession(serverUuid: string | undefined) {
  return useQuery({
    queryKey: queryKeys.session(serverUuid ?? ''),
    queryFn: () => sessionApi.load(serverUuid!),
    enabled: !!serverUuid,
    staleTime: Infinity,
  })
}

export function useSaveSession() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { serverUuid: string; data: string }) =>
      sessionApi.save(params.serverUuid, params.data),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.session(variables.serverUuid) })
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
