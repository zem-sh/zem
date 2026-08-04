import { addonApi } from '@/lib/api'

interface AddonCommandDef {
  name: string
  kind: 'query' | 'mutation'
  description: string
  pane: string | null
  addonId: string
}

class AddonCommandCache {
  private paneCommands = new Map<string, AddonCommandDef[]>()
  private loaded = false

  async getCommandsForPane(_paneId: number, paneKind: string): Promise<AddonCommandDef[]> {
    const cached = this.paneCommands.get(paneKind)
    if (cached) return cached
    return []
  }

  async getCommandsForKind(paneKind: string): Promise<AddonCommandDef[]> {
    const cached = this.paneCommands.get(paneKind)
    if (cached) return cached
    return []
  }

  async loadAll(): Promise<void> {
    if (this.loaded) return
    try {
      const metas = await addonApi.listInstalled()
      await Promise.allSettled(metas.map(async (meta) => {
        try {
          const manifest = await addonApi.getManifest(meta.id)
          for (const cmd of manifest.commands ?? []) {
            const pane = cmd.pane || null
            if (pane) {
              if (!this.paneCommands.has(pane)) {
                this.paneCommands.set(pane, [])
              }
              this.paneCommands.get(pane)!.push({
                name: cmd.name,
                kind: cmd.kind === 'query' ? 'query' : 'mutation',
                description: cmd.description || '',
                pane,
                addonId: meta.id,
              })
            }
          }
        } catch {}
      }))
      this.loaded = true
    } catch {
      // Ignore errors during preload
    }
  }

  invalidate(): void {
    this.paneCommands.clear()
    this.loaded = false
  }

  invalidateKind(paneKind: string): void {
    this.paneCommands.delete(paneKind)
  }
}

export const addonCache = new AddonCommandCache()
