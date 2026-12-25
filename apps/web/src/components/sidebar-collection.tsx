import { ScrollFade } from "./scroll-fade"
import { PaneItem } from './sidebar-session'
import { useShallow } from 'zustand/react/shallow'
import { useLayoutStore } from '@/store/layout-store'
import { useConnectionStore } from '@/store/connection-store'
import { isMinimized } from '@/types/tiling'
import { deletePane, type TreeSession } from '@/lib/queries'
import { useSidebar } from '@/components/sidebar'

export type CollectionPane = {
  id: number
  title: string
  kind: string
  icon: string | null
  cwd: string | null
  status: string
  collections: string[]
  extra?: Record<string, unknown>
  description?: string | null
}

export function CollectionBody({
  panes,
  sessions,
  isEmpty,
}: {
  collection: { id: string; name: string }
  panes: CollectionPane[]
  sessions: TreeSession[]
  isEmpty: boolean
}) {
  const { focusedPaneId, focusPaneById, setPaneState } = useLayoutStore(
    useShallow(s => ({
      focusedPaneId: s.focusedPaneId,
      focusPaneById: s.focusPaneById,
      setPaneState: s.setPaneState,
    })),
  )
  // The list is built from the sessions tree; the layout store is what knows
  // whether a pane is currently minimized — select just those ids.
  const minimizedPaneIds = useLayoutStore(useShallow(s => {
    const ids: number[] = []
    for (const session of s.sessions) {
      for (const tab of session.tabs) {
        for (const pane of tab.panes) if (isMinimized(pane)) ids.push(pane.id)
      }
    }
    return ids
  }))
  const canEdit = useConnectionStore(s => s.canEdit)
  const { isMobile, setOpen } = useSidebar()

  const isPaneMinimized = (paneId: number) => minimizedPaneIds.includes(paneId)

  return (
    <div className="flex min-h-0 flex-1 py-2 px-0.5 flex-col text-sm">
      {isEmpty ? (
        <p className="p-4 text-center text-xs text-muted-foreground">No items in this collection</p>
      ) : (
        <ScrollFade className="space-y-2">
          {panes.map((pane) => {
            const session = sessions.find((w) =>
              w.tabs.some((t) =>
                t.tiles.some((tile) => tile.panes.some((p) => p.id === pane.id))
              )
            )
            return (
              <PaneItem
                key={pane.id}
                pane={pane}
                isFocused={focusedPaneId === pane.id}
                showSessionName
                sessionName={session?.name}
                onFocusPane={() => {
                  // A minimized pane is out of the layout, so focusing it alone
                  // shows nothing: bring it back first, then focus it.
                  if (canEdit && isPaneMinimized(pane.id)) {
                    void setPaneState(pane.id, { minimized: false }).then(() => focusPaneById(pane.id))
                  } else {
                    focusPaneById(pane.id)
                  }
                  if (isMobile) setOpen(false)
                }}
                onClose={() => deletePane(pane.id).catch(() => { })}
              />
            )
          })}
        </ScrollFade>
      )}
    </div>
  )
}
