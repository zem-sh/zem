import { QueryClient, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  serverApi,
  workspaceApi,
  paneApi,
  tabApi,
  sessionApi,
  type WorkspaceInfo,
  type PaneInfo,
  type TabInfo,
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

export async function updateWorkspace(id: number, name?: string, cwd?: string, icon?: string) {
  const result = await workspaceApi.update(id, name, cwd, icon)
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
  tabs: (workspaceId: number) => ['tabs', workspaceId] as const,
  panes: (tabId: number) => ['panes', tabId] as const,
  session: (serverId: number) => ['session', serverId] as const,
  env: (workspaceId: number) => ['env', workspaceId] as const,
  tasks: (workspaceId: number) => ['tasks', workspaceId] as const,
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

export interface TreeTab {
  id: number
  name: string
  tiles: TreeTile[]
  tileWidths: number[]
  focusedTile: number
}

export interface TreeWorkspace {
  id: number
  name: string
  customName: boolean
  tabs: TreeTab[]
  focusedTabId: number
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

  // Fetch tabs for each workspace
  const tabQueries = useQueries({
    queries: wsIds.map(wId => ({
      queryKey: queryKeys.tabs(wId),
      queryFn: () => tabApi.list(wId),
      enabled: true,
      staleTime: 10_000,
    })),
  })

  // Build a map of workspace_id -> tabs
  const tabsByWs = new Map<number, TabInfo[]>()
  for (let i = 0; i < wsIds.length; i++) {
    const tabs = tabQueries[i]?.data ?? []
    tabsByWs.set(wsIds[i]!, tabs)
  }

  // Collect all tab IDs
  const allTabs = Array.from(tabsByWs.values()).flat()
  const tabIds = allTabs.map(t => t.id)

  // Fetch panes for each tab
  const paneQueries = useQueries({
    queries: tabIds.map(tId => ({
      queryKey: queryKeys.panes(tId),
      queryFn: () => paneApi.listByTab(tId),
      enabled: true,
      staleTime: 10_000,
    })),
  })

  // Build a map of tab_id -> panes
  const panesByTab = new Map<number, PaneInfo[]>()
  for (let i = 0; i < tabIds.length; i++) {
    const panes = paneQueries[i]?.data ?? []
    panesByTab.set(tabIds[i]!, panes)
  }

  const isReady = !serversLoading
    && workspaceQueries.every(q => !q.isLoading)
    && tabQueries.every(q => !q.isLoading)
    && paneQueries.every(q => !q.isLoading)

  // Build tree: workspace → tabs → tiles (columns)
  const treeWorkspaces = allWorkspaces.map(ws => {
    const wsTabs = tabsByWs.get(ws.id) ?? []

    const treeTabs: TreeTab[] = wsTabs.map(tab => {
      const tabPanes = panesByTab.get(tab.id) ?? []

      const tileMap = new Map<number, PaneInfo[]>()
      for (const p of tabPanes) {
        const list = tileMap.get(p.column_idx) ?? []
        list.push(p)
        tileMap.set(p.column_idx, list)
      }

      const sortedTileIndices = Array.from(tileMap.keys()).sort((a, b) => a - b)
      const tiles: TreeTile[] = sortedTileIndices.map(tileIdx => {
        const panesInTile = tileMap.get(tileIdx)!
        panesInTile.sort((a, b) => a.row_idx - b.row_idx)
        return {
          id: `${tab.id}-${tileIdx}`,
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
        id: tab.id,
        name: tab.name,
        tiles,
        tileWidths,
        focusedTile: 0,
      }
    })

    return {
      id: ws.id,
      name: ws.name,
      customName: true,
      tabs: treeTabs,
      focusedTabId: treeTabs[0]?.id ?? 0,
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
    mutationFn: (params: { id: number; name?: string; cwd?: string; icon?: string }) =>
      workspaceApi.update(params.id, params.name, params.cwd, params.icon),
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

export function usePanes(tabId: number | undefined) {
  return useQuery({
    queryKey: queryKeys.panes(tabId ?? 0),
    queryFn: () => paneApi.listByTab(tabId!),
    enabled: !!tabId,
    staleTime: 10_000,
  })
}

export function useCreatePane() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: {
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
    }) => paneApi.create(params),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['panes'] })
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

export function useSession(serverId: string | number | undefined) {
  return useQuery({
    queryKey: queryKeys.session(typeof serverId === 'number' ? serverId : 0),
    queryFn: () => sessionApi.load(serverId!),
    enabled: serverId != null,
    staleTime: Infinity,
  })
}

export function useSaveSession() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { serverId: string | number; data: string }) =>
      sessionApi.save(params.serverId, params.data),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.session(typeof variables.serverId === 'number' ? variables.serverId : 0) })
    },
  })
}

// ─── Environment Queries ──────────────────────────────────────────────────────

export function useEnv(workspaceId: number | undefined) {
  return useQuery({
    queryKey: queryKeys.env(workspaceId ?? 0),
    queryFn: async () => {
      const { envApi } = await import('./api')
      return envApi.list(workspaceId!)
    },
    enabled: !!workspaceId,
    staleTime: 30_000,
  })
}

export function useSetEnv() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: { workspaceId: number; key: string; value: string; environment?: string }) => {
      const { envApi } = await import('./api')
      return envApi.set(params.workspaceId, params.key, params.value, params.environment)
    },
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.env(variables.workspaceId) })
    },
  })
}

export function useRemoveEnv() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: { workspaceId: number; key: string; environment?: string }) => {
      const { envApi } = await import('./api')
      return envApi.remove(params.workspaceId, params.key, params.environment)
    },
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.env(variables.workspaceId) })
    },
  })
}

// ─── Task Queries ─────────────────────────────────────────────────────────────

export function useTasks(workspaceId: number | undefined) {
  return useQuery({
    queryKey: queryKeys.tasks(workspaceId ?? 0),
    queryFn: async () => {
      const { tasksApi } = await import('./api')
      return tasksApi.list(workspaceId!)
    },
    enabled: !!workspaceId,
    staleTime: 10_000,
  })
}

export function useRunTask() {
  return useMutation({
    mutationFn: async (params: { workspaceId: number; name: string }) => {
      const { tasksApi } = await import('./api')
      return tasksApi.run(params.workspaceId, params.name)
    },
  })
}

// ─── Tab Queries ──────────────────────────────────────────────────────────

export function useTabs(workspaceId: number | undefined) {
  return useQuery({
    queryKey: queryKeys.tabs(workspaceId ?? 0),
    queryFn: () => tabApi.list(workspaceId!),
    enabled: !!workspaceId,
    staleTime: 10_000,
  })
}

export function useCreateTab() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { workspaceId: number; name: string; icon?: string }) =>
      tabApi.create(params.workspaceId, params.name, params.icon),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.tabs(variables.workspaceId) })
    },
  })
}

export function useUpdateTab() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { id: number; name?: string; icon?: string; position?: number }) =>
      tabApi.update(params.id, params.name, params.icon, params.position),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tabs'] })
    },
  })
}

export function useDeleteTab() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => tabApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tabs'] })
      qc.invalidateQueries({ queryKey: ['panes'] })
    },
  })
}
