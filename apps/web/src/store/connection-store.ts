import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { userApi, workspaceApi } from '@/lib/api'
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
    if (appearance.sidebar_background_transparency != null) updates.backgroundTransparency = appearance.sidebar_background_transparency
    if (appearance.noise_amount != null) updates.noiseAmount = appearance.noise_amount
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

// ─── Active Workspace ──────────────────────────────────────────────────────

export type WorkspaceRole = 'owner' | 'editor' | 'viewer'

export function roleCanEdit(role?: WorkspaceRole | null): boolean {
  return role !== 'viewer'
}

export interface ActiveWorkspace {
  workspaceId: number
  workspaceName: string
  role?: WorkspaceRole
  focusedProjectId: number | null
  focusedTabId: number | null
  focusedPaneId: number | null
}

// ─── Store ────────────────────────────────────────────────────────────────

interface ConnectionState {
  servers: ServerConfig[]
  activeServerId: string | null
  activeWorkspace: ActiveWorkspace | null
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

  setActiveWorkspace: (workspace: ActiveWorkspace) => void
  clearActiveWorkspace: () => void
  setFocusedProject: (projectId: number) => void
  setFocusedTab: (tabId: number) => void
  setFocusedPane: (paneId: number | null) => void
  setWsConnected: (connected: boolean) => void
  setReconnecting: (reconnecting: boolean, retryCount?: number) => void
}

export const useConnectionStore = create<ConnectionState>()(    persist(
    (set, get) => ({
      servers: [],
      activeServerId: null,
      activeWorkspace: null,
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

      setActiveWorkspace: (workspace) => set({
        activeWorkspace: workspace,
        canEdit: roleCanEdit(workspace.role),
      }),

      clearActiveWorkspace: () => set({ activeWorkspace: null, reconnecting: false, retryCount: 0, canEdit: true }),

      setFocusedProject: (projectId) =>
        set((state) => {
          if (!state.activeWorkspace) return state
          return {
            activeWorkspace: { ...state.activeWorkspace, focusedProjectId: projectId },
          }
        }),

      setFocusedTab: (tabId) =>
        set((state) => {
          if (!state.activeWorkspace) return state
          return {
            activeWorkspace: { ...state.activeWorkspace, focusedTabId: tabId },
          }
        }),

      setFocusedPane: (paneId) =>
        set((state) => {
          if (!state.activeWorkspace) return state
          return {
            activeWorkspace: { ...state.activeWorkspace, focusedPaneId: paneId },
          }
        }),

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
        activeWorkspace: state.activeWorkspace,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          useConnectionStore.setState({ canEdit: roleCanEdit(state.activeWorkspace?.role) })
        }
        // The host bridge is the source of truth — re-import after
        // rehydration so injected servers always win over persisted state
        // (which may be stale/empty from earlier sessions).
        importHostConnections()
      },
    }
  )
)

// ─── Workspace helpers (standalone functions, not store methods) ────────────

export interface WorkspaceData {
  version: 5
  focusedWsId: number | null
  focusedTabId: number | null
  focusedPaneId: number | null
}

export async function saveWorkspace(): Promise<void> {
  try {
    if (!useConnectionStore.getState().canEdit) return
    const s = useLayoutStore.getState()
    const workspace = useConnectionStore.getState().activeWorkspace
    if (!workspace?.workspaceId) return
    await workspaceApi.setFocus(workspace.workspaceId, {
      focused_project_id: s.projects[s.focusedWs]?.id ?? null,
      focused_tab_id: s.projects[s.focusedWs]?.focusedTabId ?? null,
      focused_pane_id: s.focusedPaneId ?? null,
    })
  } catch (e) {
    console.warn('[workspace] save failed:', e)
  }
}

let _workspaceLoaded = false

export function resetWorkspaceLoaded() {
  _workspaceLoaded = false
}

export async function loadWorkspace(): Promise<WorkspaceData | null> {
  if (_workspaceLoaded) return null
  _workspaceLoaded = true
  try {
    const result = await userApi.getUserInfo()
    if (!result) return null

    useConnectionStore.setState({ username: result.username })

    const activeWorkspace = useConnectionStore.getState().activeWorkspace
    if (!activeWorkspace?.workspaceId) return null

    const workspace = await workspaceApi.get(activeWorkspace.workspaceId)
    if (!workspace) return null

    const role = workspace.role as WorkspaceRole | undefined
    useConnectionStore.setState({
      activeWorkspace: { ...activeWorkspace, role },
      canEdit: roleCanEdit(role),
    })

    return {
      version: 5,
      focusedWsId: workspace.focused_project_id ?? null,
      focusedTabId: workspace.focused_tab_id ?? null,
      focusedPaneId: workspace.focused_pane_id ?? null,
    }
  } catch {
    return null
  }
}

export async function loadWorkspaceIntoStore(data: WorkspaceData): Promise<void> {
  // Try to apply immediately. If projects haven't loaded yet, retry.
  if (applyWorkspaceFocus(data)) {
    await loadAppearanceFromConfig()
    return
  }

  // Projects not loaded yet — poll until they are (max 5s)
  await new Promise<void>(resolve => {
    let attempts = 0
    const interval = setInterval(() => {
      attempts++
      if (applyWorkspaceFocus(data) || attempts > 50) {
        clearInterval(interval)
        resolve()
      }
    }, 100)
  })

  await loadAppearanceFromConfig()
}

function applyWorkspaceFocus(data: WorkspaceData): boolean {
  const { projects } = useLayoutStore.getState()
  if (projects.length === 0) return false

  let focusedWs = 0
  if (data.focusedWsId != null) {
    const idx = projects.findIndex(w => w.id === data.focusedWsId)
    if (idx >= 0) focusedWs = idx
  }

  const project = projects[focusedWs]
  if (!project) return false

  let focusedTabId= project.focusedTabId ?? project.tabs[0]?.id ?? null
  if (data.focusedTabId != null && project.tabs.some(t => t.id === data.focusedTabId)) {
    focusedTabId = data.focusedTabId
  }

  let focusedPaneId = useLayoutStore.getState().focusedPaneId
  if (data.focusedPaneId != null) {
    const allPanes= project.tabs.flatMap(t => t.panes)
    if (allPanes.some(p => p.id === data.focusedPaneId)) {
      focusedPaneId = data.focusedPaneId
    } else {
      const currentWs = useConnectionStore.getState().activeWorkspace
      if (currentWs && currentWs.focusedPaneId !== data.focusedPaneId) {
        useConnectionStore.setState({
          activeWorkspace: { ...currentWs, focusedPaneId: data.focusedPaneId }
        })
      }
    }
  }
  if (focusedPaneId == null) {
    const tab= project.tabs.find(t => t.id === focusedTabId) ?? project.tabs[0]
    focusedPaneId = tab?.panes[0]?.id ?? null
  }

  // Update project focusedTabId
  const updatedProjects = projects.map((w, i) => i === focusedWs ? { ...w, focusedTabId } : w)
  useLayoutStore.setState({ projects: updatedProjects, focusedWs, focusedPaneId })
  return true
}

export async function deleteWorkspace(): Promise<void> {
  try {
    await userApi.setFocus({})
  } catch {
    // ignore
  }
}

// ─── Auto-save ────────────────────────────────────────────────────────────────

const SAVE_DEBOUNCE_MS = 500
let debounceTimer: ReturnType<typeof setTimeout> | null = null

export function scheduleSave(): void {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    saveWorkspace()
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
