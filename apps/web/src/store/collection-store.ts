import { create } from 'zustand'
import { collectionApi, type Collection } from '@/lib/api'

interface CollectionState {
  collections: Collection[]
  loaded: boolean
  lastRefresh: number
  load: (workspaceId: number) => Promise<void>
  refresh: () => void
}

export const useCollectionStore = create<CollectionState>((set) => ({
  collections: [],
  loaded: false,
  lastRefresh: 0,

  load: async (workspaceId: number) => {
    try {
      const items = await collectionApi.list(workspaceId)
      set({ collections: items, loaded: true, lastRefresh: Date.now() })
    } catch {
      set({ collections: [], loaded: true, lastRefresh: Date.now() })
    }
  },

  refresh: () => {
    set({ loaded: false })
  },
}))
