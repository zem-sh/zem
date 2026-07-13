import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { userApi, sessionApi } from '@/lib/api'
import { useLayoutStore } from './layout-store'
import { useSettingsStore } from './settings-store'
import { readConfig } from '@/lib/platform'

// ─── Config parser ────────────────────────────────────────────────────────────

interface ConfigAppearance {
  sidebar_background_transparency: number
  noise_amount: number
  active_pane_opacity: number
  inactive_pane_opacity: number
}

function parseToml(text: string): Record<string, Record<string, unknown>> {
  const sections: Record<string, Record<string, unknown>> = {}
  let currentSection = ''
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const sectionMatch = trimmed.match(/^\[(.+)\]$/)
    if (sectionMatch) {
      currentSection = sectionMatch[1]
      sections[currentSection] = {}
      continue
    }
    const kvMatch = trimmed.match(/^(\w+)\s*=\s*(.+)$/)
    if (kvMatch && currentSection) {
      let val: unknown = kvMatch[2].trim()
      if (val === 'true') val = true
      else if (val === 'false') val = false
      else if (/^\d+$/.test(val as string)) val = parseInt(val as string, 10)
      else if (/^".*"$/.test(val as string)) val = (val as string).slice(1, -1)
      sections[currentSection][kvMatch[1]] = val
    }
  }
  return sections
}

export async function loadAppearanceFromConfig(): Promise<void> {
  try {
    const toml = await readConfig()
    if (!toml) return
    const sections = parseToml(toml)
    const appearance = sections['appearance'] as unknown as ConfigAppearance | undefined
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

// ─── Active Session ───────────────────────────────────────────────────────────

export interface ActiveSession {
  sessionId: number
  sessionName: string
  focusedWorkspaceId: number | null
  focusedTabId: number | null
  focusedPaneId: number | null
}

// ─── Store ────────────────────────────────────────────────────────────────────

interface ConnectionState {
  servers: ServerConfig[]
  activeServerId: string | null
  activeSession: ActiveSession | null

  addServer: (server: Omit<ServerConfig, 'id' | 'connected'>) => string
  updateServer: (id: string, updates: Partial<ServerConfig>) => void
  removeServer: (id: string) => void
  setActiveServer: (id: string | null) => void
  getActiveServer: () => ServerConfig | null
  setConnected: (id: string, connected: boolean) => void

  setActiveSession: (session: ActiveSession) => void
  clearActiveSession: () => void
  setFocusedWorkspace: (workspaceId: number) => void
  setFocusedTab: (tabId: number) => void
  setFocusedPane: (paneId: number | null) => void
}

export const useConnectionStore = create<ConnectionState>()(
  persist(
    (set, get) => ({
      servers: [],
      activeServerId: null,
      activeSession: null,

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

      setActiveSession: (session) => set({ activeSession: session }),

      clearActiveSession: () => set({ activeSession: null }),

      setFocusedWorkspace: (workspaceId) =>
        set((state) => {
          if (!state.activeSession) return state
          return {
            activeSession: { ...state.activeSession, focusedWorkspaceId: workspaceId },
          }
        }),

      setFocusedTab: (tabId) =>
        set((state) => {
          if (!state.activeSession) return state
          return {
            activeSession: { ...state.activeSession, focusedTabId: tabId },
          }
        }),

      setFocusedPane: (paneId) =>
        set((state) => {
          if (!state.activeSession) return state
          return {
            activeSession: { ...state.activeSession, focusedPaneId: paneId },
          }
        }),
    }),
    {
      name: 'zem-connection',
      partialize: (state) => ({
        servers: state.servers,
        activeServerId: state.activeServerId,
        activeSession: state.activeSession,
      }),
    }
  )
)

// ─── Session helpers (standalone functions, not store methods) ─────────────────

export interface SessionData {
  version: 5
  focusedWsId: number | null
  focusedTabId: number | null
  focusedPaneId: number | null
}

export async function saveSession(): Promise<void> {
  try {
    const s = useLayoutStore.getState()
    const session = useConnectionStore.getState().activeSession
    if (!session?.sessionId) return
    await sessionApi.setFocus(session.sessionId, {
      focused_workspace_id: s.workspaces[s.focusedWs]?.id ?? null,
      focused_tab_id: s.workspaces[s.focusedWs]?.focusedTabId ?? null,
      focused_pane_id: s.focusedPaneId ?? null,
    })
  } catch (e) {
    console.warn('[session] save failed:', e)
  }
}

export async function loadSession(): Promise<SessionData | null> {
  try {
    const result = await userApi.getUserInfo()
    if (!result) return null

    if (!result.activeSessionId) return null

    const session = await sessionApi.get(result.activeSessionId)
    if (!session) return null

    return {
      version: 5,
      focusedWsId: session.focused_workspace_id ?? null,
      focusedTabId: session.focused_tab_id ?? null,
      focusedPaneId: session.focused_pane_id ?? null,
    }
  } catch {
    return null
  }
}

export async function loadSessionIntoStore(data: SessionData): Promise<void> {
  // Try to apply immediately. If workspaces haven't loaded yet, retry.
  if (applySessionFocus(data)) {
    await loadAppearanceFromConfig()
    return
  }

  // Workspaces not loaded yet — poll until they are (max 5s)
  await new Promise<void>(resolve => {
    let attempts = 0
    const interval = setInterval(() => {
      attempts++
      if (applySessionFocus(data) || attempts > 50) {
        clearInterval(interval)
        resolve()
      }
    }, 100)
  })

  await loadAppearanceFromConfig()
}

function applySessionFocus(data: SessionData): boolean {
  const { workspaces } = useLayoutStore.getState()
  if (workspaces.length === 0) return false

  let focusedWs = 0
  if (data.focusedWsId != null) {
    const idx = workspaces.findIndex(w => w.id === data.focusedWsId)
    if (idx >= 0) focusedWs = idx
  }

  const ws = workspaces[focusedWs]
  if (!ws) return false

  let focusedTabId = ws.focusedTabId ?? ws.tabs[0]?.id ?? null
  if (data.focusedTabId != null && ws.tabs.some(t => t.id === data.focusedTabId)) {
    focusedTabId = data.focusedTabId
  }

  let focusedPaneId = useLayoutStore.getState().focusedPaneId
  if (data.focusedPaneId != null) {
    const allPanes = ws.tabs.flatMap(t => t.panes)
    if (allPanes.some(p => p.id === data.focusedPaneId)) {
      focusedPaneId = data.focusedPaneId
    }
  }
  if (focusedPaneId == null) {
    const tab = ws.tabs.find(t => t.id === focusedTabId) ?? ws.tabs[0]
    focusedPaneId = tab?.panes[0]?.id ?? null
  }

  // Update workspace focusedTabId
  const updatedWorkspaces = workspaces.map((w, i) => i === focusedWs ? { ...w, focusedTabId } : w)
  useLayoutStore.setState({ workspaces: updatedWorkspaces, focusedWs, focusedPaneId })
  return true
}

export async function deleteSession(): Promise<void> {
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
    saveSession()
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
