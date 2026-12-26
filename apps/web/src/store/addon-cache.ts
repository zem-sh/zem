import { addonApi } from '@/lib/api'

export interface AddonOperationDef {
  name: string
  title?: string
  kind: 'query' | 'mutation'
  description: string
  pane: string
  requiresInstance: boolean
  addonId: string
}

class AddonOperationCache {
  private operations = new Map<string, AddonOperationDef[]>()
  private loaded = false
  private loading: Promise<void> | null = null
  /** Bumped by invalidate() so an in-flight fetch cannot commit stale results. */
  private generation = 0

  async getOperationsForKind(paneKind: string): Promise<AddonOperationDef[]> {
    return this.operations.get(paneKind) ?? []
  }

  async loadAll(): Promise<void> {
    if (this.loaded) return
    // Concurrent callers (idle prefetch plus an open palette) share one fetch
    // instead of each pulling every addon manifest.
    if (this.loading) return this.loading
    const generation = this.generation
    const pending = (async () => {
      const metas = await addonApi.listInstalled()
      const collected = new Map<string, AddonOperationDef[]>()
      await Promise.allSettled(metas.map(async meta => {
        try {
          const manifest = await addonApi.getManifest(meta.id)
          for (const operation of manifest.operations ?? []) {
            if (operation.scope !== 'pane' || !operation.pane) continue
            const definition: AddonOperationDef = {
              name: operation.name,
              title: operation.title || undefined,
              kind: operation.kind === 'query' ? 'query' : 'mutation',
              description: operation.description || '',
              pane: operation.pane,
              requiresInstance: operation.requires_instance !== false,
              addonId: meta.id,
            }
            const entries = collected.get(operation.pane) ?? []
            entries.push(definition)
            collected.set(operation.pane, entries)
          }
        } catch {
          // One unavailable addon must not hide operations from other addons.
        }
      }))
      // An invalidate() during the fetch discards this result entirely.
      if (generation !== this.generation) return
      this.operations = collected
      this.loaded = true
    })()
    this.loading = pending
    try {
      await pending
    } finally {
      // Only clear our own flight: an invalidate() during the fetch may have
      // already started a newer one that must not be dropped.
      if (this.loading === pending) this.loading = null
    }
  }

  invalidate(): void {
    this.operations.clear()
    this.loaded = false
    this.loading = null
    this.generation++
  }

  invalidateKind(paneKind: string): void {
    this.operations.delete(paneKind)
  }
}

export const addonCache = new AddonOperationCache()
