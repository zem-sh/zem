import { useEffect, useMemo, useRef } from 'react'
import { QueryClient, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidatePaneVariables } from '@zem-sh/pane'
import { useLayoutStore, getActivePanes, getActiveColumns, applyLayoutSnapshot } from '@/store/layout-store'
import {
  sessionApi,
  paneApi,
  tabApi,
  presetApi,
  notificationApi,
  layoutApi,
  WsConnection,
  requestWsToken,
  decodeJson,
  type CreatePaneArgs,
  type Event,
  type LayoutSnapshot,
  type PaneLayoutState,
} from './api'
import { getBaseUrl, getCurrentUserUuid } from './api-client'
import { showHostNotification } from './notifications'
import { playNotificationSound } from './notification-sound'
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

// A server restart routinely outlasts a couple of retries, and an app that
// stopped listening stays dead until someone reloads it — so the socket keeps
// retrying with a capped backoff until it is back.
const WS_RETRY_BASE_MS = 1000
const WS_RETRY_MAX_MS = 5000

export function useEventsWatcher(serverId?: string) {
  const qc = useQueryClient()
  // Only the focused server's events drive global UI state (presence,
  // layout focus); background watchers just refresh per-server query data.
  const isFocusedServer = serverId == null
  useEffect(() => {
    let cancelled = false
    let ws: WsConnection | null = null
    let retryCount = 0
    let retryTimer: ReturnType<typeof setTimeout> | null = null

    // Single retry-scheduling function used by both the WS onClose handler
    // and the tryConnect catch block. This ensures retryCount is always
    // incremented consistently and every failure comes back here.
    function scheduleRetry() {
      if (cancelled) return
      retryCount++
      useConnectionStore.getState().setReconnecting(true, retryCount)
      const delay = Math.min(WS_RETRY_BASE_MS * 2 ** (retryCount - 1), WS_RETRY_MAX_MS)
      console.log(`[events] reconnecting in ${delay}ms... (attempt ${retryCount})`)
      retryTimer = setTimeout(() => {
        retryTimer = null
        if (!cancelled && (serverId != null || getBaseUrl())) {
          tryConnect()
        }
      }, delay)
    }

    async function tryConnect() {
      if (cancelled) return
      if (serverId == null) {
        const baseUrl = getBaseUrl()
        if (!baseUrl) {
          setTimeout(tryConnect, 500)
          return
        }
      }

      try {
        const token = await requestWsToken({ kind: 'events' }, serverId)

        if (cancelled) return

        ws = new WsConnection('/ws/events', serverId)
        ws.connect(
          token,
          (data) => {
            retryCount = 0
            try {
              const event = decodeJson<Event>(data as unknown as string)
              if (!event) return

              const eventType = event.event_type

              // The addon reload replaced the code behind the pane bundles.
              // The pane runtime only re-registers its cached module for
              // addon_list_changed, so reload the app to fetch the new bundle
              // that matches the restarted addon.
              if (eventType === 'addon_reloaded') {
                if (isFocusedServer) window.location.reload()
                return
              }

              // Live presence: which users currently have the events socket open
              if (eventType === 'presence_changed') {
                if (!isFocusedServer) return
                try {
                  const payload = JSON.parse(event.payload)
                  const users = Array.isArray(payload.users) ? payload.users : []
                  usePresenceStore.getState().applyPresence(users)
                } catch { /* ignore malformed presence events */ }
                return
              }

              // Remote focus changes (editor focuses a session/tab/pane → viewers follow)
              if (eventType === 'session_focused' || eventType === 'tab_focused' || eventType === 'pane_focused') {
                if (!isFocusedServer) return
                try {
                  const payload = JSON.parse(event.payload)
                  const s = useLayoutStore.getState()
                  if (eventType === 'session_focused' && payload.session_id != null) {
                    const idx = s.sessions.findIndex(p => p.id === payload.session_id)
                    // Only act on a real change: selecting the session we are
                    // already on would re-trigger the layout auto-save that
                    // persists focus, bouncing a write back to the server.
                    if (idx >= 0 && idx !== s.focusedWs) s.selectSession(idx)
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

              // Variables and environments. Panes never see server events, so
              // the shared pane package is told to re-resolve; panes on screen
              // always belong to the focused server, which is the one the
              // variable transport points at.
              if (
                eventType === 'variable_updated' ||
                eventType === 'variable_deleted' ||
                eventType === 'environment_changed' ||
                eventType === 'environment_created' ||
                eventType === 'environment_deleted'
              ) {
                if (!isFocusedServer) return
                let sessionId: number | undefined
                try {
                  const payload = JSON.parse(event.payload)
                  if (typeof payload.session_id === 'number') sessionId = payload.session_id
                } catch { /* malformed payload: refresh every pane */ }
                invalidatePaneVariables({ sessionId })
                // A created or deleted environment changes the list every
                // session picker shows, and a switch changes the session row.
                qc.invalidateQueries({ queryKey: ['environments'] })
                if (sessionId != null) {
                  qc.invalidateQueries({ queryKey: queryKeys.env(sessionId) })
                  qc.invalidateQueries({ queryKey: ['sessions'] })
                }
                return
              }

              if (eventType.startsWith('session')) {
                qc.invalidateQueries({ queryKey: ['sessions'] })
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
                  qc.invalidateQueries({ queryKey: queryKeys.notifications })
                  // Show a toast for real-time notification (only when full details are present)
                  if (eventType === 'notification_pushed' && payload.title) {
                    // Silent notifications are muted: no sound and no native
                    // alert. They still land in the notification list.
                    if (!payload.silent && getConfig().general.notificationSound !== false) {
                      playNotificationSound(getConfig().general.notificationSoundId)
                    }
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

              // Handle session working-directory changes - dispatch DOM event so
              // session settings dialogs showing the directory update live.
              if (eventType === 'session_cwd_changed') {
                try {
                  const payload = JSON.parse(event.payload)
                  window.dispatchEvent(new CustomEvent('session_cwd_changed', { detail: payload }))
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
                // Non-react-query consumers (command palette catalog) listen for this.
                window.dispatchEvent(new CustomEvent('addon_list_changed', { detail: {} }))
                // Hot-reload the pane catalog: re-sync server-declared pane
                // kinds and load/unload pane bundles without a page reload.
                void registerPanes()
              }

              // Handle collection changes - refresh sidebar collections and pane grouping
              if (eventType === 'collections_changed') {
                window.dispatchEvent(new CustomEvent('collections_changed', { detail: {} }))
                qc.invalidateQueries({ queryKey: ['panes'] })
              }

              // Handle task run lifecycle - refresh the task status menu badge and history
              if (eventType === 'task_run_started' || eventType === 'task_run_finished') {
                qc.invalidateQueries({ queryKey: ['task-runs'] })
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
            if (isFocusedServer) {
              useConnectionStore.getState().setWsConnected(true)
              useConnectionStore.getState().setReconnecting(false, 0)
            }
            retryCount = 0
            // A (re)connected server may have changed collections while the
            // socket was down (e.g. a server restart or manifest sync). Refetch
            // so the sidebar does not keep stale enabled states.
            window.dispatchEvent(new CustomEvent('collections_changed', { detail: {} }))
          },
          () => {
            if (isFocusedServer) useConnectionStore.getState().setWsConnected(false)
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
      if (retryTimer) clearTimeout(retryTimer)
      ws?.close()
    }
  }, [qc, serverId, isFocusedServer])
}

// ─── Standalone mutation functions (for non-React contexts) ──────────────────

export async function createSession(name: string, cwd?: string, icon?: string) {
  const result = await sessionApi.create(name, cwd, icon)
  // Creating a session switches to it: focus is applied when the tree syncs it.
  useLayoutStore.getState().focusSessionById(result.id)
  invalidateQueries({ queryKey: ['sessions'] })
  return result
}

export async function deleteSession(id: number) {
  await sessionApi.delete(id)
  invalidateQueries({ queryKey: ['sessions'] })
  invalidateQueries({ queryKey: ['panes'] })
}

export async function createTab(sessionId: number, name: string, icon?: string) {
  const result = await tabApi.create(sessionId, name, icon)
  invalidateQueries({ queryKey: ['tabs'] })
  // Focus the new tab directly on the store so it is selected before the
  // tree refetch commits (selectTab() would no-op on a tab it doesn't know).
  useLayoutStore.setState(s => ({
    sessions: s.sessions.map((w, wi) =>
      wi === s.focusedWs && w.id === sessionId ? { ...w, focusedTabId: result.id } : w
    ),
  }))
  return result
}

export async function deleteTab(id: number) {
  await tabApi.delete(id)
  invalidateQueries({ queryKey: ['tabs'] })
  invalidateQueries({ queryKey: ['panes'] })
  invalidateQueries({ queryKey: ['sessions'] })
}

export async function updateSession(id: number, name?: string, cwd?: string, icon?: string, pinned?: boolean, activeEnvironment?: number, color?: string) {
  const result = await sessionApi.update(id, name, cwd, icon, pinned, activeEnvironment, color)
  invalidateQueries({ queryKey: ['sessions'] })
  invalidateQueries({ queryKey: ['panes'] })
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
  for (const session of state.sessions) {
    for (const tab of session.tabs) {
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
  outer: for (const session of state.sessions) {
    for (const tab of session.tabs) {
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

export type PresetKind = 'session' | 'tab' | 'pane'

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
  invalidateQueries({ queryKey: ['sessions'] })
  return result
}

export async function cloneTab(id: number) {
  const result = await tabApi.clone(id)
  invalidateQueries({ queryKey: ['tabs'] })
  invalidateQueries({ queryKey: ['panes'] })
  invalidateQueries({ queryKey: ['sessions'] })
  return result
}

export async function cloneSession(id: number) {
  const result = await sessionApi.clone(id)
  invalidateQueries({ queryKey: ['sessions'] })
  invalidateQueries({ queryKey: ['tabs'] })
  invalidateQueries({ queryKey: ['panes'] })
  return result
}

// ─── Query Keys ───────────────────────────────────────────────────────────────

export const queryKeys = {
  sessions: ['sessions'] as const,
  tabs: (sessionId: number) => ['tabs', sessionId] as const,
  panes: (tabId: number) => ['panes', tabId] as const,
  layout: (tabId: number) => ['layout', tabId] as const,
  env: (sessionId: number) => ['env', sessionId] as const,
  environments: (sessionId: number) => ['environments', sessionId] as const,
  tasks: (sessionId: number) => ['tasks', sessionId] as const,
  taskRuns: (sessionId: number) => ['task-runs', sessionId] as const,
  notifications: ['notifications'] as const,
} as const

// ─── Session Queries ────────────────────────────────────────────────────────

export function useSessions() {
  return useQuery({
    queryKey: queryKeys.sessions,
    queryFn: async () => {
      if (!getBaseUrl()) return []
      return sessionApi.list()
    },
    enabled: !!getBaseUrl(),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

/** Sessions of a specific (possibly non-focused) server, for sidebar sections. */
export function useSessionsForServer(serverId: string | null) {
  return useQuery({
    queryKey: ['sessions', serverId],
    queryFn: () => sessionApi.list(serverId!),
    enabled: serverId != null,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

// ─── Sessions Tree ─────────────────────────────────────────────────────────

export interface TreePane {
  id: number
  title: string
  kind: string
  icon: string | null
  cwd: string | null
  description?: string | null
  collections: string[]
  pinned: boolean
  status: string
  extra?: Record<string, unknown>
  /** Engine-owned layout state (minimized, floating rect). */
  layout_state?: PaneLayoutState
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

export interface TreeSession {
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

export function useSessionsTree() {
  const { data: allSessions, isLoading: sessionsLoading } = useSessions()
  const focusedWs = useLayoutStore(s => s.focusedWs)
  const focusedTabId = useLayoutStore(s => s.sessions[s.focusedWs]?.focusedTabId)

  const wsIds = useMemo(() => (allSessions ?? []).map((w: any) => w.id), [allSessions])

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

  const tabsByWs = new Map<number, typeof allSessions extends (infer T)[] | undefined ? T[] : never>()
  for (let i = 0; i < wsIds.length; i++) {
    const tabs = tabQueries[i]?.data ?? []
    tabsByWs.set(wsIds[i]!, tabs as any)
  }

  const allTabs = Array.from(tabsByWs.values()).flat()

  // The layout snapshot is the authoritative source for a tab's columns and
  // panes. Load the selected tab for each session so expanding another
  // session in the sidebar doesn't wait for it to become the active session.
  const layoutQueryConfigs = useMemo(() => {
    return (allSessions ?? []).flatMap((session: any, sessionIndex: number) => {
      const tabs = tabsByWs.get(session.id) ?? []
      const selectedTabId = sessionIndex === focusedWs
        ? focusedTabId ?? session.focused_tab_id ?? tabs[0]?.id
        : session.focused_tab_id ?? tabs[0]?.id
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
  }, [allSessions, tabsByWs, focusedWs, focusedTabId])

  const layoutQueries = useQueries({ queries: layoutQueryConfigs })
  const snapshotsCacheRef = useRef(new Map<number, LayoutSnapshot>())

  for (const query of layoutQueries) {
    if (query.data) snapshotsCacheRef.current.set(query.data.tab_id, query.data)
  }

  const snapshotByTab = snapshotsCacheRef.current

  const isReady = !sessionsLoading
    && tabQueries.every(q => !q.isLoading)
    && layoutQueries.every(q => !q.isLoading)

  const treeSessions = (allSessions ?? []).map((session: any) => {
    const wsTabs = tabsByWs.get(session.id) ?? []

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
        description: p.description ?? null,
        collections: p.collections ?? [],
        pinned: p.pinned ?? false,
        status: p.status || 'unknown',
        extra: p.extra && typeof p.extra === 'object' ? p.extra : undefined,
        layout_state: p.layout_state,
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
      id: session.id,
      name: session.name,
      icon: session.icon ?? null,
      color: session.color ?? null,
      customName: true,
      pinned: session.pinned,
      tabs: treeTabs,
      // The session remembers its focused tab; fall back to the first one.
      focusedTabId: session.focused_tab_id ?? treeTabs[0]?.id ?? 0,
      activeEnvironmentId: session.active_environment_id ?? null,
    }
  })

  return { tree: treeSessions, isReady }
}

// ─── Session Mutations ──────────────────────────────────────────────────────

export function useCreateSession() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: { name: string; cwd?: string; icon?: string }) => {
      return sessionApi.create(params.name, params.cwd, params.icon)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.sessions })
    },
  })
}

export function useUpdateSession() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { id: number; name?: string; cwd?: string; icon?: string; pinned?: boolean; color?: string }) =>
      sessionApi.update(params.id, params.name, params.cwd, params.icon, params.pinned, undefined, params.color),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sessions'] })
    },
  })
}

export function useDeleteSession() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => sessionApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sessions'] })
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

export function useEnv(sessionId: number | undefined) {
  return useQuery({
    queryKey: queryKeys.env(sessionId ?? 0),
    queryFn: async () => {
      const { envApi } = await import('./api')
      return envApi.list(sessionId!)
    },
    enabled: !!sessionId,
    staleTime: 30_000,
  })
}

/** A session's environments, kept current by the `environment_*` events. */
export function useEnvironments(sessionId: number | undefined) {
  return useQuery({
    queryKey: queryKeys.environments(sessionId ?? 0),
    queryFn: async () => {
      const { environmentApi } = await import('./api')
      return environmentApi.list(sessionId!)
    },
    enabled: !!sessionId,
    staleTime: 30_000,
  })
}

export function useSetEnv() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: { sessionId: number; key: string; value: string; environment?: string }) => {
      const { envApi } = await import('./api')
      return envApi.set(params.sessionId, params.key, params.value, params.environment)
    },
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.env(variables.sessionId) })
    },
  })
}

export function useRemoveEnv() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: { sessionId: number; key: string; environment?: string }) => {
      const { envApi } = await import('./api')
      return envApi.remove(params.sessionId, params.key, params.environment)
    },
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.env(variables.sessionId) })
    },
  })
}

// ─── Task Queries ─────────────────────────────────────────────────────────────

export function useTasks(sessionId: number | undefined) {
  return useQuery({
    queryKey: queryKeys.tasks(sessionId ?? 0),
    queryFn: async () => {
      const { tasksApi } = await import('./api')
      return tasksApi.list(sessionId!)
    },
    enabled: !!sessionId,
    staleTime: 10_000,
  })
}

export function useRunTask() {
  return useMutation({
    mutationFn: async (params: { sessionId: number; name: string }) => {
      const { tasksApi } = await import('./api')
      return tasksApi.run(params.sessionId, params.name)
    },
  })
}

// ─── Tab Queries ──────────────────────────────────────────────────────────

export function useTabs(sessionId: number | undefined) {
  return useQuery({
    queryKey: queryKeys.tabs(sessionId ?? 0),
    queryFn: () => tabApi.list(sessionId!),
    enabled: !!sessionId,
    staleTime: 10_000,
  })
}

export function useCreateTab() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { sessionId: number; name: string; icon?: string }) =>
      tabApi.create(params.sessionId, params.name, params.icon),
    onSuccess: (data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.tabs(variables.sessionId) })
      // Set focusedTabId directly on the store's session so that when
      // SessionsProvider syncs the new tree data it preserves the focus.
      // selectTab() runs synchronously before the store has the new tab,
      // so it would silently no-op.
      useLayoutStore.setState(s => ({
        sessions: s.sessions.map((w, wi) =>
          wi === s.focusedWs && w.id === variables.sessionId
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
      qc.invalidateQueries({ queryKey: ['sessions'] })
    },
  })
}

// ─── Notification Queries ─────────────────────────────────────────────────

export function useNotifications() {
  const userUuid = getCurrentUserUuid()

  return useQuery({
    queryKey: [...queryKeys.notifications, userUuid],
    queryFn: async () => {
      return notificationApi.list({ scope_type: 'global', for_user: userUuid || undefined })
    },
    enabled: !!getBaseUrl(),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

export function useMarkNotificationRead() {
  const qc = useQueryClient()
  const userUuid = getCurrentUserUuid()
  return useMutation({
    mutationFn: (id: number) => notificationApi.markRead(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [...queryKeys.notifications, userUuid] })
    },
  })
}

export function useRemoveNotification() {
  const qc = useQueryClient()
  const userUuid = getCurrentUserUuid()
  return useMutation({
    mutationFn: (id: number) => notificationApi.remove(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [...queryKeys.notifications, userUuid] })
    },
  })
}

export function useMarkAllNotificationsRead() {
  const qc = useQueryClient()
  const userUuid = getCurrentUserUuid()
  return useMutation({
    mutationFn: () => notificationApi.markAllRead(),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [...queryKeys.notifications, userUuid] })
    },
  })
}
