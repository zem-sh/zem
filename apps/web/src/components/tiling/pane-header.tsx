import { useLayoutStore, type Pane } from '@/store/layout-store'
import { deletePane, updatePane } from '@/lib/queries'
import { resolvePaneTitle } from '@/lib/pane-title'
import { AgentPaneIcon, getPaneAgent } from '@/components/agent-icon'
import { IconPicker } from '@/components/ui/icon-picker'
import { paneRegistry, useRegisteredPanes } from '@zem-sh/pane'
import { GripVertical, X, ChevronDown, Columns, Rows } from 'lucide-react'
import { Square } from '@mynaui/icons-react'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'

export function PaneHeader({
  pane,
  isFocused,
  onFocus,
  viewer = false,
  compact = false,
}: {
  pane: Pane
  isFocused: boolean
  onFocus: (paneId: number) => void
  viewer?: boolean
  /** Narrow-screen header: title and close only, tighter spacing. */
  compact?: boolean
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
        'flex justify-between bg-card rounded-sm items-center gap-1 shrink-0 select-none',
        compact ? 'mx-1 mt-1 h-9' : 'mx-2 mt-2 h-8',
        isFocused ? 'text-foreground' : 'text-muted-foreground',
      )}
      onClick={() => { if (!viewer) onFocus(pane.id) }}
    >
      <div className='flex min-w-0 flex-1 items-center gap-2'>
        {/* Drag handle */}
        {!compact && (
          <Button
            variant="ghost"
            size="icon-xs"
            data-drag-handle
            className="cursor-grab"
            disabled={viewer}
          >
            <GripVertical className="size-3" />
          </Button>
        )}

        {/* Icon */}
        <IconPicker
          value={pane.icon ?? null}
          onSelect={(iconValue) => {
            if (viewer) return
            updatePane(pane.id, { icon: iconValue ?? undefined }).catch(() => {})
          }}
        >
          <div className='size-4 shrink-0 hover:bg-secondary rounded cursor-pointer'>
            <AgentPaneIcon icon={pane.icon} agent={getPaneAgent(pane.extra)} fallback={Square} className='size-4' />
          </div>
        </IconPicker>

        {/* Title */}
        <span className="text-xs truncate flex-1 min-w-0">{title}</span>
      </div>
      <div className='flex shrink-0 items-center gap-2'>
        {!compact && (
          <>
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
            <Columns className="size-4" />
          </button>
          <div className='w-0.5 mx-2 h-5 bg-border'></div>
          <DropdownMenu>
            <DropdownMenuTrigger onClick={(e) => e.stopPropagation()}>
              <ChevronDown className="size-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={2} className="w-64">
              {allPanes.map(p => (
                <DropdownMenuItem
                  key={p.id}
                  className="py-2"
                  onClick={(e) => {
                    e.stopPropagation()
                    if (viewer) return
                    handleNewPane(p.id)
                  }}
                >
                  <p.icon className="size-3.5 shrink-0 self-start mt-0.5" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{p.title}</span>
                    {p.description && (
                      <span className="truncate text-xs text-muted-foreground">{p.description}</span>
                    )}
                  </span>
                </DropdownMenuItem>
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
            <Rows className='size-4' />
          </button>
          <div className='w-0.5 mx-2 h-5 bg-border'></div>
          <DropdownMenu>
            <DropdownMenuTrigger onClick={(e) => e.stopPropagation()}>
              <ChevronDown className="size-2.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={2} className="w-64">
              {allPanes.map(p => (
                <DropdownMenuItem
                  key={p.id}
                  className="py-2"
                  onClick={(e) => {
                    e.stopPropagation()
                    if (viewer) return
                    handleSplitDown(p.id)
                  }}
                >
                  <p.icon className="size-3.5 shrink-0 self-start mt-0.5" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{p.title}</span>
                    {p.description && (
                      <span className="truncate text-xs text-muted-foreground">{p.description}</span>
                    )}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
          </>
        )}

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
          <X className="size-4" />
        </Button>
      </div>
    </div>
  )
}
