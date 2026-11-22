import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { userApi, sessionApi } from '@/lib/api'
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
  uuid: string
  isLocal: boolean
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

  setWsConnected: (connected: boolean) => void
  setReconnecting: (reconnecting: boolean, retryCount?: number) => void
}

export const useConnectionStore = create<ConnectionState>()(    persist(
    (set, get) => ({
      servers: [],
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
        set((state) => ({
          servers: state.servers.filter((s) => s.id !== id),
          activeServerId:
            state.activeServerId === id
              ? state.servers.find((s) => s.id !== id)?.id ?? null
              : state.activeServerId,
        }))
      },

      setActiveServer: (id) => set({ activeServerId: id }),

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
        }))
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
    if (!result) return null

    useConnectionStore.setState({ username: result.username })
    return null
  } catch {
    return null
  }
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

  // Sessions not loaded yet — poll until they are (max 5s)
  await new Promise<void>(resolve => {
    let attempts = 0
    const interval = setInterval(() => {
      attempts++
      if (applyFocus(data) || attempts > 50) {
        clearInterval(interval)
        resolve()
      }
    }, 100)
  })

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

const SAVE_DEBOUNCE_MS = 500
let debounceTimer: ReturnType<typeof setTimeout> | null = null

export function scheduleSave(): void {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    saveFocus()
  }, SAVE_DEBOUNCE_MS)
}

export function setupAutoSave(): () => void {
  const unsub = useLayoutStore.subscribe(() => {
    scheduleSave()
  })
  return () => {
    unsub()
    if (debounceTimer) {
      clearTimeout(debounceTimer)
      debounceTimer = null
    }
  }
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
