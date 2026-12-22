import { create } from 'zustand'
import { collectionApi, type Collection } from '@/lib/api'
import { useConnectionStore } from './connection-store'

/**
 * A collection merged across connected servers. Collections that exist on
 * several servers (same id + name) appear once with `serverIds` listing where
 * they come from; `enabledServerIds` says on which of those it is enabled.
 */
export interface MergedCollection extends Collection {
  serverIds: string[]
  enabledServerIds: string[]
}

interface CollectionState {
  collections: MergedCollection[]
  loaded: boolean
  lastRefresh: number
  load: () => Promise<void>
  refresh: () => void
}

function mergeServerCollections(serverId: string, items: Collection[], into: Map<string, MergedCollection>) {
  for (const item of items) {
    const key = `${item.id}::${item.name}`
    const existing = into.get(key)
    if (existing) {
      existing.serverIds.push(serverId)
      if (item.enabled) existing.enabledServerIds.push(serverId)
      // A collection enabled anywhere renders as enabled; per-server detail is
      // visible through enabledServerIds.
      existing.enabled = existing.enabled || item.enabled
    } else {
      into.set(key, {
        ...item,
        serverIds: [serverId],
        enabledServerIds: item.enabled ? [serverId] : [],
      })
    }
  }
}

// Ignore responses from an older load that resolve after a newer one (e.g. a
// reconnect refetch racing a settings refresh).
let loadGeneration = 0

export const useCollectionStore = create<CollectionState>((set) => ({
  collections: [],
  loaded: false,
  lastRefresh: 0,

  load: async () => {
    const generation = ++loadGeneration
    const { connectedServers } = useConnectionStore.getState()
    const connected = connectedServers()
    if (connected.length === 0) {
      set({ collections: [], loaded: true, lastRefresh: Date.now() })
      return
    }
    const merged = new Map<string, MergedCollection>()
    await Promise.all(connected.map(async (server) => {
      try {
        const items = await collectionApi.list(server.id)
        mergeServerCollections(server.id, items, merged)
      } catch {
        // A server that fails to answer just contributes no collections.
      }
    }))
    if (generation !== loadGeneration) return
    set({ collections: [...merged.values()], loaded: true, lastRefresh: Date.now() })
  },

  refresh: () => {
    set({ loaded: false })
    void useCollectionStore.getState().load()
  },
}))

// Keep collections in step with connectivity wherever a connect/disconnect
// happens (servers popover, sidebar, host bridge sync): reload whenever the
// connected set changes. Compared by joined ids because zustand hands a new
// array on every set.
useConnectionStore.subscribe((state, prev) => {
  if (state.connectedServerIds.join(',') !== prev.connectedServerIds.join(',')) {
    useCollectionStore.getState().load()
  }
})
