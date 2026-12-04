import { useLayoutStore, type Pane } from '@/store/layout-store'
import { deletePane, updatePane } from '@/lib/queries'
import { resolvePaneTitle } from '@/lib/pane-title'
import { AgentPaneIcon, getPaneAgent } from '@/components/agent-icon'
import { paneRegistry, useRegisteredPanes } from '@zem-sh/pane'
import { Cancel01Icon, ChevronDownIcon, GripVerticalIcon, Layout2ColumnIcon, Layout2RowIcon, SquareIcon } from '@hugeicons/core-free-icons'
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
        'flex justify-between bg-muted m-2 rounded-sm items-center gap-1 h-8 shrink-0 select-none',
        isFocused ? 'text-foreground' : 'text-muted-foreground',
      )}
      onClick={() => { if (!viewer) onFocus(pane.id) }}
    >
      <div className='flex min-w-0 flex-1 items-center gap-2'>
        {/* Drag handle */}
        <Button
          variant="ghost"
          size="icon-xs"
          data-drag-handle
          className="cursor-grab"
          disabled={viewer}
        >
          <Icon icon={GripVerticalIcon} size="sm" />
        </Button>

        {/* Icon */}
        <IconPicker
          value={pane.icon ?? null}
          onSelect={(iconValue) => {
            if (viewer) return
            updatePane(pane.id, { icon: iconValue ?? undefined }).catch(() => { })
          }}
        >
          <div className='size-4 shrink-0 hover:bg-secondary rounded cursor-pointer'>
            <AgentPaneIcon icon={pane.icon} agent={getPaneAgent(pane.extra)} fallback={paneRegistry.getIcon(pane.kind) ?? SquareIcon} className='size-4' />
          </div>
        </IconPicker>

        {/* Title */}
        <span className="text-xs truncate flex-1 min-w-0">{title}</span>
      </div>
      <div className='flex shrink-0 items-center gap-2'>
        {/* New Pane button group */}
        <div className="items-center flex px-2 py-0.5  rounded-md ring ring-border ">
          <button
            onClick={(e) => {
              e.stopPropagation()
              if (viewer) return
              handleNewPane(paneRegistry.defaultPaneId)
            }}
            title="New Pane"
            disabled={viewer}
          >
            <Icon icon={Layout2ColumnIcon} size="lg" />
          </button>
          <div className='w-0.5 mx-2 h-5 bg-border'></div>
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

        {/* Split Down button group */}
        <div className="items-center flex px-2 py-0.5  rounded-md ring ring-border ">
          <button
            onClick={(e) => {
              e.stopPropagation()
              if (viewer) return
              handleSplitDown(paneRegistry.defaultPaneId)
            }}
            title="Split Down"
            disabled={viewer}
          >
            <Icon icon={Layout2RowIcon} size="lg" />
          </button>
          <div className='w-0.5 mx-2 h-5 bg-border'></div>
          <DropdownMenu>
            <DropdownMenuTrigger onClick={(e) => e.stopPropagation()}>
              <Icon icon={ChevronDownIcon} size="xs" />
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

        {/* Close button */}
        <Button
          variant="ghost"
          size="icon-sm"
          className='mx-1'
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
