import { create } from 'zustand'
import { addonCollectionApi, type EffectiveAddonCollection } from '@/lib/api'

interface AddonCollectionState {
  enabledCollections: EffectiveAddonCollection[]
  loaded: boolean
  lastRefresh: number
  loadSettings: (workspaceId: number) => Promise<void>
  refresh: () => void
}

export const useAddonCollectionStore = create<AddonCollectionState>((set) => ({
  enabledCollections: [],
  loaded: false,
  lastRefresh: 0,

  loadSettings: async (workspaceId: number) => {
    try {
      const items = await addonCollectionApi.getEffectiveSettings(workspaceId)
      set({ enabledCollections: items.filter(i => i.enabled), loaded: true, lastRefresh: Date.now() })
    } catch {
      set({ enabledCollections: [], loaded: true, lastRefresh: Date.now() })
    }
  },

  refresh: () => {
    set({ loaded: false })
  },
}))
