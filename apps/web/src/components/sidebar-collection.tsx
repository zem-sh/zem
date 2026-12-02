import { ScrollFade } from "./scroll-fade"
import { PaneItem } from './sidebar-session'
import { useLayoutStore } from '@/store/layout-store'
import { deletePane, type TreeSession } from '@/lib/queries'
import { useSidebar } from '@/components/ui/sidebar'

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
  const { focusedPaneId, focusPaneById } = useLayoutStore()
  const { isMobile, setOpen } = useSidebar()

  return (
    <div className="flex min-h-0 flex-1 py-2 px-0.5 flex-col text-sm">
      {isEmpty ? (
        <p className="p-4 text-center text-xs text-muted-foreground">No items in this collection</p>
      ) : (
        <ScrollFade>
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
                isHovered={false}
                onHover={() => { }}
                showSessionName
                sessionName={session?.name}
                onFocusPane={() => {
                  focusPaneById(pane.id)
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
