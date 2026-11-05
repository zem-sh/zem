import { useSyncExternalStore } from 'react'
import { paneRegistry } from './registry'
import type { PaneDescriptor } from './types'

// Bound wrappers: useSyncExternalStore invokes these unbound, and the registry
// methods rely on `this`.
const subscribe = (listener: () => void) => paneRegistry.subscribe(listener)
const getVersion = () => paneRegistry.getVersion()
const getSnapshot = () => paneRegistry.getSnapshot()

/**
 * The registered pane descriptors, re-rendering whenever the registry changes.
 *
 * Panes are registered asynchronously (the core extension is installed and
 * imported after boot), so a component that snapshots `paneRegistry.getAll()`
 * once during render keeps showing stale panes. Read them through this hook
 * instead.
 */
export function useRegisteredPanes(): PaneDescriptor[] {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** A single registered pane descriptor, reactive to late registration. */
export function useRegisteredPane(kind: string): PaneDescriptor | undefined {
  useSyncExternalStore(subscribe, getVersion, getVersion)
  return paneRegistry.get(kind)
}
