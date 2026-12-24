import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { userApi, sessionApi } from '@/lib/api'
import { registerServerCredentials, unregisterServerCredentials, setDefaultServerId, setBaseUrl, setCurrentUserUuid, apiBaseUrl } from '@/lib/api-client'
import { useLayoutStore } from './layout-store'
import { useSettingsStore } from './settings-store'
import { readConfig, isTauri } from '@/lib/platform'
import {
  hostServerList,
  hostAddServer,
  hostActivateServer,
  hostRemoveServer,
  isHostOwned,
  type HostServerList,
} from '@/lib/connections-bridge'
import { secureDelete, secureLoad, secureStore, serverTokenKey } from '@/lib/secrets'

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

// ── Secrets ─────────────────────────────────────────────────────────────────
//
// The desktop shell used to keep bearer tokens in the OS keychain and strip
// them from the persisted state; a browser has no keychain, so its persisted
// state keeps holding them (unchanged behaviour).
//
// A page served by `zem-web` does none of this: the host owns the list and the
// tokens, and this page holds neither. See "Host-owned connections" below.

function persistServerToken(id: string, token: string | undefined): void {
  if (isHostOwned() || !isTauri()) return
  const stored = token ? secureStore(serverTokenKey(id), token) : secureDelete(serverTokenKey(id))
  stored.catch((error) => {
    console.warn('[connections] could not persist a token in the keychain:', error)
  })
}

/** Put keychain tokens back into the store after rehydration. */
async function restoreSecureTokens(): Promise<void> {
  // A host-owned page never stored one: the host holds the credential.
  if (isHostOwned() || !isTauri()) return
  const { servers } = useConnectionStore.getState()
  const found = new Map<string, string>()
  await Promise.all(
    servers.map(async (server) => {
      if (server.token) return
      try {
        const token = await secureLoad(serverTokenKey(server.id))
        if (token) found.set(server.id, token)
      } catch (error) {
        console.warn('[connections] could not read a token from the keychain:', error)
      }
    }),
  )
  if (found.size === 0) return
  useConnectionStore.setState((state) => ({
    servers: state.servers.map((server) =>
      found.has(server.id) ? { ...server, token: found.get(server.id) } : server,
    ),
  }))
  // The focused server's credentials were registered without the token the
  // store had none of yet — register again now that it is back.
  const activeId = useConnectionStore.getState().activeServerId
  const active = activeId == null ? null : useConnectionStore.getState().servers.find((s) => s.id === activeId)
  if (active && found.has(active.id)) {
    registerServerCredentials(active.id, apiBaseUrl(active.address), { token: active.token, uuid: active.uuid })
  }
}

export interface ServerConfig {
  id: string
  name: string
  address: string
  /**
   * Bearer token, and only for a server that is not on this machine. A local
   * server recognises the connection by its socket, so it needs no credential.
   * Always absent when the host owns the list: the host holds the token.
   */
  token?: string
  /** Identity the server reported for us (`/api/auth/whoami`). Never typed in. */
  uuid: string
  isLocal: boolean
  /**
   * Host-owned lists only: whether the host can reach this server. A local
   * server needs no credential; anything else needs the token the host holds.
   */
  paired?: boolean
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
  /**
   * Host-owned pages only: the active server the user explicitly disconnected.
   * The host still has it focused, so syncing has to suppress this server until
   * the user connects again or the host starts forwarding to another one.
   */
  hostDisconnectedId: string | null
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
      hostDisconnectedId: null,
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
        persistServerToken(id, newServer.token)
        return id
      },

      updateServer: (id, updates) => {
        set((state) => ({
          servers: state.servers.map((s) => (s.id === id ? { ...s, ...updates } : s)),
        }))
        if ('token' in updates) {
          persistServerToken(id, useConnectionStore.getState().servers.find((s) => s.id === id)?.token)
        }
      },

      removeServer: (id) => {
        unregisterServerCredentials(id)
        persistServerToken(id, undefined)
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
            // Same resolution as the boot and host-sync paths: a host-owned page
            // reaches the server through its own origin, so the host forwards
            // `/api` and adds the credential it was paired with.
            const base = apiBaseUrl(server.address)
            registerServerCredentials(id, base, { token: server.token, uuid: server.uuid })
            setDefaultServerId(id)
            setBaseUrl(base)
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
              ? isHostOwned()
                ? null
                : state.connectedServerIds.find((x) => x !== id) ?? null
              : state.activeServerId,
        }))
      },

      connect: (id) => get().setConnected(id, true),
      disconnect: (id) => {
        const wasActive = get().activeServerId === id
        if (isHostOwned() && wasActive) {
          // The host's proxy can only point at one server. Turning off the
          // active one therefore turns off every client-side connection that
          // depended on that proxy; the host itself keeps its pointer until
          // the user connects again or another server is focused.
          set((state) => ({
            servers: state.servers.map((server) =>
              server.connected ? { ...server, connected: false } : server
            ),
            connectedServerIds: [],
            activeServerId: null,
            hostDisconnectedId: id,
          }))
          get().setActiveServer(null)
          return
        }
        get().setConnected(id, false)
        if (wasActive) get().setActiveServer(get().activeServerId)
      },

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
      partialize: (state) => (isHostOwned()
        // The host owns the list; only the local decision to stay disconnected
        // from its current active server is this page's to remember.
        ? {
            servers: [],
            activeServerId: null,
            hostDisconnectedId: state.hostDisconnectedId,
          }
        : {
            // Bearer tokens never touch the desktop's persisted state — the OS
            // keychain holds them, and restoreSecureTokens puts them back. A
            // browser has no keychain, so its persisted state keeps them.
            servers: state.servers.map((s) => (isTauri() && s.token ? { ...s, token: undefined } : s)),
            activeServerId: state.activeServerId,
          }),
      onRehydrateStorage: () => () => {
        // The host owns the list, so it is re-read after rehydration rather
        // than trusting persisted state (which may be stale/empty from earlier
        // sessions). A page no host served keeps its own list and tokens.
        if (isHostOwned()) {
          void syncConnectionsFromHost()
          return
        }
        // persist hydrates synchronously inside create(), so `useConnectionStore`
        // is still in its temporal dead zone at this point and reading it throws.
        // Defer to after the module finishes initializing.
        queueMicrotask(() => {
          void restoreSecureTokens()
        })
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
let _focusInflight: Promise<FocusData | null> | null = null
let _focusCache: FocusData | null = null
let _focusGeneration = 0

export function resetFocusLoaded() {
  _focusGeneration += 1
  _focusLoaded = false
  _focusCache = null
  _focusInflight = null
}

export async function loadFocus(): Promise<FocusData | null> {
  if (_focusInflight) return _focusInflight
  if (_focusLoaded) return _focusCache
  const generation = _focusGeneration
  const pending = (async () => {
    try {
      const result = await userApi.getUserInfo()
      if (generation === _focusGeneration && result) {
        useConnectionStore.setState({ username: result.username })
      }
    } catch {
      // The user name is cosmetic here — focus restore should still go ahead.
    }
    let focus: FocusData | null = null
    try {
      const focusedSessionId = await sessionApi.getFocus()
      if (focusedSessionId != null) {
        focus = { focusedSessionId, focusedTabId: null, focusedPaneId: null }
      }
    } catch (e) {
      console.warn('[focus] load failed:', e)
    }
    if (generation !== _focusGeneration) return null
    _focusCache = focus
    _focusLoaded = true
    return focus
  })().finally(() => {
    if (_focusInflight === pending) _focusInflight = null
  })
  _focusInflight = pending
  return pending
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

// ── Connections ─────────────────────────────────────────────────────────────

/**
 * Re-read the server list from the host and mirror it into the store. Called at
 * boot and by the sidebar on a timer, so the client stays in sync with the
 * host's connections.json (e.g. when the CLI adds a connection while this page
 * is open). A page no host served has nothing to read: `hostServerList()`
 * answers null and the store keeps its own list.
 */
let hostListInflight: Promise<void> | null = null

export async function syncConnectionsFromHost(): Promise<void> {
  if (hostListInflight) return hostListInflight
  hostListInflight = (async () => {
    const list = await hostServerList().catch((error) => {
      console.warn('[connections] could not read the host list:', error)
      return null
    })
    if (list) applyHostList(list)
  })().finally(() => {
    hostListInflight = null
  })
  return hostListInflight
}

// ── Host-owned connections ──────────────────────────────────────────────────
//
// A page served by `zem-web` holds no server list and no token. The host keeps
// both, forwards `/api` and `/ws` to the server it is connected to, and adds
// the credential it was paired with — so every browser that opens this app sees
// the same servers and is already authenticated. The store mirrors what the
// host reports; only the fact that the user disconnected the active server is
// kept locally, because the host has no "connected to none" pointer.

/** The store id for a host-reported server: stable, and derived from its address. */
function hostServerId(address: string): string {
  return `host:${address}`
}

function isLocalAddress(address: string): boolean {
  try {
    const host = new URL(address).hostname
    return host === '127.0.0.1' || host === 'localhost' || host === '::1'
  } catch {
    return false
  }
}

function applyHostList(list: HostServerList): void {
  const store = useConnectionStore.getState()
  const servers: ServerConfig[] = list.servers.map((server) => {
    const prior = store.servers.find((s) => s.id === hostServerId(server.address))
    return {
      id: hostServerId(server.address),
      name: server.name,
      address: server.address,
      // The credential is the host's; this page never holds one.
      token: undefined,
      uuid: prior?.uuid ?? '',
      isLocal: isLocalAddress(server.address),
      paired: server.paired,
      transport: prior?.transport,
      connected: prior?.connected ?? false,
      lastConnected: prior?.lastConnected,
    }
  })

  // The API goes wherever the host forwards it, so the store's active server is
  // the host's — never a local choice. A local disconnect suppresses the exact
  // server it was aimed at; a different host choice is a new connection.
  const hostActive = list.active ? servers.find((s) => s.address === list.active) ?? null : null
  const hostActiveId = hostActive?.id ?? null
  const hostDisconnectedId =
    hostActiveId !== null && store.hostDisconnectedId === hostActiveId ? hostActiveId : null
  const activeId = hostDisconnectedId === null ? hostActiveId : null
  const active = activeId === hostActiveId ? hostActive : null

  // The sidebar re-reads the list on a timer. Rebuilding the store and
  // re-registering credentials for an unchanged answer would churn every
  // subscriber — and relay a new base URL to the pane runtime — every tick.
  const unchanged =
    store.activeServerId === activeId &&
    store.hostDisconnectedId === hostDisconnectedId &&
    store.servers.length === servers.length &&
    servers.every((server, index) => {
      const prior = store.servers[index]
      return (
        prior !== undefined &&
        prior.id === server.id &&
        prior.name === server.name &&
        prior.address === server.address &&
        prior.paired === server.paired
      )
    })
  if (unchanged) return

  const ids = new Set(servers.map((s) => s.id))
  useConnectionStore.setState({
    servers,
    connectedServerIds: store.connectedServerIds.filter((id) => ids.has(id)),
    activeServerId: activeId,
    hostDisconnectedId,
  })

  if (active) {
    const base = apiBaseUrl(active.address)
    registerServerCredentials(active.id, base, { uuid: active.uuid })
    setDefaultServerId(active.id)
    setBaseUrl(base)
    setCurrentUserUuid(active.uuid)
  } else {
    setDefaultServerId(null)
    setBaseUrl('')
    setCurrentUserUuid('')
  }
}

/** Add a server to the host's list, pairing with it when a code is given. */
export async function addHostServerConnection(input: {
  name: string
  address: string
  code?: string
  label?: string
}): Promise<void> {
  if (!isHostOwned()) throw new Error('This page does not use a host-owned server list')
  await hostAddServer(input)
  useConnectionStore.setState({ hostDisconnectedId: null })
  await syncConnectionsFromHost()
}

/** Switch servers: through the host when it owns the list, locally otherwise. */
export async function activateServerConnection(id: string): Promise<void> {
  if (!isHostOwned()) {
    useConnectionStore.getState().setActiveServer(id)
    return
  }
  const server = useConnectionStore.getState().getServer(id)
  if (!server) return
  try {
    await hostActivateServer(server.address)
  } catch (error) {
    // The host's answer is specific — pair first, unknown server — and the list
    // is left as it was. Say it once, rather than as an unhandled rejection.
    console.warn('[connections] the host refused the switch:', error)
    return
  }
  useConnectionStore.setState({ hostDisconnectedId: null })
  await syncConnectionsFromHost()
}

/** Remove a server: through the host when it owns the list, locally otherwise. */
export async function removeServerConnection(id: string): Promise<void> {
  if (!isHostOwned()) {
    useConnectionStore.getState().removeServer(id)
    return
  }
  const server = useConnectionStore.getState().getServer(id)
  if (!server) return
  try {
    await hostRemoveServer(server.address)
  } catch (error) {
    console.warn('[connections] the host refused the removal:', error)
    return
  }
  await syncConnectionsFromHost()
}
