import { useEffect } from 'react'
import { QueryClient, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import {
  connectionApi,
  workspaceApi,
  paneApi,
  tabApi,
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

// ─── Event-driven updates ───────────────────────────────────────────────────

export function useEventsWatcher() {
  const qc = useQueryClient()

  useEffect(() => {
    invoke('watch_events').catch(() => {})

    const eventTypes = [
      'workspace_created', 'workspace_deleted', 'workspace_focused',
      'tab_created', 'tab_updated', 'tab_deleted', 'tab_focused',
      'pane_created', 'pane_updated', 'pane_deleted', 'pane_focused',
    ]

    const unlistenFns = eventTypes.map(eventType =>
      listen(eventType, (event) => {
        if (eventType.endsWith('_focused')) return
        if (eventType.startsWith('workspace')) {
          qc.invalidateQueries({ queryKey: ['workspaces'] })
        }
        if (eventType.startsWith('tab')) {
          qc.invalidateQueries({ queryKey: ['tabs'] })
        }
        if (eventType.startsWith('pane')) {
          const payload = event.payload as Record<string, unknown> | undefined
          const tabId = payload && typeof payload === 'object' ? (payload as { tab_id?: number }).tab_id : undefined
          if (tabId != null && eventType !== 'pane_deleted') {
            qc.invalidateQueries({ queryKey: queryKeys.panes(tabId) })
          } else {
            qc.invalidateQueries({ queryKey: ['panes'] })
          }
        }
      })
    )

    return () => {
      unlistenFns.forEach(fn => fn.then(unlisten => unlisten()))
    }
  }, [qc])
}

// ─── Standalone mutation functions (for non-React contexts) ──────────────────

let _localConnectionName: string | null = null

export async function getLocalConnectionName(): Promise<string> {
  if (_localConnectionName != null) return _localConnectionName
  const connections = await connectionApi.list()
  const local = connections.find(s => s.name === 'local')
  if (!local) {
    const created = await connectionApi.add('local', '127.0.0.1:50051', '00000000-0000-0000-0000-000000000000')
    _localConnectionName = created.name
    return created.name
  }
  _localConnectionName = local.name
  return local.name
}

export async function getConnectionNameByName(name: string): Promise<string> {
  const connections = await connectionApi.list()
  const conn = connections.find(s => s.name === name)
  if (!conn) throw new Error(`connection '${name}' not found`)
  return conn.name
}

export async function createWorkspace(name: string, cwd?: string, icon?: string) {
  const connectionName = await getLocalConnectionName()
  const result = await workspaceApi.create(connectionName, name, cwd, icon)
  invalidateQueries({ queryKey: ['workspaces'] })
  return result
}

export async function deleteWorkspace(id: number) {
  await workspaceApi.delete(id)
  invalidateQueries({ queryKey: ['workspaces'] })
  invalidateQueries({ queryKey: ['panes'] })
}

export async function updateWorkspace(id: number, name?: string, cwd?: string, icon?: string, pinned?: boolean, activeEnvironment?: number) {
  const result = await workspaceApi.update(id, name, cwd, icon, pinned, activeEnvironment)
  invalidateQueries({ queryKey: ['workspaces'] })
  return result
}

export async function updateTab(id: number, name?: string, icon?: string, position?: number, pinned?: boolean) {
  const result = await tabApi.update(id, name, icon, position, pinned)
  invalidateQueries({ queryKey: ['tabs'] })
  return result
}

export async function updatePane(id: number, args?: { name?: string; cwd?: string; status?: string; width?: number; height?: number; column_idx?: number; row_idx?: number; position?: number; collection?: string }) {
  const result = await paneApi.update(id, args)
  invalidateQueries({ queryKey: ['panes'] })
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
  connections: ['connections'] as const,
  connectionStatus: () => [...queryKeys.connections, 'status'] as const,
  workspaces: (connectionName: string) => ['workspaces', connectionName] as const,
  tabs: (workspaceId: number) => ['tabs', workspaceId] as const,
  panes: (tabId: number) => ['panes', tabId] as const,
  env: (workspaceId: number) => ['env', workspaceId] as const,
  tasks: (workspaceId: number) => ['tasks', workspaceId] as const,
} as const

// ─── Connection Queries ─────────────────────────────────────────────────────

export function useConnections() {
  return useQuery({
    queryKey: queryKeys.connections,
    queryFn: async () => {
      const connections = await connectionApi.list()
      return connections
    },
    staleTime: 30_000,
  })
}

export function useConnectionStatus() {
  return useQuery({
    queryKey: queryKeys.connectionStatus(),
    queryFn: () => connectionApi.status(),
    staleTime: 30_000,
  })
}

export function useAddConnection() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { name: string; address: string; user: string }) =>
      connectionApi.add(params.name, params.address, params.user),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.connections })
    },
  })
}

export function useRemoveConnection() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => connectionApi.remove(name),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.connections })
    },
  })
}

// ─── Workspace Queries ────────────────────────────────────────────────────────

export function useWorkspaces(connectionName: string | undefined) {
  return useQuery({
    queryKey: queryKeys.workspaces(connectionName ?? ''),
    queryFn: async () => {
      return workspaceApi.list(connectionName!)
    },
    enabled: !!connectionName,
    staleTime: 10_000,
  })
}

// ─── Workspaces Tree (aggregated across all connections) ──────────────────────

export interface TreePane {
  id: number
  title: string
  kind: string
  icon: string | null
  cwd: string | null
  collection: string | null
  status: string
  updated_at: string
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
  pinned: boolean
  tabs: TreeTab[]
  focusedTabId: number
}

export function useWorkspacesTree() {
  const { data: connections, isLoading: connectionsLoading } = useConnections()

  const connectionNames = (connections ?? []).map(s => s.name)

  const workspaceQueries = useQueries({
    queries: connectionNames.map(cName => ({
      queryKey: queryKeys.workspaces(cName),
      queryFn: async () => {
        return workspaceApi.list(cName)
      },
      enabled: true,
      staleTime: 30_000,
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
      staleTime: 30_000,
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
      staleTime: 30_000,
    })),
  })

  // Build a map of tab_id -> panes
  const panesByTab = new Map<number, PaneInfo[]>()
  for (let i = 0; i < tabIds.length; i++) {
    const panes = paneQueries[i]?.data ?? []
    panesByTab.set(tabIds[i]!, panes)
  }

  const isReady = !connectionsLoading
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
            icon: p.icon,
            cwd: p.cwd,
            collection: p.collection,
            status: p.status,
            updated_at: p.updated_at,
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
      pinned: ws.pinned,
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
    mutationFn: async (params: { connectionName: string; name: string; cwd?: string; icon?: string }) => {
      return workspaceApi.create(params.connectionName, params.name, params.cwd, params.icon)
    },
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.workspaces(variables.connectionName) })
    },
  })
}

export function useUpdateWorkspace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { id: number; name?: string; cwd?: string; icon?: string; pinned?: boolean }) =>
      workspaceApi.update(params.id, params.name, params.cwd, params.icon, params.pinned),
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
    mutationFn: (params: { id: number; name?: string; icon?: string; position?: number; pinned?: boolean }) =>
      tabApi.update(params.id, params.name, params.icon, params.position, params.pinned),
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
      qc.invalidateQueries({ queryKey: ['workspaces'] })
    },
  })
}
