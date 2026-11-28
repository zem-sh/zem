
import { Icon } from '@zem-sh/pane'
import { CheckIcon } from '@hugeicons/core-free-icons'
import { paneApi, collectionApi } from '@/lib/api'
import { useCollectionStore } from '@/store/collection-store'
import { useConnectionStore } from '@/store/connection-store'
import { useContextMenuStore, type ContextMenuItem } from '@/store/context-menu-store'
import { getQueryClient } from '@/lib/queries'

async function fetchPinned(paneId: number): Promise<string[]> {
  try {
    return await paneApi.getCollections(paneId)
  } catch {
    return []
  }
}

/**
 * Build the "Collections" submenu children for a pane.
 *
 * Lists every enabled collection with a checkmark when it is explicitly pinned
 * to the pane. Clicking a row re-fetches the current pinned state, writes the
 * updated `pane_collections` assignments, and refreshes pane queries so the
 * sidebar grouping updates immediately.
 */
async function buildPaneCollectionsMenu(paneId: number): Promise<ContextMenuItem[]> {
  let collections = useCollectionStore.getState().collections
  if (collections.length === 0) {
    try {
      const items = await collectionApi.list()
      collections = items.map(c => ({ ...c, serverIds: [], enabledServerIds: c.enabled ? [] : [] }))
    } catch {
      collections = []
    }
  }
  const enabled = collections.filter(c => c.enabled)

  if (enabled.length === 0) {
    return [{ type: 'item', label: 'No collections', disabled: true }]
  }

  const pinned = await fetchPinned(paneId)

  return enabled.map(c => {
    const isPinned = pinned.includes(c.id)
    return {
      type: 'item' as const,
      label: c.name,
      icon: isPinned ? <Icon icon={CheckIcon} size="md" className="text-primary shrink-0" /> : <span className="size-3.5 shrink-0" />,
      onClick: async () => {
        // Re-fetch so rapid toggles never clobber each other from a stale base.
        const current = await fetchPinned(paneId)
        const next = new Set(current)
        if (next.has(c.id)) next.delete(c.id)
        else next.add(c.id)
        try {
          await paneApi.setCollections(paneId, Array.from(next))
          getQueryClient()?.invalidateQueries({ queryKey: ['panes'] })
          // Server also broadcasts `collections_changed`; the local event keeps
          // the sidebar fresh even before the WS round-trip lands.
          window.dispatchEvent(new CustomEvent('collections_changed', { detail: {} }))
        } catch {
          window.dispatchEvent(new CustomEvent('show-toast', {
            detail: { title: 'Failed to update collections', status: 'error', duration: 3000 },
          }))
        }
      },
    } as ContextMenuItem
  })
}

/**
 * Create the "Collections" submenu entry for a pane context menu.
 *
 * Returns `null` when the user is a viewer (read-only), so pin/unpin actions
 * are never offered. The entry renders a "Loading…" placeholder immediately
 * and is patched in-place once the collections + pinned state arrive — the
 * context menu itself never waits on the network.
 */
export function createCollectionsMenuEntry(paneId: number): ContextMenuItem | null {
  if (!useConnectionStore.getState().canEdit) return null

  const entry: ContextMenuItem = {
    type: 'item',
    label: 'Collections',
    children: [{ type: 'item', label: 'Loading…', disabled: true }],
  }

  buildPaneCollectionsMenu(paneId)
    .then(children => {
      useContextMenuStore.getState().patchItems(items =>
        items.map(it => (it === entry ? { ...it, children } : it))
      )
    })
    .catch(() => {
      useContextMenuStore.getState().patchItems(items =>
        items.map(it => (it === entry ? { ...it, children: [{ type: 'item', label: 'No collections', disabled: true }] } : it))
      )
    })

  return entry
}
