import type { PaneDescriptor } from './types'

class PaneRegistry {
  private panes = new Map<string, PaneDescriptor>()

  register(descriptor: PaneDescriptor): void {
    this.panes.set(descriptor.kind, descriptor)
  }

  unregister(kind: string): void {
    this.panes.delete(kind)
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
