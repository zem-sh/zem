import { useEffect, useMemo, useRef } from 'react'
import { QueryClient, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLayoutStore, getActivePanes, getActiveColumns, applyLayoutSnapshot } from '@/store/layout-store'
import {
  projectApi,
  paneApi,
  tabApi,
  workspaceApi,
  presetApi,
  notificationApi,
  layoutApi,
  WsConnection,
  requestWsToken,
  decodeJson,
  type CreatePaneArgs,
  type Event,
  type LayoutSnapshot,
} from './api'
import { getBaseUrl, getCurrentUserUuid } from './api-client'
import { showHostNotification } from './notifications'
import { getConfig } from './config'
import { resolvePaneTitle } from './pane-title'
import { registerPanes } from './pane-setup'
import { useConnectionStore } from '@/store/connection-store'
import { usePresenceStore } from '@/store/presence-store'

// ─── Module-level QueryClient (set by main.tsx at boot) ───────────────────────

let _qc: QueryClient | null = null

export function setQueryClient(qc: QueryClient) {
  _qc = qc
}

export function getQueryClient(): QueryClient | null {
  return _qc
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

    // Single retry-scheduling function used by both the WS onClose handler
    // and the tryConnect catch block. This ensures retryCount is always
    // incremented consistently and max retries are enforced.
    function scheduleRetry() {
      if (cancelled) return
      retryCount++
      useConnectionStore.getState().setReconnecting(true, retryCount)
      if (retryCount >= MAX_WS_RETRIES) {
        console.warn(`[events] max retries (${MAX_WS_RETRIES}) reached, disconnecting`)
        useConnectionStore.getState().setReconnecting(false, 0)
        useConnectionStore.getState().clearActiveWorkspace()
        return
      }
      console.log(`[events] reconnecting in 2s... (attempt ${retryCount}/${MAX_WS_RETRIES})`)
      setTimeout(() => {
        if (!cancelled && getBaseUrl()) {
          tryConnect()
        }
      }, 2000)
    }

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

              // Live presence: which workspace members currently have the events socket open
              if (eventType === 'presence_changed') {
                try {
                  const payload = JSON.parse(event.payload)
                  const users = Array.isArray(payload.users) ? payload.users : []
                  usePresenceStore.getState().applyPresence(users)
                } catch { /* ignore malformed presence events */ }
                return
              }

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

              // Remote focus changes (editor focuses a project/tab/pane → viewers follow)
              if (eventType === 'project_focused' || eventType === 'tab_focused' || eventType === 'pane_focused') {
                try {
                  const payload = JSON.parse(event.payload)
                  const s = useLayoutStore.getState()
                  if (eventType === 'project_focused' && payload.project_id != null) {
                    const idx = s.projects.findIndex(p => p.id === payload.project_id)
                    if (idx >= 0) s.selectProject(idx)
                  } else if (eventType === 'tab_focused' && payload.tab_id != null) {
                    s.selectTab(payload.tab_id)
                  } else if (eventType === 'pane_focused' && payload.pane_id != null) {
                    s.focusPaneById(payload.pane_id, false)
                  }
                } catch { /* ignore malformed focus events */ }
                return
              }

              // Server-authoritative layout changes (any mutation) — apply the
              // snapshot directly so every client converges without a refetch.
              if (eventType === 'layout_changed') {
                try {
                  const payload = JSON.parse(event.payload)
                  if (payload.tab_id) {
                    applyLayoutSnapshot(payload as LayoutSnapshot)
                    qc.invalidateQueries({ queryKey: queryKeys.layout(payload.tab_id) })
                  }
                } catch { /* ignore malformed payload */ }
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
                    qc.invalidateQueries({ queryKey: queryKeys.layout(payload.tab_id) })
                  }
                } catch {
                  qc.invalidateQueries({ queryKey: ['panes'] })
                  qc.invalidateQueries({ queryKey: ['layout'] })
                }
              }

              if (eventType === 'notification_pushed' || eventType === 'notification_removed') {
                try {
                  const payload = JSON.parse(event.payload)
                  const wsId = useConnectionStore.getState().activeWorkspace?.workspaceId
                  const userUuid = getCurrentUserUuid()
                  if (wsId) {
                    qc.invalidateQueries({ queryKey: [...queryKeys.notifications, wsId, userUuid] })
                  }
                  // Show a toast for real-time notification (only when full details are present)
                  if (eventType === 'notification_pushed' && payload.title) {
                    if (getConfig().general.inAppNotifications !== false) window.dispatchEvent(new CustomEvent('show-toast', {
                      detail: {
                        title: payload.title,
                        description: payload.body || undefined,
                        status: payload.level === 'error' ? 'error' as const
                          : payload.level === 'warning' ? 'info' as const
                          : payload.level === 'success' ? 'success' as const
                          : 'info' as const,
                        duration: 5000,
                      }
                    }))
                    // The toast only covers a focused window; hand the rest to
                    // the host (browser notification or OS notification).
                    if (!payload.silent && getConfig().general.systemNotifications !== false) {
                      void showHostNotification({
                        title: payload.title,
                        body: payload.body || undefined,
                      })
                    }
                  }
                } catch {
                  qc.invalidateQueries({ queryKey: queryKeys.notifications })
                }
              }

              // Handle project working-directory changes - dispatch DOM event so
              // project settings dialogs showing the directory update live.
              if (eventType === 'project_cwd_changed') {
                try {
                  const payload = JSON.parse(event.payload)
                  window.dispatchEvent(new CustomEvent('project_cwd_changed', { detail: payload }))
                } catch { /* ignore malformed payload */ }
              }

              // Handle addon action updates - dispatch DOM event so status bar refreshes
              if (eventType === 'addon_action_updated') {
                try {
                  const payload = JSON.parse(event.payload)
                  window.dispatchEvent(new CustomEvent('addon_action_updated', { detail: payload }))
                } catch {
                  window.dispatchEvent(new CustomEvent('addon_action_updated', { detail: {} }))
                }
              }

              // Handle addon list changes (install/uninstall/update) - refresh the lightweight list and manifests
              if (eventType === 'addon_list_changed') {
                qc.invalidateQueries({ queryKey: ['addons'] })
                qc.invalidateQueries({ queryKey: ['addon-manifest'] })
                // Hot-reload the pane catalog: re-sync server-declared pane
                // kinds and load/unload pane bundles without a page reload.
                void registerPanes()
              }

              // Handle collection changes - refresh sidebar collections and pane grouping
              if (eventType === 'collections_changed') {
                window.dispatchEvent(new CustomEvent('collections_changed', { detail: {} }))
                qc.invalidateQueries({ queryKey: ['panes'] })
              }

              // Handle action position changes - refresh status bar and tab bar
              if (eventType === 'action_positions_changed') {
                try {
                  const payload = JSON.parse(event.payload)
                  window.dispatchEvent(new CustomEvent('action_positions_changed', { detail: payload }))
                } catch {
                  window.dispatchEvent(new CustomEvent('action_positions_changed', { detail: {} }))
                }
              }
            } catch (e) {
              console.error('[events] failed to decode event:', e)
            }
          },
          () => {
            useConnectionStore.getState().setWsConnected(true)
            useConnectionStore.getState().setReconnecting(false, 0)
            retryCount = 0
          },
          () => {
            useConnectionStore.getState().setWsConnected(false)
            scheduleRetry()
          },
        )
      } catch (e) {
        console.error('[events] failed to get WebSocket token:', e)
        if (!cancelled) {
          scheduleRetry()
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
  // Creating a project switches to it: focus is applied when the tree syncs it.
  useLayoutStore.getState().focusProjectById(result.id)
  invalidateQueries({ queryKey: ['projects'] })
  return result
}

export async function deleteProject(id: number) {
  await projectApi.delete(id)
  invalidateQueries({ queryKey: ['projects'] })
  invalidateQueries({ queryKey: ['panes'] })
}

export async function createTab(projectId: number, name: string, icon?: string) {
  const result = await tabApi.create(projectId, name, icon)
  invalidateQueries({ queryKey: ['tabs'] })
  // Focus the new tab directly on the store so it is selected before the
  // tree refetch commits (selectTab() would no-op on a tab it doesn't know).
  useLayoutStore.setState(s => ({
    projects: s.projects.map((w, wi) =>
      wi === s.focusedWs && w.id === projectId ? { ...w, focusedTabId: result.id } : w
    ),
  }))
  return result
}

export async function deleteTab(id: number) {
  await tabApi.delete(id)
  invalidateQueries({ queryKey: ['tabs'] })
  invalidateQueries({ queryKey: ['panes'] })
  invalidateQueries({ queryKey: ['projects'] })
}

export async function updateProject(id: number, name?: string, cwd?: string, icon?: string, pinned?: boolean, activeEnvironment?: number, color?: string) {
  const result = await projectApi.update(id, name, cwd, icon, pinned, activeEnvironment, color)
  invalidateQueries({ queryKey: ['projects'] })
  return result
}

export async function updateTab(id: number, name?: string, icon?: string, position?: number, pinned?: boolean) {
  const result = await tabApi.update(id, name, icon, position, pinned)
  invalidateQueries({ queryKey: ['tabs'] })
  return result
}

export async function updatePane(id: number, args?: { name?: string; cwd?: string; icon?: string; status?: string; pinned?: boolean }) {
  const result = await paneApi.update(id, args ? {
    name: args.name,
    cwd: args.cwd,
    icon: args.icon,
    status: args.status,
    pinned: args.pinned,
  } : undefined)
  invalidateQueries({ queryKey: ['panes'] })
  return result
}

/** The pane a create/split just produced: the server focuses new panes. */
function snapshotCreatedPaneId(snap: LayoutSnapshot): number {
  if (snap.focused_pane_id != null) return snap.focused_pane_id
  // Fallback: the pane that didn't exist before this mutation.
  const known = new Set<number>()
  const state = useLayoutStore.getState()
  for (const project of state.projects) {
    for (const tab of project.tabs) {
      for (const p of tab.panes) known.add(p.id)
    }
  }
  const created = snap.panes.find(p => !known.has(p.id))
  return created?.id ?? snap.panes[snap.panes.length - 1]?.id ?? 0
}

export async function createPane(args: CreatePaneArgs) {
  // The server owns layout semantics: a new pane goes into a fresh column at
  // the right of the tab (or right of `afterPaneId`'s column when set), and
  // the returned snapshot is applied directly.
  const snapshot = await layoutApi.createPane(args.tab_id, {
    kind: args.kind,
    name: args.name,
    width: args.width,
    extra: args.extra,
    afterPaneId: args.afterPaneId,
  })
  applyLayoutSnapshot(snapshot)
  return { id: snapshotCreatedPaneId(snapshot) }
}

/** Split the given pane's column: append a new pane below it. */
export async function splitPane(tabId: number, paneId: number, kind: string, name?: string, extra?: string) {
  const snapshot = await layoutApi.splitPane(tabId, paneId, { kind, name, extra })
  applyLayoutSnapshot(snapshot)
  return { id: snapshotCreatedPaneId(snapshot) }
}

export async function movePaneToTab(paneId: number, targetTabId: number) {
  const res = await layoutApi.movePaneToTab(paneId, targetTabId)
  // Refetch both affected tabs so the local store converges immediately; the
  // server also broadcasts `layout_changed` for each tab.
  for (const tabId of [res.source_tab_id, res.target_tab_id]) {
    if (tabId) {
      layoutApi.get(tabId).then(applyLayoutSnapshot).catch(() => {})
    }
  }
}

export async function deletePane(id: number) {
  // Locate the tab the pane lives in from the store's hydrated layout.
  const state = useLayoutStore.getState()
  let tabId: number | null = null
  outer: for (const project of state.projects) {
    for (const tab of project.tabs) {
      if (tab.panes.some(p => p.id === id)) {
        tabId = tab.id
        break outer
      }
    }
  }

  if (tabId == null) {
    // Pane not hydrated yet — fall back to the legacy endpoint and refresh
    // every layout so any orphaned column the engine would have collapsed is
    // corrected by the refetch.
    await paneApi.delete(id)
    invalidateQueries({ queryKey: ['panes'] })
    invalidateQueries({ queryKey: ['layout'] })
    return
  }

  const snapshot = await layoutApi.closePane(tabId, id)
  applyLayoutSnapshot(snapshot)
  invalidateQueries({ queryKey: ['panes'] })
}

export type PresetKind = 'workspace' | 'project' | 'tab' | 'pane'

export async function savePreset(kind: PresetKind, id: number, name: string) {
  const result = await presetApi.save(name, kind, [id])
  invalidateQueries({ queryKey: ['presets'] })
  return result
}

export async function togglePanePinned(id: number, pinned: boolean) {
  const result = await paneApi.update(id, { pinned })
  invalidateQueries({ queryKey: ['panes'] })
  return result
}

export async function clonePane(id: number) {
  const result = await paneApi.clone(id)
  invalidateQueries({ queryKey: ['panes'] })
  invalidateQueries({ queryKey: ['tabs'] })
  invalidateQueries({ queryKey: ['projects'] })
  return result
}

export async function cloneTab(id: number) {
  const result = await tabApi.clone(id)
  invalidateQueries({ queryKey: ['tabs'] })
  invalidateQueries({ queryKey: ['panes'] })
  invalidateQueries({ queryKey: ['projects'] })
  return result
}

export async function cloneProject(id: number) {
  const result = await projectApi.clone(id)
  invalidateQueries({ queryKey: ['projects'] })
  invalidateQueries({ queryKey: ['tabs'] })
  invalidateQueries({ queryKey: ['panes'] })
  return result
}

export async function cloneWorkspace(id: number) {
  const result = await workspaceApi.clone(id)
  invalidateQueries({ queryKey: queryKeysWorkspaces.workspaces })
  invalidateQueries({ queryKey: queryKeys.projects })
  return result
}

// ─── Query Keys ───────────────────────────────────────────────────────────────

export const queryKeys = {
  projects: ['projects'] as const,
  tabs: (projectId: number) => ['tabs', projectId] as const,
  panes: (tabId: number) => ['panes', tabId] as const,
  layout: (tabId: number) => ['layout', tabId] as const,
  env: (projectId: number) => ['env', projectId] as const,
  tasks: (projectId: number) => ['tasks', projectId] as const,
  notifications: ['notifications'] as const,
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
  collections: string[]
  pinned: boolean
  status: string
  extra?: Record<string, unknown>
  updated_at: string
}

export interface TreeTile {
  /** The real server-side column id. */
  id: number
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
  /** The pane this tab had focused last. */
  focusedPaneId: number | null
}

export interface TreeProject {
  id: number
  name: string
  icon: string | null
  /** Sidebar background color (may include alpha). `null`/`"transparent"` = none. */
  color: string | null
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

  // The layout snapshot is the authoritative source for a tab's columns and
  // panes. Load the selected tab for each project so expanding another
  // project in the sidebar doesn't wait for it to become the active project.
  const layoutQueryConfigs = useMemo(() => {
    return (allProjects ?? []).flatMap((project: any, projectIndex: number) => {
      const tabs = tabsByWs.get(project.id) ?? []
      const selectedTabId = projectIndex === focusedWs
        ? focusedTabId ?? project.focused_tab_id ?? tabs[0]?.id
        : project.focused_tab_id ?? tabs[0]?.id
      if (selectedTabId == null) return []
      return [{
        queryKey: queryKeys.layout(selectedTabId),
        queryFn: () => layoutApi.get(selectedTabId),
        enabled: !!getBaseUrl(),
        staleTime: 30_000,
        refetchOnMount: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      }]
    })
  }, [allProjects, tabsByWs, focusedWs, focusedTabId])

  const layoutQueries = useQueries({ queries: layoutQueryConfigs })
  const snapshotsCacheRef = useRef(new Map<number, LayoutSnapshot>())

  for (const query of layoutQueries) {
    if (query.data) snapshotsCacheRef.current.set(query.data.tab_id, query.data)
  }

  const snapshotByTab = snapshotsCacheRef.current

  const isReady = !projectsLoading
    && tabQueries.every(q => !q.isLoading)
    && layoutQueries.every(q => !q.isLoading)

  const treeProjects = (allProjects ?? []).map((project: any) => {
    const wsTabs = tabsByWs.get(project.id) ?? []

    const treeTabs: TreeTab[] = (wsTabs as any[]).map(tab => {
      const snap = snapshotByTab.get(tab.id)
      const tabPanes = snap?.panes ?? []
      const columns = snap?.columns ?? []

      // Group panes by their real column id; unplaced panes (future floating
      // engine) fall back to a synthetic tile keyed off the negative pane id.
      const paneGroups = new Map<number, any[]>()
      for (const p of tabPanes) {
        const key = p.column_id ?? -p.id
        const list = paneGroups.get(key) ?? []
        list.push(p)
        paneGroups.set(key, list)
      }
      for (const list of paneGroups.values()) {
        list.sort((a: any, b: any) => (a.row_idx ?? 0) - (b.row_idx ?? 0))
      }

      const toTreePane = (p: any): TreePane => ({
        id: p.id,
        kind: p.kind,
        // The server resolves the effective display name/icon (manual
        // user value → addon-set temp value → kind fallback); the client
        // only ever sees the resolved result, never the temp fields
        // themselves, and does no resolution of its own.
        title: resolvePaneTitle({ title: p.resolved_name, kind: p.kind }),
        icon: p.resolved_icon ?? p.icon ?? null,
        cwd: p.cwd || null,
        collections: p.collections ?? [],
        pinned: p.pinned ?? false,
        status: p.status || 'unknown',
        extra: p.extra && typeof p.extra === 'object' ? p.extra : undefined,
        updated_at: p.updated_at || p.updatedAt || '',
      })

      const tiles: TreeTile[] = []
      const tileWidths: number[] = []
      const columnIds = new Set(columns.map(c => c.id))
      for (const col of columns) {
        const panesInTile = paneGroups.get(col.id) ?? []
        tiles.push({
          id: col.id,
          panes: panesInTile.map(toTreePane),
          focusedPane: 0,
          paneHeights: panesInTile.map((p: any) => p.height ?? 1),
        })
        tileWidths.push(col.width)
      }
      // Unplaced panes (no column yet) get a synthetic trailing tile.
      for (const [key, panesInTile] of paneGroups) {
        if (columnIds.has(key)) continue
        tiles.push({
          id: key,
          panes: panesInTile.map(toTreePane),
          focusedPane: 0,
          paneHeights: panesInTile.map((p: any) => p.height ?? 1),
        })
        tileWidths.push(panesInTile[0]?.width ?? 0.5)
      }

      return {
        id: tab.id,
        name: tab.name,
        tiles,
        tileWidths,
        focusedTile: 0,
        focusedPaneId: tab.focused_pane_id ?? null,
      }
    })

    return {
      id: project.id,
      name: project.name,
      icon: project.icon ?? null,
      color: project.color ?? null,
      customName: true,
      pinned: project.pinned,
      tabs: treeTabs,
      // The project remembers its focused tab; fall back to the first one.
      focusedTabId: project.focused_tab_id ?? treeTabs[0]?.id ?? 0,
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
    mutationFn: (params: { id: number; name?: string; cwd?: string; icon?: string; pinned?: boolean; color?: string }) =>
      projectApi.update(params.id, params.name, params.cwd, params.icon, params.pinned, undefined, params.color),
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

export function useUpdatePane() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: {
      id: number
      name?: string
      cwd?: string
      icon?: string
      status?: string
    }) => paneApi.update(params.id, {
      name: params.name,
      cwd: params.cwd,
      icon: params.icon,
      status: params.status,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['panes'] })
    },
  })
}

export function useDeletePane() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: number) => {
      await deletePane(id)
    },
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
    onSuccess: (data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.tabs(variables.projectId) })
      // Set focusedTabId directly on the store's project so that when
      // ProjectsProvider syncs the new tree data it preserves the focus.
      // selectTab() runs synchronously before the store has the new tab,
      // so it would silently no-op.
      useLayoutStore.setState(s => ({
        projects: s.projects.map((w, wi) =>
          wi === s.focusedWs && w.id === variables.projectId
            ? { ...w, focusedTabId: data.id }
            : w
        ),
      }))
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
    mutationFn: async (params: { name: string; baseDirectory?: string | null }) => {
      return workspaceApi.create(params.name, params.baseDirectory)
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

export function useRenameWorkspace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: { id: number; name: string }) => {
      await workspaceApi.rename(params.id, params.name)
    },
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeysWorkspaces.workspaces })
      qc.invalidateQueries({ queryKey: queryKeysWorkspaces.workspace(variables.id) })
    },
  })
}

export function useSetWorkspaceBaseDirectory() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: { id: number; baseDirectory: string | null }) => {
      await workspaceApi.setBaseDirectory(params.id, params.baseDirectory)
    },
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeysWorkspaces.workspaces })
      qc.invalidateQueries({ queryKey: queryKeysWorkspaces.workspace(variables.id) })
    },
  })
}

export function useLockWorkspace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: number) => {
      await workspaceApi.lock(id)
    },
    onSuccess: (_data, id) => {
      qc.invalidateQueries({ queryKey: queryKeysWorkspaces.workspaces })
      qc.invalidateQueries({ queryKey: queryKeysWorkspaces.workspace(id) })
    },
  })
}

export function useUnlockWorkspace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: number) => {
      await workspaceApi.unlock(id)
    },
    onSuccess: (_data, id) => {
      qc.invalidateQueries({ queryKey: queryKeysWorkspaces.workspaces })
      qc.invalidateQueries({ queryKey: queryKeysWorkspaces.workspace(id) })
    },
  })
}

export function useWorkspaceUsers(id: number | undefined) {
  return useQuery({
    queryKey: ['workspace-users', id],
    queryFn: async () => {
      return workspaceApi.listUsers(id!)
    },
    enabled: id != null,
  })
}

export function useAddWorkspaceUser() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: { id: number; userId: string; role: string }) => {
      await workspaceApi.addUser(params.id, params.userId, params.role)
    },
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: ['workspace-users', variables.id] })
    },
  })
}

export function useRemoveWorkspaceUser() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: { id: number; userId: string }) => {
      await workspaceApi.removeUser(params.id, params.userId)
    },
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: ['workspace-users', variables.id] })
    },
  })
}

// ─── Notification Queries ─────────────────────────────────────────────────

export function useNotifications() {
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const workspaceId = activeWorkspace?.workspaceId
  const userUuid = getCurrentUserUuid()

  return useQuery({
    queryKey: [...queryKeys.notifications, workspaceId, userUuid],
    queryFn: async () => {
      if (!workspaceId) return []
      const scoped = await notificationApi.list({ scope_type: 'workspace', scope_id: workspaceId, for_user: userUuid || undefined })
      const global = await notificationApi.list({ scope_type: 'global', for_user: userUuid || undefined })
      // Each scope comes back newest-first, but concatenating them is not: a
      // workspace notification would outrank a newer global one. `created_at`
      // is SQLite's fixed `YYYY-MM-DD HH:MM:SS`, so lexical order is
      // chronological; `id` breaks ties within the same second.
      return [...scoped, ...global].sort((a, b) =>
        a.created_at === b.created_at ? b.id - a.id : a.created_at < b.created_at ? 1 : -1
      )
    },
    enabled: !!workspaceId,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

export function useMarkNotificationRead() {
  const qc = useQueryClient()
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const workspaceId = activeWorkspace?.workspaceId
  const userUuid = getCurrentUserUuid()
  return useMutation({
    mutationFn: (id: number) => notificationApi.markRead(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [...queryKeys.notifications, workspaceId, userUuid] })
    },
  })
}

export function useRemoveNotification() {
  const qc = useQueryClient()
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const workspaceId = activeWorkspace?.workspaceId
  const userUuid = getCurrentUserUuid()
  return useMutation({
    mutationFn: (id: number) => notificationApi.remove(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [...queryKeys.notifications, workspaceId, userUuid] })
    },
  })
}

export function useMarkAllNotificationsRead() {
  const qc = useQueryClient()
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const workspaceId = activeWorkspace?.workspaceId
  const userUuid = getCurrentUserUuid()
  return useMutation({
    mutationFn: () => notificationApi.markAllRead(),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [...queryKeys.notifications, workspaceId, userUuid] })
    },
  })
}
