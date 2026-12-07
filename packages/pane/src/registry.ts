import type { PaneDescriptor, RegisteredPaneDescriptor } from './types'

class PaneRegistry {
  private panes = new Map<string, RegisteredPaneDescriptor>()
  private listeners = new Set<() => void>()
  /** Server-declared pane ids. Empty until the server catalog is synced. */
  private serverIds = new Set<string>()
  /** Extension whose bundle is currently registering panes. */
  private scope: string | null = null
  /** Whether the catalog and the extension bundles are still on their way. */
  private loading = false
  /** Bumped on every mutation so React can detect changes in O(1). */
  private version = 0
  /** Cached array snapshot; invalidated on mutation. */
  private snapshot: RegisteredPaneDescriptor[] | null = null

  /**
   * Run an extension bundle's `register()` with that extension's id in scope,
   * so every descriptor it declares is stamped as `<extension id>:<kind>`.
   * Pane kinds are only unique within an extension; the id is what identifies
   * a pane everywhere else — as a registry key, a stored pane and a preset.
   */
  registerFromExtension(extensionId: string, register: () => void): void {
    const previous = this.scope
    this.scope = extensionId
    try {
      register()
    } finally {
      this.scope = previous
    }
  }

  register(descriptor: PaneDescriptor): void {
    const id = descriptor.id ?? (this.scope ? `${this.scope}:${descriptor.kind}` : '')
    if (!id) {
      throw new Error(
        `pane '${descriptor.kind}' was registered outside an extension — use registerFromExtension()`,
      )
    }
    // A frontend package may describe a pane, but it cannot make that pane
    // valid. Once the server catalog is known, only server-declared ids may
    // enter the client registry.
    if (!this.serverIds.has(id)) return
    this.panes.set(id, { ...descriptor, id })
    this.emit()
  }

  /**
   * Apply the server's authoritative pane catalog. This also removes local
   * descriptors whose server addon is unavailable, so menus and renderers do
   * not advertise panes the server cannot create or manage.
   */
  setServerIds(ids: readonly string[]): void {
    this.serverIds = new Set(ids)
    let changed = false
    for (const id of this.panes.keys()) {
      if (!this.serverIds.has(id)) {
        this.panes.delete(id)
        changed = true
      }
    }
    if (changed) this.emit()
  }

  hasServerId(id: string): boolean {
    return this.serverIds.has(id)
  }

  getServerIds(): string[] | null {
    return Array.from(this.serverIds)
  }

  /**
   * Mark the pane catalog as still loading, or as settled.
   *
   * A pane whose descriptor is not in the registry yet is not unknown while this
   * is set — it is on its way, and a renderer shows a loading state rather than
   * an error. That window is the whole of a cold boot: the catalog is fetched
   * and every extension bundle imported before any descriptor exists.
   */
  setLoading(loading: boolean): void {
    if (this.loading === loading) return
    this.loading = loading
    this.emit()
  }

  isLoading(): boolean {
    return this.loading
  }

  unregister(idOrKind: string): void {
    // Panes unregister themselves by bare kind from inside an extension scope.
    const id =
      this.scope && !idOrKind.includes(':') ? `${this.scope}:${idOrKind}` : idOrKind
    if (this.panes.delete(id)) this.emit()
  }

  /** Notified whenever a pane is registered or unregistered. Panes install
   *  asynchronously, so consumers deriving state from the registry (keybindings,
   *  command palette) must re-read on change rather than snapshot once. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private emit(): void {
    this.version += 1
    this.snapshot = null
    for (const listener of this.listeners) listener()
  }

  /** Monotonic revision, suitable as a `useSyncExternalStore` snapshot. */
  getVersion(): number {
    return this.version
  }

  /** Stable array snapshot for `useSyncExternalStore`; changes only on mutation. */
  getSnapshot(): RegisteredPaneDescriptor[] {
    if (!this.snapshot) this.snapshot = Array.from(this.panes.values())
    return this.snapshot
  }

  get(id: string): RegisteredPaneDescriptor | undefined {
    return this.panes.get(id)
  }

  getAll(): RegisteredPaneDescriptor[] {
    return Array.from(this.panes.values())
  }

  getTitle(id: string): string {
    return this.panes.get(id)?.title ?? 'Pane'
  }

  getIcon(id: string): RegisteredPaneDescriptor['icon'] | undefined {
    return this.panes.get(id)?.icon
  }

  /** The id of the first registered pane, or `''` when the catalog is empty. */
  get defaultPaneId(): string {
    const first = this.panes.keys().next()
    return first.done ? '' : first.value
  }
}

export const paneRegistry = new PaneRegistry()

// Expose globally so CDN-loaded pane bundles can access the same singleton instance
if (typeof window !== 'undefined') {
  (window as any).__zemPaneRegistry = paneRegistry
}
