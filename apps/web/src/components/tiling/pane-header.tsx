import { useLayoutStore, type Pane, getActiveColumns } from '@/store/layout-store'
import { createPane, deletePane, updatePane } from '@/lib/queries'
import { resolvePaneTitle } from '@/lib/pane-title'
import { AgentPaneIcon, getPaneAgent } from '@/components/agent-icon'
import { IconPicker } from '@/components/ui/icon-picker'
import { paneRegistry } from '../pane-views'
import { GripVertical, X, ChevronDown, Columns, Rows } from 'lucide-react'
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
}: {
  pane: Pane
  isFocused: boolean
  onFocus: (paneId: number) => void
  viewer?: boolean
}) {
  // The displayed name comes fully resolved from the server (resolved_name);
  // the pane kind is the only fallback.
  const title = resolvePaneTitle(pane)
  const allPanes = paneRegistry.getAll()

  const handleNewPane = (kind: string) => {
    if (viewer) return
    const s = useLayoutStore.getState()
    const project = s.projects[s.focusedWs]
    if (!project) return
    const tab = project.tabs.find(t => t.id === project.focusedTabId) ?? project.tabs[0]
    if (!tab) return
    const columns = getActiveColumns(project)
    const newWidth = columns.length > 0 ? 1 / (columns.length + 1) : 0.5
    createPane({
      tab_id: tab.id,
      kind,
      name: '',
      width: newWidth,
      height: 1,
      position: columns.length,
      column_idx: columns.length,
      row_idx: 0,
    }).then(created => {
      useLayoutStore.getState().focusNewPane(project.id, Math.random().toString(36).slice(2, 10), 0, created.id)
    }).catch(() => { })
  }

  const handleSplitDown = (kind: string) => {
    if (viewer) return
    const s = useLayoutStore.getState()
    const project = s.projects[s.focusedWs]
    if (!project) return
    const tab = project.tabs.find(t => t.id === project.focusedTabId) ?? project.tabs[0]
    if (!tab) return
    const colId = pane.columnId
    const colPanes = tab.panes.filter(p => p.columnId === colId)
    const totalPanesInColumn = colPanes.length
    const colIdx = tab.columns.findIndex(c => c.id === colId)
    const col = tab.columns[colIdx]
    createPane({
      tab_id: tab.id,
      kind,
      name: '',
      width: col?.width ?? 1,
      height: 1,
      position: totalPanesInColumn,
      column_idx: colIdx,
      row_idx: totalPanesInColumn,
    }).then(created => {
      useLayoutStore.getState().focusNewPane(project.id, colId, totalPanesInColumn, created.id)
    }).catch(() => { })
  }

  return (
    <div
      className={cn(
        'flex justify-between bg-card mx-2 mt-2 rounded-sm items-center gap-1 h-8 shrink-0 select-none',
        isFocused ? 'text-foreground' : 'text-muted-foreground',
      )}
      onClick={() => { if (!viewer) onFocus(pane.id) }}
    >
      <div className='flex items-center gap-2'>
        {/* Drag handle */}
        <Button
          variant="ghost"
          size="icon-xs"
          data-drag-handle
          className="cursor-grab"
          disabled={viewer}
        >
          <GripVertical className="size-3" />
        </Button>

        {/* Icon */}
        <IconPicker
          value={pane.icon ?? null}
          onSelect={(iconValue) => {
            if (viewer) return
            updatePane(pane.id, { icon: iconValue ?? undefined }).catch(() => {})
          }}
        >
          <div className="size-5 flex items-center justify-center hover:bg-secondary rounded cursor-pointer">
            <AgentPaneIcon icon={pane.icon} agent={getPaneAgent(pane.extra)} className='size-3.5' />
          </div>
        </IconPicker>

        {/* Title */}
        <span className="text-xs truncate flex-1 min-w-0">{title}</span>
      </div>
      <div className='flex items-center gap-2'>
        {/* New Pane button group */}
        <div className="items-center flex px-2 py-0.5  rounded-md ring ring-border ">
          <button
            onClick={(e) => {
              e.stopPropagation()
              if (viewer) return
              handleNewPane('terminal')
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
            <DropdownMenuContent align="start" sideOffset={2}>
              {allPanes.map(p => (
                <DropdownMenuItem
                  key={p.kind}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (viewer) return
                    handleNewPane(p.kind)
                  }}
                >
                  <p.icon className="size-3.5" />
                  <span>{p.title}</span>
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
              handleSplitDown('terminal')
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
            <DropdownMenuContent align="start" sideOffset={2}>
              {allPanes.map(p => (
                <DropdownMenuItem
                  key={p.kind}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (viewer) return
                    handleSplitDown(p.kind)
                  }}
                >
                  <p.icon className="size-3.5" />
                  <span>{p.title}</span>
                </DropdownMenuItem>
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
