import { useEffect, useMemo, useRef } from 'react'
import { QueryClient, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLayoutStore } from '@/store/layout-store'
import {
  projectApi,
  paneApi,
  tabApi,
  workspaceApi,
  WsConnection,
  requestWsToken,
  decodeJson,
  type CreatePaneArgs,
  type Event,
} from './api'
import { getBaseUrl, getCurrentUserUuid } from './api-client'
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

const MAX_WS_RETRIES = 3

export function useEventsWatcher() {
  const qc = useQueryClient()
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)

  useEffect(() => {
    if (!activeWorkspace) return

    let cancelled = false
    let ws: WsConnection | null = null
    let retryCount = 0

    async function tryConnect() {
      if (cancelled) return
      const baseUrl = getBaseUrl()
      if (!baseUrl) {
        setTimeout(tryConnect, 500)
        return
      }

      try {
        const token = await requestWsToken({
          kind: 'events',
          workspace_id: activeWorkspace.workspaceId,
        })

        if (cancelled) return

        ws = new WsConnection('/ws/events')
        ws.connect(
          token,
          (data) => {
            retryCount = 0
            try {
              const event = decodeJson<Event>(data as unknown as string)
              if (!event) return

              const eventType = event.event_type
              if (eventType === 'workspace_deleted') {
                try {
                  const payload = JSON.parse(event.payload)
                  const activeWs = useConnectionStore.getState().activeWorkspace
                  if (activeWs && payload.workspace_id === activeWs.workspaceId) {
                    useConnectionStore.getState().clearActiveWorkspace()
                  }
                } catch {
                  useConnectionStore.getState().clearActiveWorkspace()
                }
                return
              }

              if (eventType.startsWith('project')) {
                qc.invalidateQueries({ queryKey: ['projects'] })
              }
              if (eventType.startsWith('tab')) {
                qc.invalidateQueries({ queryKey: ['tabs'] })
              }
              if (eventType.startsWith('pane')) {
                try {
                  const payload = JSON.parse(event.payload)
                  if (payload.tab_id) {
                    qc.invalidateQueries({ queryKey: ['panes', payload.tab_id] })
                  }
                } catch {
                  qc.invalidateQueries({ queryKey: ['panes'] })
                }
              }

              // Handle addon status updates - refresh addon status data
              if (eventType === 'addon_status_updated') {
                try {
                  const payload = JSON.parse(event.payload)
                  window.dispatchEvent(new CustomEvent('addon_status_updated', { detail: payload }))
                } catch {
                  window.dispatchEvent(new CustomEvent('addon_status_updated', { detail: {} }))
                }
                qc.invalidateQueries({ queryKey: ['addons'] })
              }

              // Handle addon UI settings changes - refresh status bar and tab bar
              if (eventType === 'addon_ui_settings_changed') {
                try {
                  const payload = JSON.parse(event.payload)
                  window.dispatchEvent(new CustomEvent('addon_ui_settings_changed', { detail: payload }))
                } catch {
                  window.dispatchEvent(new CustomEvent('addon_ui_settings_changed', { detail: {} }))
                }
              }
            } catch (e) {
              console.error('[events] failed to decode event:', e)
            }
          },
          () => {
            useConnectionStore.getState().setWsConnected(true)
            retryCount = 0
          },
          () => {
            useConnectionStore.getState().setWsConnected(false)
            retryCount++
            if (retryCount >= MAX_WS_RETRIES) {
              console.warn(`[events] max retries (${MAX_WS_RETRIES}) reached, disconnecting`)
              useConnectionStore.getState().clearActiveWorkspace()
              return
            }
            console.log(`[events] WebSocket closed, reconnecting in 2s... (attempt ${retryCount}/${MAX_WS_RETRIES})`)
            setTimeout(() => {
              if (!cancelled && getBaseUrl()) {
                tryConnect()
              }
            }, 2000)
          },
        )
      } catch (e) {
        console.error('[events] failed to get WebSocket token:', e)
        if (!cancelled) {
          setTimeout(tryConnect, 2000)
        }
      }
    }

    tryConnect()

    return () => {
      cancelled = true
      ws?.close()
    }
  }, [qc, activeWorkspace])
}

// ─── Standalone mutation functions (for non-React contexts) ──────────────────

export async function createProject(name: string, cwd?: string, icon?: string) {
  const workspaceId = useConnectionStore.getState().activeWorkspace?.workspaceId
  const result = await projectApi.create(name, workspaceId, cwd, icon)
  invalidateQueries({ queryKey: ['projects'] })
  return result
}

export async function deleteProject(id: number) {
  await projectApi.delete(id)
  invalidateQueries({ queryKey: ['projects'] })
  invalidateQueries({ queryKey: ['panes'] })
}

export async function updateProject(id: number, name?: string, cwd?: string, icon?: string, pinned?: boolean, activeEnvironment?: number) {
  const result = await projectApi.update(id, name, cwd, icon, pinned, activeEnvironment)
  invalidateQueries({ queryKey: ['projects'] })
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
  invalidateQueries({ queryKey: queryKeys.panes(args.tab_id) })
  return result
}

export async function deletePane(id: number) {
  await paneApi.delete(id)
}

// ─── Query Keys ───────────────────────────────────────────────────────────────

export const queryKeys = {
  projects: ['projects'] as const,
  tabs: (projectId: number) => ['tabs', projectId] as const,
  panes: (tabId: number) => ['panes', tabId] as const,
  env: (projectId: number) => ['env', projectId] as const,
  tasks: (projectId: number) => ['tasks', projectId] as const,
} as const

// ─── Project Queries ────────────────────────────────────────────────────────

export function useProjects() {
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const workspaceId = activeWorkspace?.workspaceId
  return useQuery({
    queryKey: [...queryKeys.projects, workspaceId],
    queryFn: async () => {
      if (!getBaseUrl()) return []
      return projectApi.list(workspaceId)
    },
    enabled: !!workspaceId && !!getBaseUrl(),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

// ─── Projects Tree ─────────────────────────────────────────────────────────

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

export interface TreeProject {
  id: number
  name: string
  customName: boolean
  pinned: boolean
  tabs: TreeTab[]
  focusedTabId: number
  activeEnvironmentId: number | null
}

export function useProjectsTree() {
  const { data: allProjects, isLoading: projectsLoading } = useProjects()
  const focusedWs = useLayoutStore(s => s.focusedWs)
  const focusedTabId = useLayoutStore(s => s.projects[s.focusedWs]?.focusedTabId)

  const wsIds = useMemo(() => (allProjects ?? []).map((w: any) => w.id), [allProjects])

  const tabQueryConfigs = useMemo(() => wsIds.map((wId: number) => ({
    queryKey: queryKeys.tabs(wId),
    queryFn: () => tabApi.list(wId),
    enabled: !!getBaseUrl() && wsIds.length > 0,
    staleTime: 30_000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })), [wsIds])

  const tabQueries = useQueries({ queries: tabQueryConfigs })

  const tabsByWs = new Map<number, typeof allProjects extends (infer T)[] | undefined ? T[] : never>()
  for (let i = 0; i < wsIds.length; i++) {
    const tabs = tabQueries[i]?.data ?? []
    tabsByWs.set(wsIds[i]!, tabs as any)
  }

  const allTabs = Array.from(tabsByWs.values()).flat()

  const paneQueryConfigs = useMemo(() => {
    if (focusedTabId == null) return []
    return [{
      queryKey: queryKeys.panes(focusedTabId),
      queryFn: () => paneApi.listByTab(focusedTabId),
      enabled: !!getBaseUrl(),
      staleTime: 30_000,
      refetchOnMount: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }]
  }, [focusedTabId])

  const paneQueries = useQueries({ queries: paneQueryConfigs })
  const panesCacheRef = useRef(new Map<number, any[]>())

  if (focusedTabId != null && paneQueries[0]?.data) {
    panesCacheRef.current.set(focusedTabId, paneQueries[0].data)
  }

  const panesByTab = panesCacheRef.current

  const isReady = !projectsLoading
    && tabQueries.every(q => !q.isLoading)
    && paneQueries.every(q => !q.isLoading)

  const treeProjects = (allProjects ?? []).map((project: any) => {
    const wsTabs = tabsByWs.get(project.id) ?? []

    const treeTabs: TreeTab[] = (wsTabs as any[]).map(tab => {
      const tabPanes = panesByTab.get(tab.id) ?? []

      const tileMap = new Map<number, any[]>()
      for (const p of tabPanes) {
        const colIdx = p.column_idx ?? p.columnIdx ?? 0
        const list = tileMap.get(colIdx) ?? []
        list.push(p)
        tileMap.set(colIdx, list)
      }

      const sortedTileIndices = Array.from(tileMap.keys()).sort((a, b) => a - b)
      const tiles: TreeTile[] = sortedTileIndices.map(tileIdx => {
        const panesInTile = tileMap.get(tileIdx)!
        panesInTile.sort((a: any, b: any) => (a.row_idx ?? a.rowIdx ?? 0) - (b.row_idx ?? b.rowIdx ?? 0))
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
            updated_at: p.updated_at || p.updatedAt || '',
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
      id: project.id,
      name: project.name,
      customName: true,
      pinned: project.pinned,
      tabs: treeTabs,
      focusedTabId: treeTabs[0]?.id ?? 0,
      activeEnvironmentId: project.active_environment_id ?? null,
    }
  })

  return { tree: treeProjects, isReady }
}

// ─── Project Mutations ──────────────────────────────────────────────────────

export function useCreateProject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: { name: string; cwd?: string; icon?: string }) => {
      const workspaceId = useConnectionStore.getState().activeWorkspace?.workspaceId
      return projectApi.create(params.name, workspaceId, params.cwd, params.icon)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.projects })
    },
  })
}

export function useUpdateProject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { id: number; name?: string; cwd?: string; icon?: string; pinned?: boolean }) =>
      projectApi.update(params.id, params.name, params.cwd, params.icon, params.pinned),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['projects'] })
    },
  })
}

export function useDeleteProject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => projectApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['projects'] })
    },
  })
}

// ─── Pane Queries ─────────────────────────────────────────────────────────────

export function usePanes(tabId: number | undefined) {
  return useQuery({
    queryKey: queryKeys.panes(tabId ?? 0),
    queryFn: () => paneApi.listByTab(tabId!),
    enabled: !!tabId,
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
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.panes(variables.tab_id) })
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
    onSuccess: () => {},
  })
}

export function useDeletePane() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => paneApi.delete(id),
    onSuccess: () => {},
  })
}

// ─── Environment Queries ──────────────────────────────────────────────────────

export function useEnv(projectId: number | undefined) {
  return useQuery({
    queryKey: queryKeys.env(projectId ?? 0),
    queryFn: async () => {
      const { envApi } = await import('./api')
      return envApi.list(projectId!)
    },
    enabled: !!projectId,
    staleTime: 30_000,
  })
}

export function useSetEnv() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: { projectId: number; key: string; value: string; environment?: string }) => {
      const { envApi } = await import('./api')
      return envApi.set(params.projectId, params.key, params.value, params.environment)
    },
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.env(variables.projectId) })
    },
  })
}

export function useRemoveEnv() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: { projectId: number; key: string; environment?: string }) => {
      const { envApi } = await import('./api')
      return envApi.remove(params.projectId, params.key, params.environment)
    },
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.env(variables.projectId) })
    },
  })
}

// ─── Task Queries ─────────────────────────────────────────────────────────────

export function useTasks(projectId: number | undefined) {
  return useQuery({
    queryKey: queryKeys.tasks(projectId ?? 0),
    queryFn: async () => {
      const { tasksApi } = await import('./api')
      return tasksApi.list(projectId!)
    },
    enabled: !!projectId,
    staleTime: 10_000,
  })
}

export function useRunTask() {
  return useMutation({
    mutationFn: async (params: { projectId: number; name: string }) => {
      const { tasksApi } = await import('./api')
      return tasksApi.run(params.projectId, params.name)
    },
  })
}

// ─── Tab Queries ──────────────────────────────────────────────────────────

export function useTabs(projectId: number | undefined) {
  return useQuery({
    queryKey: queryKeys.tabs(projectId ?? 0),
    queryFn: () => tabApi.list(projectId!),
    enabled: !!projectId,
    staleTime: 10_000,
  })
}

export function useCreateTab() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { projectId: number; name: string; icon?: string }) =>
      tabApi.create(params.projectId, params.name, params.icon),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.tabs(variables.projectId) })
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
      qc.invalidateQueries({ queryKey: ['projects'] })
    },
  })
}

// ─── Workspace Queries ────────────────────────────────────────────────────

export const queryKeysWorkspaces = {
  workspaces: ['workspaces'] as const,
  workspace: (id: number) => ['workspace', id] as const,
}

export function useWorkspaces(enabled?: boolean) {
  return useQuery({
    queryKey: queryKeysWorkspaces.workspaces,
    queryFn: async () => {
      const res = await workspaceApi.list()
      return res ?? []
    },
    enabled: (enabled ?? true) && !!getBaseUrl(),
    staleTime: 0,
  })
}

export function useWorkspace(id: number | undefined) {
  return useQuery({
    queryKey: queryKeysWorkspaces.workspace(id!),
    queryFn: async () => {
      const res = await workspaceApi.get(id!)
      return res
    },
    enabled: id != null && !!getBaseUrl(),
    staleTime: 0,
  })
}

export function useCreateWorkspace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: { name: string }) => {
      return workspaceApi.create(params.name)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeysWorkspaces.workspaces })
    },
  })
}

export function useDeleteWorkspace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: number) => {
      await workspaceApi.delete(id)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeysWorkspaces.workspaces })
      qc.invalidateQueries({ queryKey: ['projects'] })
    },
  })
}
