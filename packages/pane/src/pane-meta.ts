type PaneMeta = Record<string, unknown>

class PaneMetaRegistry {
  private meta = new Map<number, PaneMeta>()

  set(paneId: number, data: PaneMeta): void {
    const existing = this.meta.get(paneId) ?? {}
    this.meta.set(paneId, { ...existing, ...data })
  }

  get(paneId: number): PaneMeta | undefined {
    return this.meta.get(paneId)
  }

  delete(paneId: number): void {
    this.meta.delete(paneId)
  }
}

export const paneMetaRegistry = new PaneMetaRegistry()
