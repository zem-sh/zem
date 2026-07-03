import { useTilingStore, type Pane, getActiveColumns } from '@/store/tiling-store'
import { createPane, deletePane } from '@/lib/queries'
import { resolvePaneIcon } from '@/lib/pane-icons'
import { paneRegistry } from '../pane-views'
import { GripVertical, X, ChevronDown, Plus } from 'lucide-react'
import { Columns, Rows, Square } from '@mynaui/icons-react'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'

export function PaneHeader({
  pane,
  isFocused,
  onFocus,
}: {
  pane: Pane
  isFocused: boolean
  onFocus: (paneId: number) => void
}) {
  const Icon = resolvePaneIcon(pane.icon ?? null, Square)
  const title = pane.title || pane.kind
  const allPanes = paneRegistry.getAll()

  const handleNewPane = (kind: string) => {
    const s = useTilingStore.getState()
    const ws = s.workspaces[s.focusedWs]
    if (!ws) return
    const tab = ws.tabs.find(t => t.id === ws.focusedTabId) ?? ws.tabs[0]
    if (!tab) return
    const newColId = Math.random().toString(36).slice(2, 10)
    createPane({
      tab_id: tab.id,
      kind,
      name: '',
      width: 0.5,
      height: 1,
      position: getActiveColumns(ws).length,
      column_idx: getActiveColumns(ws).length,
      row_idx: 0,
    }).then(created => {
      useTilingStore.getState().focusNewPane(ws.id, newColId, 0, created.id)
    }).catch(() => { })
  }

  const handleSplitDown = (kind: string) => {
    const s = useTilingStore.getState()
    const ws = s.workspaces[s.focusedWs]
    if (!ws) return
    const tab = ws.tabs.find(t => t.id === ws.focusedTabId) ?? ws.tabs[0]
    if (!tab) return
    const colId = pane.columnId
    const colPanes = tab.panes.filter(p => p.columnId === colId)
    const totalPanesInColumn = colPanes.length
    const colIdx = tab.columns.findIndex(c => c.id === colId)
    createPane({
      tab_id: tab.id,
      kind,
      name: '',
      width: 1,
      height: 1,
      position: totalPanesInColumn,
      column_idx: colIdx,
      row_idx: totalPanesInColumn,
    }).then(created => {
      useTilingStore.getState().focusNewPane(ws.id, colId, totalPanesInColumn, created.id)
    }).catch(() => { })
  }

  return (
    <div
      className={cn(
        'flex justify-between bg-card mx-2 mt-2 rounded-sm items-center gap-1 h-8 shrink-0 select-none',
        isFocused ? 'text-foreground' : 'text-muted-foreground',
      )}
      onClick={() => onFocus(pane.id)}
    >
      <div className='flex items-center gap-2'>
        {/* Drag handle */}
        <Button
          variant="ghost"
          size="icon-xs"
          data-drag-handle
          className="cursor-grab"
        >
          <GripVertical className="size-3" />
        </Button>

        {/* Icon */}
        {Icon && <Icon className="size-3.5 shrink-0" />}

        {/* Title */}
        <span className="text-xs truncate flex-1 min-w-0">{title}</span>
      </div>
      <div className='flex items-center gap-2'>
        {/* New Pane button group */}
        <div className="shrink-0  items-center gap-2 flex px-2  rounded-md  bg-secondary/40">
          <button
            onClick={(e) => {
              e.stopPropagation()
              handleNewPane('terminal')
            }}
            title="New Pane"
          >
            <Columns className="size-4" />
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger >
              <button
                onClick={(e) => e.stopPropagation()}
              >
                <ChevronDown className="size-3" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={2}>
              {allPanes.map(p => (
                <DropdownMenuItem
                  key={p.kind}
                  onClick={(e) => {
                    e.stopPropagation()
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
        <div className="shrink-0  items-center gap-2 flex px-2  rounded-md  bg-secondary">
          <button
            onClick={(e) => {
              e.stopPropagation()
              handleSplitDown('terminal')
            }}
            title="Split Down"
          >
            <Rows className='size-4' />
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger>
              <button
                onClick={(e) => e.stopPropagation()}
              >
                <ChevronDown className="size-2.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={2}>
              {allPanes.map(p => (
                <DropdownMenuItem
                  key={p.kind}
                  onClick={(e) => {
                    e.stopPropagation()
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
          onClick={(e) => {
            e.stopPropagation()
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
