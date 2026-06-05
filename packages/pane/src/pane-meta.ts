type PaneMeta = Record<string, unknown>

class PaneMetaRegistry {
  private meta = new Map<string, PaneMeta>()

  set(paneUuid: string, data: PaneMeta): void {
    const existing = this.meta.get(paneUuid) ?? {}
    this.meta.set(paneUuid, { ...existing, ...data })
  }

  get(paneUuid: string): PaneMeta | undefined {
    return this.meta.get(paneUuid)
  }

  delete(paneUuid: string): void {
    this.meta.delete(paneUuid)
  }
}

export const paneMetaRegistry = new PaneMetaRegistry()
