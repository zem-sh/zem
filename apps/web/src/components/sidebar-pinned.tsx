import { paneRegistry, useRegisteredPanes } from "@zem-sh/pane"
import { useLayoutStore } from "@/store/layout-store"
import { togglePanePinned, type TreeSession } from '@/lib/queries'
import type { CollectionPane } from './sidebar-collection'
import { useContextMenuStore } from '@/store/context-menu-store'
import { AgentPaneIcon, getPaneAgent } from './agent-icon'
import { paneAddonId, resolvePaneTitle } from '@/lib/pane-title'
import { PANE_STATUS_LABEL, paneDotColor } from './sidebar-session'
import { SquareIcon } from '@hugeicons/core-free-icons'
import { cn } from '@/lib/utils'
import { useSidebar } from '@/components/sidebar'

type PinnedPaneWithSession = CollectionPane & { sessionId: number; sessionName: string }

/**
 * A compact version
 * of `PaneItem`: icon, title and status dot only — no pin icon, session name
 * or description.
 */
export function PinnedPaneItem({
  pane,
  isFocused,
  onFocusPane,
  onContextMenu,
}: {
  pane: PinnedPaneWithSession
  isFocused: boolean
  onFocusPane: () => void
  onContextMenu: (e: React.MouseEvent) => void
}) {
  useRegisteredPanes()
  const title = resolvePaneTitle(pane)
  const agent = getPaneAgent(pane.extra)
  return (
    <button
      type="button"
      data-pane-id={pane.id}
      data-flash
      data-flash-action="click"
      data-flash-label={title}
      onClick={onFocusPane}
      onContextMenu={onContextMenu}
      title={title}
      className={cn(
        'group/pinned bg-foreground/5 h-16 flex flex-col items-center justify-center gap-1.5 rounded-lg p-1.5 cursor-pointer transition-colors min-w-0 overflow-hidden relative w-[calc(25%-0.375rem)]',
        isFocused ? 'bg-foreground/10 text-foreground' : 'text-muted-foreground hover:bg-foreground/10'
      )}
    >
      <div className="size-10 flex justify-center items-center rounded-lg shrink-0 bg-card">
        <AgentPaneIcon icon={pane.icon} agent={agent} addonId={paneAddonId(pane.kind)} fallback={paneRegistry.getIcon(pane.kind) ?? SquareIcon} className="size-5" />

      </div>
      <span className="absolute bottom-2 right-2 size-1.5">
        {pane.status !== "idle" && (
          <span className={cn('block size-1.5 rounded-full', paneDotColor(pane.status))} />
        )}
      </span>
      {PANE_STATUS_LABEL[pane.status] && <span className="sr-only">{PANE_STATUS_LABEL[pane.status]}</span>}
    </button>
  )
}

export function PinnedBody({
  panes,
}: {
  panes: PinnedPaneWithSession[]
  sessions: TreeSession[]
}) {
  const { focusedPaneId, focusPaneById } = useLayoutStore()
  const { isMobile, setOpen } = useSidebar()

  if (panes.length === 0) return <></>;
  return (
    <div className="flex flex-wrap gap-2 text-sm">
      {panes.map((pane) => (
        <PinnedPaneItem
          key={pane.id}
          pane={pane}
          isFocused={focusedPaneId === pane.id}
          onFocusPane={() => {
            focusPaneById(pane.id)
            if (isMobile) setOpen(false)
          }}
          onContextMenu={(e) => {
            e.preventDefault()
            e.stopPropagation()
            useContextMenuStore.getState().show(e.clientX, e.clientY, [
              { type: 'item', label: 'Unpin', onClick: () => togglePanePinned(pane.id, false).catch(() => { }) },
              { type: 'item', label: 'Focus', onClick: () => focusPaneById(pane.id) },
            ])
          }}
        />
      ))}
    </div>
  )
}
