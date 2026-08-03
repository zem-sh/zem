import type { PaneDescriptor } from './types'

class PaneRegistry {
  private panes = new Map<string, PaneDescriptor>()
  private listeners = new Set<() => void>()

  register(descriptor: PaneDescriptor): void {
    this.panes.set(descriptor.kind, descriptor)
    this.emit()
  }

  unregister(kind: string): void {
    if (this.panes.delete(kind)) this.emit()
  }

  /** Notified whenever a pane is registered or unregistered. Panes install
   *  asynchronously, so consumers deriving state from the registry (keybindings,
   *  command palette) must re-read on change rather than snapshot once. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private emit(): void {
    for (const listener of this.listeners) listener()
  }

  get(kind: string): PaneDescriptor | undefined {
    return this.panes.get(kind)
  }

  getAll(): PaneDescriptor[] {
    return Array.from(this.panes.values())
  }

  getTitle(kind: string): string {
    return this.panes.get(kind)?.title ?? 'Pane'
  }

  getIcon(kind: string): PaneDescriptor['icon'] | undefined {
    return this.panes.get(kind)?.icon
  }

  get defaultKind(): string {
    const first = this.panes.keys().next()
    return first.done ? 'terminal' : first.value
  }
}

export const paneRegistry = new PaneRegistry()

// Expose globally so CDN-loaded pane bundles can access the same singleton instance
if (typeof window !== 'undefined') {
  (window as any).__zemPaneRegistry = paneRegistry
}
