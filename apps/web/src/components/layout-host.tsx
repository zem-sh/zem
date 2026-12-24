import { useSyncExternalStore } from 'react'
import TilingLayout from '@/components/tiling'
import { layoutRegistry } from '@zem-sh/pane'
import { useLayoutPaneEvents } from '@/lib/use-layout-pane-events'

function useLayoutRegistryVersion() {
  return useSyncExternalStore(
    layoutRegistry.subscribe,
    layoutRegistry.version,
    layoutRegistry.version,
  )
}

/** Every session and tab stays mounted; TilingLayout places each tab with its engine. */
export function LayoutHost() {
  useLayoutRegistryVersion()
  useLayoutPaneEvents()
  return <TilingLayout />
}
