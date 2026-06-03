class PaneMetaRegistry {
  private meta = new Map<string, { cwd?: string; scrollback?: string; terminal?: any }>()

  set(paneUuid: string, data: { cwd?: string; scrollback?: string; terminal?: any }) {
    const existing = this.meta.get(paneUuid) ?? {}
    this.meta.set(paneUuid, { ...existing, ...data })
  }

  get(paneUuid: string): { cwd?: string; scrollback?: string; terminal?: any } | undefined {
    return this.meta.get(paneUuid)
  }

  delete(paneUuid: string): void {
    this.meta.delete(paneUuid)
  }
}

export const paneMeta = new PaneMetaRegistry()
