import { useLayoutStore, type Pane } from '@/store/layout-store'
import { deletePane, updatePane } from '@/lib/queries'
import { paneAddonId, resolvePaneTitle } from '@/lib/pane-title'
import { AgentPaneIcon, getPaneAgent } from '@/components/agent-icon'
import { paneRegistry, useRegisteredPanes } from '@zem-sh/pane'
import { Cancel01Icon, ChevronDownIcon, GripVerticalIcon, Layout2ColumnIcon, Layout2RowIcon, SquareIcon, MinusSignIcon, ArrowShrinkIcon, AppWindowIcon, PictureInPicture01Icon, PictureInPictureExitIcon } from '@hugeicons/core-free-icons'
import { cn } from '@/lib/utils'
import { Icon, DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, Button } from '@zem-sh/ui'
import { IconPicker } from '@/components/icon-picker'
import { MenuItem } from '@/components/menu-item'

export function PaneHeader({
  pane,
  isFocused,
  onFocus,
  viewer = false,
}: {
  pane: Pane
  isFocused: boolean
  onFocus: (paneId: number) => void
  viewer?: boolean
}) {
  // The displayed name comes fully resolved from the server (resolved_name);
  // the pane kind is the only fallback.
  const title = resolvePaneTitle(pane)
  const allPanes = useRegisteredPanes()
  const setPaneState = useLayoutStore(s => s.setPaneState)
  const tabLayoutType = useLayoutStore(s => {
    for (const session of s.sessions) {
      const tab = session.tabs.find(t => t.panes.some(p => p.id === pane.id))
      if (tab) return tab.layoutType ?? 'tiling'
    }
    return 'tiling'
  })
  const floating = !!pane.layoutState?.float
  const tilingEngine = tabLayoutType === 'tiling'
  // The grip starts a tiling reorder drag, including docking a floated pane
  // back into a column or row. The floating desktop engine has no grid, so
  // those windows move by the title bar and have no handle.
  const showDragHandle = tilingEngine

  const handleNewPane = (kind: string) => {
    if (viewer) return
    window.dispatchEvent(new CustomEvent('pane:new-tile', { detail: { kind } }))
  }

  const handleSplitDown = (kind: string) => {
    if (viewer) return
    window.dispatchEvent(new CustomEvent('pane:split-down', { detail: { kind } }))
  }

  return (
    <div
      className={cn(
        // Container query root: the pane-creating controls collapse on their own
        // when the header (i.e. the pane) gets narrow, no width state needed.
        '@container flex justify-between items-center gap-1 h-8 my-1 shrink-0 select-none',
        isFocused ? 'text-foreground' : 'text-muted-foreground',
      )}
      onClick={() => { if (!viewer) onFocus(pane.id) }}
    >
      <div className={cn('flex min-w-0 flex-1 items-center gap-2', !showDragHandle && 'pl-2')}>
        {showDragHandle && (
        <Button
          variant="ghost"
          size="icon-xs"
          data-drag-handle
          className="cursor-grab pl-2"
          disabled={viewer}
        >
          <Icon icon={GripVerticalIcon} size="sm" />
        </Button>
        )}

        {/* Icon */}
        <IconPicker
          value={pane.icon ?? null}
          onSelect={(iconValue) => {
            if (viewer) return
            updatePane(pane.id, { icon: iconValue ?? undefined }).catch(() => { })
          }}
        >
          <div className='size-4 shrink-0 hover:bg-secondary rounded cursor-pointer'>
            <AgentPaneIcon icon={pane.icon} agent={getPaneAgent(pane.extra)} addonId={paneAddonId(pane.kind)} fallback={paneRegistry.getIcon(pane.kind) ?? SquareIcon} className='size-4' />
          </div>
        </IconPicker>

        {/* Title */}
        <span className=" px-2 text-sm truncate flex-1 min-w-0">{title}</span>
      </div>
      <div className='flex shrink-0 items-center'>
        {/* New Pane / Split Down are tiling column operations. A floated pane
            is off the grid, so those splits do not apply until it is docked. */}
        {tilingEngine && !floating && (
        <>
        <div className="items-center flex mr-4 rounded-md @max-[420px]:hidden">
          <Button
            variant="ghost"
            size="icon-sm"
            data-flash-label="New Pane"
            onClick={(e) => {
              e.stopPropagation()
              if (viewer) return
              handleNewPane(paneRegistry.defaultPaneId)
            }}
            title="New Pane"
            disabled={viewer}
          >
            <Icon icon={Layout2ColumnIcon} size="md" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger onClick={(e) => e.stopPropagation()}>
              <Icon icon={ChevronDownIcon} size="sm" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={2} className="w-64">
              {allPanes.map(p => (
                <MenuItem
                  key={p.id}
                  icon={<Icon icon={p.icon} />}
                  label={p.title}
                  description={p.description}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (viewer) return
                    handleNewPane(p.id)
                  }}
                />
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="items-center flex mr-6 @max-[420px]:hidden">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={(e) => {
              e.stopPropagation()
              if (viewer) return
              handleSplitDown(paneRegistry.defaultPaneId)
            }}

            data-flash-label="Split Down"
            title="Split Down"
            disabled={viewer}
          >
            <Icon icon={Layout2RowIcon} size="md" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger onClick={(e) => e.stopPropagation()}>
              <Icon icon={ChevronDownIcon} size="sm" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={2} className="w-64">
              {allPanes.map(p => (
                <MenuItem
                  key={p.id}
                  icon={<Icon icon={p.icon} />}
                  label={p.title}
                  description={p.description}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (viewer) return
                    handleSplitDown(p.id)
                  }}
                />
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        </>
        )}

        {/* Float button — tiling overlay only. The floating desktop engine
            already treats every pane as a window. */}
        {tilingEngine && (
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={viewer}
          data-flash-label={floating ? 'Dock Pane' : 'Float Pane'}
          onClick={(e) => {
            e.stopPropagation()
            if (viewer) return
            setPaneState(pane.id, { floating: !floating })
          }}
          title={floating ? 'Dock Pane' : 'Float Pane'}
        >
          <Icon icon={floating ? PictureInPictureExitIcon : PictureInPicture01Icon} size="lg" />
        </Button>
        )}
        {/* Minimize button */}
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={viewer}
          data-flash-label="Minimize Pane"
          onClick={(e) => {
            e.stopPropagation()
            if (viewer) return
            setPaneState(pane.id, { minimized: true })
          }}
          title="Minimize Pane"
        >
          <Icon icon={MinusSignIcon} size="lg" />
        </Button>
        {/* Close button */}
        <Button
          variant="ghost"
          size="icon-sm"
          className='mr-1'
          disabled={viewer}
          data-flash-label="Close Pane"
          onClick={(e) => {
            e.stopPropagation()
            if (viewer) return
            deletePane(pane.id).catch(() => { })
          }}
          title="Close Pane"
        >
          <Icon icon={Cancel01Icon} size="lg" />
        </Button>
      </div>
    </div>
  )
}
