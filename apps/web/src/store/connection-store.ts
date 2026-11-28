import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { userApi, sessionApi } from '@/lib/api'
import { registerServerCredentials, unregisterServerCredentials, setDefaultServerId, setBaseUrl, setCurrentUserUuid } from '@/lib/api-client'
import { useLayoutStore } from './layout-store'
import { useSettingsStore } from './settings-store'
import { readConfig } from '@/lib/platform'
import { getHostConnections, refreshHostConnections } from '@/lib/connections-bridge'

export async function loadAppearanceFromConfig(): Promise<void> {
  try {
    const raw = await readConfig()
    if (!raw) return
    const config = JSON.parse(raw)
    const appearance = config?.appearance
    if (!appearance) return

    const updates: Record<string, unknown> = {}
    if (appearance.active_pane_opacity != null) updates.activePaneOpacity = appearance.active_pane_opacity
    if (appearance.inactive_pane_opacity != null) updates.inactivePaneOpacity = appearance.inactive_pane_opacity
    if (Object.keys(updates).length > 0) {
      useSettingsStore.setState(updates)
    }
  } catch (e) {
    console.warn('[config] load appearance failed:', e)
  }
}

// ─── Server Config ────────────────────────────────────────────────────────────

export interface ServerConfig {
  id: string
  name: string
  address: string
  /**
   * Bearer token, and only for a server that is not on this machine. A local
   * server recognises the connection by its socket, so it needs no credential.
   */
  token?: string
  /** Identity the server reported for us (`/api/auth/whoami`). Never typed in. */
  uuid: string
  isLocal: boolean
  /**
   * How the server classified us: `local`, `tailnet` or `token`. Drives which
   * controls make sense — there is no credential to revoke on a local one.
   */
  transport?: string
  connected: boolean
  lastConnected?: string
}

// ─── Servers menu (popup open state, shared by footer trigger and sidebar) ──

interface ServersMenuState {
  open: boolean
  setOpen: (open: boolean) => void
}

export const useServersMenuStore = create<ServersMenuState>()((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}))

// ─── Store ────────────────────────────────────────────────────────────────

interface ConnectionState {
  servers: ServerConfig[]
  /** Servers currently connected (authed + events socket live). */
  connectedServerIds: string[]
  /** The server new/un-scoped requests and the layout editor act on. */
  activeServerId: string | null
  canEdit: boolean
  username: string | null
  wsConnected: boolean
  reconnecting: boolean
  retryCount: number

  addServer: (server: Omit<ServerConfig, 'id' | 'connected'>) => string
  updateServer: (id: string, updates: Partial<ServerConfig>) => void
  removeServer: (id: string) => void
  setActiveServer: (id: string | null) => void
  getActiveServer: () => ServerConfig | null
  setConnected: (id: string, connected: boolean) => void
  connect: (id: string) => void
  disconnect: (id: string) => void
  getServer: (id: string) => ServerConfig | null
  connectedServers: () => ServerConfig[]

  setWsConnected: (connected: boolean) => void
  setReconnecting: (reconnecting: boolean, retryCount?: number) => void
}

export const useConnectionStore = create<ConnectionState>()(    persist(
    (set, get) => ({
      servers: [],
      connectedServerIds: [],
      activeServerId: null,
      canEdit: true,
      username: null,
      wsConnected: false,
      reconnecting: false,
      retryCount: 0,

      addServer: (server) => {
        const id = crypto.randomUUID()
        const newServer: ServerConfig = { ...server, id, connected: false }
        set((state) => ({
          servers: [...state.servers, newServer],
          activeServerId: state.activeServerId ?? id,
        }))
        return id
      },

      updateServer: (id, updates) => {
        set((state) => ({
          servers: state.servers.map((s) => (s.id === id ? { ...s, ...updates } : s)),
        }))
      },

      removeServer: (id) => {
        unregisterServerCredentials(id)
        set((state) => {
          const servers = state.servers.filter((s) => s.id !== id)
          const connectedServerIds = state.connectedServerIds.filter((x) => x !== id)
          return {
            servers,
            connectedServerIds,
            activeServerId:
              state.activeServerId === id
                ? connectedServerIds[0] ?? servers[0]?.id ?? null
                : state.activeServerId,
          }
        })
      },

      setActiveServer: (id) => {
        set({ activeServerId: id })
        // Point the module-global default credentials at the newly focused
        // server so un-scoped API calls, pane runtimes and late subscribers
        // resolve against it.
        if (id == null) {
          setDefaultServerId(null)
          setBaseUrl('')
          setCurrentUserUuid('')
        } else {
          const server = get().servers.find(s => s.id === id)
          if (server) {
            registerServerCredentials(id, server.address, { token: server.token, uuid: server.uuid })
            setDefaultServerId(id)
            setBaseUrl(server.address)
            setCurrentUserUuid(server.uuid)
          }
        }
      },

      getActiveServer: () => {
        const state = get()
        return state.servers.find((s) => s.id === state.activeServerId) ?? null
      },

      setConnected: (id, connected) => {
        set((state) => ({
          servers: state.servers.map((s) =>
            s.id === id
              ? {
                  ...s,
                  connected,
                  lastConnected: connected ? new Date().toISOString() : s.lastConnected,
                }
              : s
          ),
          connectedServerIds: connected
            ? state.connectedServerIds.includes(id)
              ? state.connectedServerIds
              : [...state.connectedServerIds, id]
            : state.connectedServerIds.filter((x) => x !== id),
          activeServerId:
            !connected && state.activeServerId === id
              ? state.connectedServerIds.find((x) => x !== id) ?? null
              : state.activeServerId,
        }))
      },

      connect: (id) => get().setConnected(id, true),
      disconnect: (id) => get().setConnected(id, false),

      getServer: (id) => get().servers.find((s) => s.id === id) ?? null,
      connectedServers: () => {
        const state = get()
        return state.connectedServerIds
          .map((id) => state.servers.find((s) => s.id === id))
          .filter((s): s is ServerConfig => s != null)
      },

      setWsConnected: (connected) => set({ wsConnected: connected }),

      setReconnecting: (reconnecting, retryCount) =>
        set((state) => ({
          reconnecting,
          retryCount: retryCount ?? state.retryCount,
        })),
    }),
    {
      name: 'zem-connection',
      partialize: (state) => ({
        servers: state.servers,
        activeServerId: state.activeServerId,
      }),
      onRehydrateStorage: () => () => {
        // The host bridge is the source of truth — re-import after
        // rehydration so injected servers always win over persisted state
        // (which may be stale/empty from earlier sessions).
        importHostConnections()
      },
    }
  )
)

// ─── Focus persistence (server-side, via the session API) ───────────────────

export interface FocusData {
  focusedSessionId: number | null
  focusedTabId: number | null
  focusedPaneId: number | null
}

export async function saveFocus(): Promise<void> {
  try {
    if (!useConnectionStore.getState().canEdit) return
    const s = useLayoutStore.getState()
    const sessionId = s.sessions[s.focusedWs]?.id ?? null
    if (sessionId == null) return
    await sessionApi.setFocus(sessionId)
    // The user may have switched again while the request was in flight; make
    // sure the server ends up on the session that is actually on screen.
    const latest = useLayoutStore.getState()
    const current = latest.sessions[latest.focusedWs]?.id ?? null
    if (current != null && current !== sessionId) await sessionApi.setFocus(current)
  } catch (e) {
    console.warn('[focus] save failed:', e)
  }
}

let _focusLoaded = false

export function resetFocusLoaded() {
  _focusLoaded = false
}

export async function loadFocus(): Promise<FocusData | null> {
  if (_focusLoaded) return null
  _focusLoaded = true
  try {
    const result = await userApi.getUserInfo()
    if (result) useConnectionStore.setState({ username: result.username })
  } catch {
    // The user name is cosmetic here — focus restore should still go ahead.
  }
  try {
    const focusedSessionId = await sessionApi.getFocus()
    if (focusedSessionId != null) {
      return { focusedSessionId, focusedTabId: null, focusedPaneId: null }
    }
  } catch (e) {
    console.warn('[focus] load failed:', e)
  }
  return null
}

export async function loadFocusIntoStore(data: FocusData): Promise<void> {
  if (!data) {
    await loadAppearanceFromConfig()
    return
  }
  if (applyFocus(data)) {
    await loadAppearanceFromConfig()
    return
  }

  // Sessions not loaded yet (the tree arrives after ServerLoader lets children
  // render). Stash the focused session so the first tree load focuses it.
  if (data.focusedSessionId != null) {
    useLayoutStore.setState({ pendingFocusSessionId: data.focusedSessionId })
  }
  await loadAppearanceFromConfig()
}

function applyFocus(data: FocusData): boolean {
  const { sessions } = useLayoutStore.getState()
  if (sessions.length === 0) return false

  let focusedWs = 0
  if (data.focusedSessionId != null) {
    const idx = sessions.findIndex(w => w.id === data.focusedSessionId)
    if (idx >= 0) focusedWs = idx
  }

  const session = sessions[focusedWs]
  if (!session) return false

  let focusedTabId= session.focusedTabId ?? session.tabs[0]?.id ?? null
  if (data.focusedTabId != null && session.tabs.some(t => t.id === data.focusedTabId)) {
    focusedTabId = data.focusedTabId
  }

  let focusedPaneId = useLayoutStore.getState().focusedPaneId
  if (data.focusedPaneId != null) {
    const allPanes= session.tabs.flatMap(t => t.panes)
    if (allPanes.some(p => p.id === data.focusedPaneId)) {
      focusedPaneId = data.focusedPaneId
    }
  }
  if (focusedPaneId == null) {
    const tab= session.tabs.find(t => t.id === focusedTabId) ?? session.tabs[0]
    focusedPaneId = tab?.panes[0]?.id ?? null
  }

  // Update session focusedTabId
  const updatedSessions = sessions.map((w, i) => i === focusedWs ? { ...w, focusedTabId } : w)
  useLayoutStore.setState({ sessions: updatedSessions, focusedWs, focusedPaneId })
  return true
}

// ─── Auto-save ────────────────────────────────────────────────────────────────
//
// Only the focused *session* is persisted here (tabs and panes have their own
// endpoints). Saving immediately on a session switch matters: focusing a
// session is what makes its working directory active for the addons, the file
// watcher and the status bar, so debouncing would leave the UI showing the
// previous directory for the whole debounce window.

export function setupAutoSave(): () => void {
  const focusedSessionId = () => {
    const s = useLayoutStore.getState()
    return s.sessions[s.focusedWs]?.id ?? null
  }
  let lastSaved = focusedSessionId()
  const unsub = useLayoutStore.subscribe(() => {
    const id = focusedSessionId()
    if (id === lastSaved) return
    lastSaved = id
    if (id == null) return
    void saveFocus()
  })
  return () => unsub()
}

// ── Connections bridge (host-injected, shared with CLI) ─────────────────────
//
// The host (Tauri shell or the web server) injects the server list into
// `window.__zemConnections` before the React app mounts — the same bridge
// pattern pane extensions use. The bridge is the source of truth: the web
// client never persists or writes connections itself, it just mirrors
// whatever the host injected.

function importHostConnections(): void {
  const imported = getHostConnections()
  if (!imported) return

  const store = useConnectionStore.getState()
  // Only update when the list actually changed — avoids re-render loops when
  // health checks re-sync on an unchanged connections.json.
  const same =
    store.servers.length === imported.servers.length &&
    store.servers.every((s) => {
      const match = imported.servers.find((m) => m.id === s.id)
      return match !== undefined && match.address === s.address
    })
  if (same) return

  const currentId = store.activeServerId
  const activeServerId =
    currentId && imported.servers.some((s) => s.id === currentId)
      ? currentId
      : imported.focusedId

  useConnectionStore.setState({ servers: imported.servers, activeServerId })
  console.info(`[connections] imported ${imported.servers.length} server(s) from host bridge`)
}

/**
 * Re-read connections from the host (Tauri command / web endpoint) and mirror
 * them into the store. Called at boot and by the welcome screen before each
 * server health check, so the web client stays in sync with connections.json
 * (e.g. when the CLI adds a connection while the web client is open).
 */
export async function syncConnectionsFromHost(): Promise<void> {
  await refreshHostConnections()
  importHostConnections()
}

// Sync from the host bridge at boot. Two calls are needed because zustand v5's
// persist rehydrates asynchronously (microtask) and its post-hydration
// callback doesn't fire at all when there's no stored data:
//   1. module scope — covers the fresh-browser case immediately
//   2. onRehydrateStorage — covers the case where persisted (possibly stale)
//      state exists and rehydration would otherwise clobber the import.
if (typeof window !== 'undefined' && window.__zemConnections) {
  importHostConnections()
}
