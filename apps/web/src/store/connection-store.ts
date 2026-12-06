import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { userApi, sessionApi } from '@/lib/api'
import { registerServerCredentials, unregisterServerCredentials, setDefaultServerId, setBaseUrl, setCurrentUserUuid, apiBaseUrl } from '@/lib/api-client'
import { useLayoutStore } from './layout-store'
import { useSettingsStore } from './settings-store'
import { readConfig, isTauri } from '@/lib/platform'
import {
  getHostConnections,
  refreshHostConnections,
  writeHostConnections,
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

// ── Secrets and host write-through ──────────────────────────────────────────
//
// The desktop shell keeps bearer tokens in the OS keychain and strips them
// from the persisted state; a browser has no keychain, so its persisted
// state keeps holding them (unchanged behaviour). Wherever a writable host
// exists — the Tauri shell, or `zem-web` for a browser on its own machine —
// written through to connections.json so the CLI reads the same address
// book. Tokens never go into that file: credentials stay client-side, and
// the CLI pairs for its own.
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

function writeThrough(): void {
  if (isHostOwned()) return
  const { servers, activeServerId } = useConnectionStore.getState()
  writeHostConnections(servers, activeServerId).catch((error) => {
    console.warn('[connections] could not write connections to the host:', error)
  })
}

/** Put keychain tokens back into the store after rehydration. */
async function restoreSecureTokens(): Promise<void> {
  if (!isTauri()) return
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
    registerServerCredentials(active.id, active.address, { token: active.token, uuid: active.uuid })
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
        persistServerToken(id, newServer.token)
        writeThrough()
        return id
      },

      updateServer: (id, updates) => {
        set((state) => ({
          servers: state.servers.map((s) => (s.id === id ? { ...s, ...updates } : s)),
        }))
        if ('token' in updates) {
          persistServerToken(id, useConnectionStore.getState().servers.find((s) => s.id === id)?.token)
        }
        if ('name' in updates || 'address' in updates) writeThrough()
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
        // Without this the host still lists the server, and the next import
        // brings it back.
        writeThrough()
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
        writeThrough()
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
      partialize: (state) => (isHostOwned()
        // The host owns the list; a persisted copy could only drift from it.
        ? { servers: [], activeServerId: null }
        : {
            // Bearer tokens never touch the desktop's persisted state — the OS
            // keychain holds them, and restoreSecureTokens puts them back. A
            // browser has no keychain, so its persisted state keeps them.
            servers: state.servers.map((s) => (isTauri() && s.token ? { ...s, token: undefined } : s)),
            activeServerId: state.activeServerId,
          }),
      onRehydrateStorage: () => () => {
        // The host bridge is the source of truth — re-import after
        // rehydration so injected servers always win over persisted state
        // (which may be stale/empty from earlier sessions). Keychain tokens
        // go back after the import, which may have replaced the list.
        if (isHostOwned()) {
          void syncConnectionsFromHost()
          return
        }
        importHostConnections()
        void restoreSecureTokens()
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
  const importedNames = new Set(imported.servers.map((s) => s.name))

  // Local entries the client created are never written to the host — the
  // server seeds its own — so they must survive an import that does not
  // mention them. A remote entry the host no longer lists was deleted there,
  // and has to go.
  const preserved = store.servers.filter((s) => s.isLocal && !importedNames.has(s.name))
  const preservedIds = new Set(preserved.map((s) => s.id))
  const hostBacked = store.servers.filter((s) => !preservedIds.has(s.id))

  // Compare on what both sides agree on — name and address. Ids cannot be
  // compared: the host file keys servers by name and the client by a random
  // UUID, so an id comparison reports "changed" on every poll.
  const same =
    hostBacked.length === imported.servers.length &&
    hostBacked.every((s) => {
      const match = imported.servers.find((m) => m.name === s.name)
      return match !== undefined && match.address === s.address
    })
  if (same) return

  // The host owns which servers exist and where they are; the client owns the
  // identity and the credentials it holds for them.
  const knownByName = new Map(store.servers.map((s) => [s.name, s]))
  const merged = imported.servers.map((server) => {
    const prior = knownByName.get(server.name)
    if (!prior) return server
    return {
      ...server,
      // Ids are random for servers the client added and the keychain is keyed
      // by them, so a write-through round trip must not churn them.
      id: prior.id,
      uuid: prior.uuid,
      // Tokens are never written to connections.json, so the host's copy is
      // empty by design: keep the credential the client already holds rather
      // than replacing it with nothing.
      token: prior.token ?? server.token,
      transport: prior.transport,
      connected: prior.connected,
      lastConnected: prior.lastConnected,
    }
  })
  const servers = [...merged, ...preserved]

  // `focusedId` is a name, not an id. Resolving it against the merged list is
  // what keeps the store from pointing at an id no server has.
  const currentId = store.activeServerId
  const focused = servers.find((s) => s.name === imported.focusedId)
  const activeServerId =
    currentId && servers.some((s) => s.id === currentId)
      ? currentId
      : focused?.id ?? servers[0]?.id ?? null

  const ids = new Set(servers.map((s) => s.id))
  useConnectionStore.setState({
    servers,
    activeServerId,
    connectedServerIds: store.connectedServerIds.filter((id) => ids.has(id)),
  })
  console.info(`[connections] imported ${imported.servers.length} server(s) from host bridge`)
}

/**
 * Re-read connections from the host (Tauri command / web endpoint) and mirror
 * them into the store. Called at boot and by the welcome screen before each
 * server health check, so the web client stays in sync with connections.json
 * (e.g. when the CLI adds a connection while the web client is open).
 */
export async function syncConnectionsFromHost(): Promise<void> {
  if (isHostOwned()) {
    const list = await hostServerList().catch((error) => {
      console.warn('[connections] could not read the host list:', error)
      return null
    })
    if (list) applyHostList(list)
    return
  }
  await refreshHostConnections()
  importHostConnections()
}

// ── Host-owned connections ──────────────────────────────────────────────────
//
// A page served by `zem-web` holds no server list and no token. The host keeps
// both, forwards `/api` and `/ws` to the server it is connected to, and adds
// the credential it was paired with — so every browser that opens this app sees
// the same servers and is already authenticated. The store mirrors what the
// host reports, and nothing here is persisted.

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
  // the host's — never a local choice.
  const active = list.active ? servers.find((s) => s.address === list.active) ?? null : null
  const activeId = active?.id ?? null

  // The sidebar re-reads the list on a timer. Rebuilding the store and
  // re-registering credentials for an unchanged answer would churn every
  // subscriber — and relay a new base URL to the pane runtime — every tick.
  const unchanged =
    store.activeServerId === activeId &&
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

// Sync from the host bridge at boot. Two calls are needed because zustand v5's
// persist rehydrates asynchronously (microtask) and its post-hydration
// callback doesn't fire at all when there's no stored data:
//   1. module scope — covers the fresh-browser case immediately
//   2. onRehydrateStorage — covers the case where persisted (possibly stale)
//      state exists and rehydration would otherwise clobber the import.
//
// A host-owned page cannot be synced here: whether the host owns the list is
// only known once `probeHost()` has answered, so `main.tsx` syncs it after the
// probe instead.
if (typeof window !== 'undefined' && window.__zemConnections) {
  importHostConnections()
  void restoreSecureTokens()
}
