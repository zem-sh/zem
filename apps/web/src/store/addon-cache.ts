import { addonApi } from '@/lib/api'

export interface AddonOperationDef {
  name: string
  title?: string
  kind: 'query' | 'mutation'
  description: string
  pane: string
  addonId: string
}

class AddonOperationCache {
  private operations = new Map<string, AddonOperationDef[]>()
  private loaded = false

  async getOperationsForKind(paneKind: string): Promise<AddonOperationDef[]> {
    return this.operations.get(paneKind) ?? []
  }

  async loadAll(): Promise<void> {
    if (this.loaded) return
    const metas = await addonApi.listInstalled()
    await Promise.allSettled(metas.map(async meta => {
      try {
        const manifest = await addonApi.getManifest(meta.id)
        for (const operation of manifest.operations ?? []) {
          const definition: AddonOperationDef = {
            name: operation.name,
            title: operation.title || undefined,
            kind: operation.kind === 'query' ? 'query' : 'mutation',
            description: operation.description || '',
            pane: operation.pane,
            addonId: meta.id,
          }
          const entries = this.operations.get(operation.pane) ?? []
          entries.push(definition)
          this.operations.set(operation.pane, entries)
        }
      } catch {
        // One unavailable addon must not hide operations from other addons.
      }
    }))
    this.loaded = true
  }

  invalidate(): void {
    this.operations.clear()
    this.loaded = false
  }

  invalidateKind(paneKind: string): void {
    this.operations.delete(paneKind)
  }
}

export const addonCache = new AddonOperationCache()
