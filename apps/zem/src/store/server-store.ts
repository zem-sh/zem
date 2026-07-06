import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export interface ServerConfig {
  id: string
  name: string
  address: string
  uuid: string
  isLocal: boolean
  connected: boolean
  lastConnected?: string
}

interface ServerStore {
  servers: ServerConfig[]
  activeServerId: string | null
  addServer: (server: Omit<ServerConfig, 'id' | 'connected'>) => string
  updateServer: (id: string, updates: Partial<ServerConfig>) => void
  removeServer: (id: string) => void
  setActiveServer: (id: string | null) => void
  getActiveServer: () => ServerConfig | null
  setConnected: (id: string, connected: boolean) => void
}

export const useServerStore = create<ServerStore>()(
  persist(
    (set, get) => ({
      servers: [],
      activeServerId: null,

      addServer: (server) => {
        const id = crypto.randomUUID()
        const newServer: ServerConfig = {
          ...server,
          id,
          connected: false,
        }
        set((state) => ({
          servers: [...state.servers, newServer],
          activeServerId: state.activeServerId ?? id,
        }))
        return id
      },

      updateServer: (id, updates) => {
        set((state) => ({
          servers: state.servers.map((s) =>
            s.id === id ? { ...s, ...updates } : s
          ),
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

      setActiveServer: (id) => {
        set({ activeServerId: id })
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
        }))
      },
    }),
    {
      name: 'zem-servers',
    }
  )
)
