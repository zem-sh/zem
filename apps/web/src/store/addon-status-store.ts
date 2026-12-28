import { create } from 'zustand'
import { statusApi, type EffectiveStatusPosition } from '@/lib/api'

interface AddonStatusState {
  statusBarLeftItems: EffectiveStatusPosition[]
  statusBarRightItems: EffectiveStatusPosition[]
  loaded: boolean
  lastRefresh: number
  loadSettings: () => Promise<void>
  refresh: () => void
}

export const useAddonStatusStore = create<AddonStatusState>((set) => ({
  statusBarLeftItems: [],
  statusBarRightItems: [],
  loaded: false,
  lastRefresh: 0,

  loadSettings: async () => {
    try {
      const items = await statusApi.getEffectivePositionsFlat()
      const statusBarLeftItems = items
        .filter(i => i.location === 'statusbar-left')
        .sort((a, b) => a.sort_order - b.sort_order)
      const statusBarRightItems = items
        .filter(i => i.location === 'statusbar-right')
        .sort((a, b) => a.sort_order - b.sort_order)
      set({ statusBarLeftItems, statusBarRightItems, loaded: true, lastRefresh: Date.now() })
    } catch {
      set({ statusBarLeftItems: [], statusBarRightItems: [], loaded: true, lastRefresh: Date.now() })
    }
  },

  refresh: () => {
    set({ loaded: false })
  },
}))
