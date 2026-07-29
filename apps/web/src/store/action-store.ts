import { create } from 'zustand'
import { actionApi, type EffectiveActionPosition } from '@/lib/api'

interface ActionState {
  statusBarLeftItems: EffectiveActionPosition[]
  statusBarRightItems: EffectiveActionPosition[]
  tabBarItems: EffectiveActionPosition[]
  loaded: boolean
  lastRefresh: number
  loadSettings: (workspaceId: number) => Promise<void>
  refresh: () => void
}

export const useActionStore = create<ActionState>((set) => ({
  statusBarLeftItems: [],
  statusBarRightItems: [],
  tabBarItems: [],
  loaded: false,
  lastRefresh: 0,

  loadSettings: async (workspaceId: number) => {
    try {
      const items = await actionApi.getEffectivePositionsFlat(workspaceId)
      const statusBarLeftItems = items
        .filter(i => i.location === 'statusbar-left')
        .sort((a, b) => a.sort_order - b.sort_order)
      const statusBarRightItems = items
        .filter(i => i.location === 'statusbar-right')
        .sort((a, b) => a.sort_order - b.sort_order)
      const tabBarItems = items
        .filter(i => i.location === 'tabbar')
        .sort((a, b) => a.sort_order - b.sort_order)
      set({ statusBarLeftItems, statusBarRightItems, tabBarItems, loaded: true, lastRefresh: Date.now() })
    } catch {
      set({ statusBarLeftItems: [], statusBarRightItems: [], tabBarItems: [], loaded: true, lastRefresh: Date.now() })
    }
  },

  refresh: () => {
    set({ loaded: false })
  },
}))
