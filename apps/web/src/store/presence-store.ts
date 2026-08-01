import { create } from 'zustand'

export interface PresenceUser {
  user_id: string
  username: string
  role: string
  online: boolean
}

interface PresenceState {
  users: PresenceUser[]
  setUsers: (users: PresenceUser[]) => void
  applyPresence: (onlineUsers: Array<Pick<PresenceUser, 'user_id' | 'username' | 'role'>>) => void
  reset: () => void
}

export const usePresenceStore = create<PresenceState>((set) => ({
  users: [],
  setUsers: (users) => set({ users }),
  applyPresence: (onlineUsers) =>
    set((state) => {
      const onlineIds = new Set(onlineUsers.map((u) => u.user_id))
      const next = state.users.map((u) =>
        onlineIds.has(u.user_id) ? { ...u, online: true } : { ...u, online: false }
      )
      for (const u of onlineUsers) {
        if (!state.users.some((x) => x.user_id === u.user_id)) {
          next.push({ ...u, online: true })
        }
      }
      return { users: next }
    }),
  reset: () => set({ users: [] }),
}))
