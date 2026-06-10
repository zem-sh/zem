import { addonApi, type AddonCommandDef } from '@/lib/api'

class AddonCommandCache {
  private paneCommands = new Map<string, AddonCommandDef[]>()
  private loaded = false

  async getCommandsForPane(paneUuid: string, paneKind: string): Promise<AddonCommandDef[]> {
    const cached = this.paneCommands.get(paneKind)
    if (cached) return cached

    try {
      const commands = await addonApi.paneCommands(paneUuid)
      this.paneCommands.set(paneKind, commands)
      return commands
    } catch {
      return []
    }
  }

  async getCommandsForKind(paneKind: string): Promise<AddonCommandDef[]> {
    const cached = this.paneCommands.get(paneKind)
    if (cached) return cached
    return []
  }

  async loadAll(): Promise<void> {
    if (this.loaded) return
    try {
      const addons = await addonApi.listInstalled()
      for (const addon of addons) {
        for (const kind of addon.pane_kinds) {
          if (!this.paneCommands.has(kind)) {
            this.paneCommands.set(kind, [])
          }
        }
      }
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
