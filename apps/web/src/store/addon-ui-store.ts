import { create } from 'zustand'
import { addonUiApi, type EffectiveAddonUiItem } from '@/lib/api'

interface AddonUiState {
  statusBarLeftItems: EffectiveAddonUiItem[]
  statusBarRightItems: EffectiveAddonUiItem[]
  commandItems: EffectiveAddonUiItem[]
  loaded: boolean
  lastRefresh: number
  loadSettings: (workspaceId: number) => Promise<void>
  refresh: () => void
}

export const useAddonUiStore = create<AddonUiState>((set) => ({
  statusBarLeftItems: [],
  statusBarRightItems: [],
  commandItems: [],
  loaded: false,
  lastRefresh: 0,

  loadSettings: async (workspaceId: number) => {
    try {
      const items = await addonUiApi.getEffectiveSettings(workspaceId)
      const statusBarLeftItems = items
        .filter(i => i.location === 'statusbar-left')
        .sort((a, b) => a.sort_order - b.sort_order)
      const statusBarRightItems = items
        .filter(i => i.location === 'statusbar-right')
        .sort((a, b) => a.sort_order - b.sort_order)
      const commandItems = items
        .filter(i => i.location === 'tabbar')
        .sort((a, b) => a.sort_order - b.sort_order)
      set({ statusBarLeftItems, statusBarRightItems, commandItems, loaded: true, lastRefresh: Date.now() })
    } catch {
      set({ statusBarLeftItems: [], statusBarRightItems: [], commandItems: [], loaded: true, lastRefresh: Date.now() })
    }
  },

  refresh: () => {
    set({ loaded: false })
  },
}))
