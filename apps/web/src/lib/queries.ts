import { useEffect } from 'react'
import { QueryClient, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  workspaceApi,
  paneApi,
  tabApi,
  sessionApi,
  type CreatePaneArgs,
} from './api'
import { getClient, hasClient } from './connect-client'
import { useConnectionStore } from '@/store/connection-store'

// ─── Module-level QueryClient (set by main.tsx at boot) ───────────────────────

let _qc: QueryClient | null = null

export function setQueryClient(qc: QueryClient) {
  _qc = qc
}

export function invalidateQueries(options: { queryKey: readonly unknown[] }) {
  _qc?.invalidateQueries(options)
}

// ─── Event-driven updates via ConnectRPC streaming ───────────────────────────

export function useEventsWatcher() {
  const qc = useQueryClient()

  useEffect(() => {
    let cancelled = false
    let stream: any = null

    async function watchEvents() {
      if (!hasClient()) return

      try {
        const client = getClient()
        stream = client.watchEvents({})
        for await (const response of stream) {
          if (cancelled) break
          const event = response.event
          if (!event) continue

          const eventType = event.eventType
          if (eventType.endsWith('_focused')) continue

          if (eventType.startsWith('workspace')) {
            qc.invalidateQueries({ queryKey: ['workspaces'] })
          }
          if (eventType.startsWith('tab')) {
            qc.invalidateQueries({ queryKey: ['tabs'] })
          }
          if (eventType.startsWith('pane')) {
            try {
              const payload = JSON.parse(event.payload)
              const tabId = payload?.tab_id
              if (tabId != null && eventType !== 'pane_deleted') {
                qc.invalidateQueries({ queryKey: queryKeys.panes(tabId) })
              } else {
                qc.invalidateQueries({ queryKey: ['panes'] })
              }
            } catch {
              qc.invalidateQueries({ queryKey: ['panes'] })
            }
          }
        }
      } catch (e) {
        if (!cancelled) {
          console.error('[events] watch failed:', e)
        }
      }
    }

    watchEvents()

    return () => {
      cancelled = true
      stream?.return?.()
    }
  }, [qc])
}

// ─── Standalone mutation functions (for non-React contexts) ──────────────────

export async function createWorkspace(name: string, cwd?: string, icon?: string) {
  const result = await workspaceApi.create(name, cwd, icon)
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
  const result = await paneApi.update(id, args ? {
    name: args.name,
    cwd: args.cwd,
    status: args.status,
    width: args.width,
    height: args.height,
    columnIdx: args.column_idx,
    rowIdx: args.row_idx,
    position: args.position,
  } : undefined)
  invalidateQueries({ queryKey: ['panes'] })
  return result
}

export async function createPane(args: CreatePaneArgs) {
  const result = await paneApi.create({
    tabId: args.tab_id,
    kind: args.kind,
    name: args.name,
    cwd: args.cwd,
    icon: args.icon,
    description: args.description,
    width: args.width,
    height: args.height,
    position: args.position,
    columnIdx: args.column_idx,
    rowIdx: args.row_idx,
    extra: args.extra,
  })
  invalidateQueries({ queryKey: ['panes'] })
  return result
}

export async function deletePane(id: number) {
  await paneApi.delete(id)
  invalidateQueries({ queryKey: ['panes'] })
}

// ─── Query Keys ───────────────────────────────────────────────────────────────

export const queryKeys = {
  workspaces: ['workspaces'] as const,
  tabs: (workspaceId: number) => ['tabs', workspaceId] as const,
  panes: (tabId: number) => ['panes', tabId] as const,
  env: (workspaceId: number) => ['env', workspaceId] as const,
  tasks: (workspaceId: number) => ['tasks', workspaceId] as const,
} as const

// ─── Workspace Queries ────────────────────────────────────────────────────────

export function useWorkspaces() {
  const activeSession = useConnectionStore(s => s.activeSession)
  const sessionId = activeSession?.sessionId
  return useQuery({
    queryKey: queryKeys.workspaces,
    queryFn: async () => {
      if (!hasClient()) return []
      return workspaceApi.list(sessionId)
    },
    enabled: !!sessionId && hasClient(),
    staleTime: 0,
    refetchOnMount: true,
  })
}

// ─── Workspaces Tree ─────────────────────────────────────────────────────────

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
  const { data: allWorkspaces, isLoading: workspacesLoading } = useWorkspaces()

  const wsIds = (allWorkspaces ?? []).map((w: any) => w.id)

  const tabQueries = useQueries({
    queries: wsIds.map((wId: number) => ({
      queryKey: queryKeys.tabs(wId),
      queryFn: () => tabApi.list(wId),
      enabled: hasClient() && wsIds.length > 0,
      staleTime: 30_000,
    })),
  })

  const tabsByWs = new Map<number, typeof allWorkspaces extends (infer T)[] | undefined ? T[] : never>()
  for (let i = 0; i < wsIds.length; i++) {
    const tabs = tabQueries[i]?.data ?? []
    tabsByWs.set(wsIds[i]!, tabs as any)
  }

  const allTabs = Array.from(tabsByWs.values()).flat()
  const tabIds = allTabs.map((t: any) => t.id)

  const paneQueries = useQueries({
    queries: tabIds.map(tId => ({
      queryKey: queryKeys.panes(tId),
      queryFn: () => paneApi.listByTab(tId),
      enabled: hasClient() && tabIds.length > 0,
      staleTime: 30_000,
    })),
  })

  const panesByTab = new Map<number, any[]>()
  for (let i = 0; i < tabIds.length; i++) {
    const panes = paneQueries[i]?.data ?? []
    panesByTab.set(tabIds[i]!, panes)
  }

  const isReady = !workspacesLoading
    && tabQueries.every(q => !q.isLoading)
    && paneQueries.every(q => !q.isLoading)

  const treeWorkspaces = (allWorkspaces ?? []).map((ws: any) => {
    const wsTabs = tabsByWs.get(ws.id) ?? []

    const treeTabs: TreeTab[] = (wsTabs as any[]).map(tab => {
      const tabPanes = panesByTab.get(tab.id) ?? []

      const tileMap = new Map<number, any[]>()
      for (const p of tabPanes) {
        const list = tileMap.get(p.columnIdx) ?? []
        list.push(p)
        tileMap.set(p.columnIdx, list)
      }

      const sortedTileIndices = Array.from(tileMap.keys()).sort((a, b) => a - b)
      const tiles: TreeTile[] = sortedTileIndices.map(tileIdx => {
        const panesInTile = tileMap.get(tileIdx)!
        panesInTile.sort((a: any, b: any) => a.rowIdx - b.rowIdx)
        return {
          id: `${tab.id}-${tileIdx}`,
          panes: panesInTile.map((p: any) => ({
            id: p.id,
            kind: p.kind,
            title: p.name,
            icon: p.icon || null,
            cwd: p.cwd || null,
            collection: p.collection || null,
            status: p.status || 'unknown',
            updated_at: p.updatedAt || '',
          })),
          focusedPane: 0,
          paneHeights: panesInTile.map((p: any) => p.height ?? 1),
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
    mutationFn: async (params: { name: string; cwd?: string; icon?: string }) => {
      return workspaceApi.create(params.name, params.cwd, params.icon)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.workspaces })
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
    }) => paneApi.create({
      tabId: params.tab_id,
      kind: params.kind,
      name: params.name,
      cwd: params.cwd,
      icon: params.icon,
      description: params.description,
      width: params.width,
      height: params.height,
      position: params.position,
      columnIdx: params.column_idx,
      rowIdx: params.row_idx,
      extra: params.extra,
    }),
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
    }) => paneApi.update(params.id, {
      name: params.name,
      cwd: params.cwd,
      status: params.status,
      width: params.width,
      height: params.height,
      columnIdx: params.column_idx,
      rowIdx: params.row_idx,
      position: params.position,
    }),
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

// ─── Session Queries ────────────────────────────────────────────────────────

export const queryKeysSessions = {
  sessions: ['sessions'] as const,
  session: (id: number) => ['session', id] as const,
}

export function useSessions() {
  return useQuery({
    queryKey: queryKeysSessions.sessions,
    queryFn: async () => {
      const res = await sessionApi.list()
      return res ?? []
    },
    enabled: hasClient(),
    staleTime: 0,
  })
}

export function useCreateSession() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: { name: string }) => {
      return sessionApi.create(params.name)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeysSessions.sessions })
    },
  })
}

export function useDeleteSession() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: number) => {
      await sessionApi.delete(id)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeysSessions.sessions })
      qc.invalidateQueries({ queryKey: ['workspaces'] })
    },
  })
}
