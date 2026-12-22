import { useLayoutStore } from "@/store/layout-store"
import { deletePane, type TreeSession } from '@/lib/queries'
import type { CollectionPane } from './sidebar-collection'
import { PaneItem, showPaneContextMenu } from './sidebar-session'
import { useSidebar, SidebarGroup, SidebarGroupLabel } from '@/components/sidebar'

type PinnedPaneWithSession = CollectionPane & { sessionId: number; sessionName: string }

export function PinnedBody({
  panes,
  sessions,
}: {
  panes: PinnedPaneWithSession[]
  sessions: TreeSession[]
}) {
  const { focusedPaneId, focusPaneById } = useLayoutStore()
  const { isMobile, setOpen } = useSidebar()

  if (panes.length === 0) return <></>;
  return (
    <SidebarGroup>
      <SidebarGroupLabel className="pb-2.5">
        <span className="truncate px-2">pinned</span>
      </SidebarGroupLabel>
      <div className="flex flex-col gap-2 pb-2 text-sm">
        {panes.map((pane) => {
          const treeWs = sessions.find(s => s.id === pane.sessionId)
          return (
            <PaneItem
              key={pane.id}
              pane={{ ...pane, pinned: false }}
              isFocused={focusedPaneId === pane.id}
              className={focusedPaneId === pane.id ? 'bg-muted-foreground/15' : 'bg-foreground/5 hover:bg-foreground/10'}
              showSessionName
              sessionName={pane.sessionName}
              onFocusPane={() => {
                focusPaneById(pane.id)
                if (isMobile) setOpen(false)
              }}
              onContextMenu={(e) => {
                showPaneContextMenu(e, pane.sessionId, pane.id, pane.kind, treeWs, 0)
              }}
              onClose={() => deletePane(pane.id).catch(() => { })}
            />
          )
        })}
      </div>
    </SidebarGroup>
  )
}
