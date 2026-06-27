import { useState, useEffect } from 'react'
import { useSensor, useSensors, PointerSensor } from '@dnd-kit/core'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupAction,
} from "@/components/ui/sidebar"
import { Accordion } from "./accordion"
import { motion } from "motion/react"
import { paneRegistry } from "@maal/pane"
import { useTilingStore } from "@/store/tiling-store"
import type { TreeWorkspace } from "@/lib/queries"
import { cn } from '@/lib/utils'
import { ScrollFade } from "./scroll-fade"
import { FolderOne, Plus, Dots, X, FolderOneSolid } from '@mynaui/icons-react'
import { useWorkspacesTree, createWorkspace, deleteWorkspace, createPane, deletePane } from '@/lib/queries'
import { WorkspaceSettingsDialog } from '@/components/workspace-settings-dialog'
import { Sortable, SortableContent, SortableItem } from './ui/sortable'
import { Menu, Submenu } from '@tauri-apps/api/menu'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { LogicalPosition } from '@tauri-apps/api/dpi'

async function showWorkspaceContextMenu(
  e: React.MouseEvent,
  wsIdx: number,
  tabId: number,
  columnId?: string,
  rowIdx?: number,
  paneId?: number,
  paneKind?: string,
) {
  e.preventDefault()
  e.stopPropagation()

  const s = useTilingStore.getState()
  const ws = s.workspaces[wsIdx]
  if (!ws) return

  const isPaneContext = columnId != null && rowIdx != null && paneId != null && paneKind != null
  const allPanes = paneRegistry.getAll()

  const newPaneSubmenu = await Submenu.new({
    text: 'New Pane',
    items: allPanes.map(p => ({
      text: p.title,
      action: () => {
        const activeTab = ws.tabs.find(t => t.id === tabId) ?? ws.tabs[0]
        const tileCount = activeTab?.columns.length ?? 0
        createPane({
          tab_id: tabId,
          kind: p.kind,
          name: "",
          width: 0.5,
          height: 1,
          position: tileCount,
          column_idx: tileCount,
          row_idx: 0,
        }).then(created => {
          useTilingStore.getState().focusNewPane(ws.id, String(tileCount), 0, created.id)
        }).catch(() => { })
      },
    })),
  })

  const splitDownSubmenu = await Submenu.new({
    text: 'Split Down',
    items: allPanes.map(p => ({
      text: p.title,
      action: () => {
        const activeTab = ws.tabs.find(t => t.id === tabId) ?? ws.tabs[0]
        const paneCount = activeTab ? activeTab.panes.filter(pn => pn.columnId === columnId).length : 0
        createPane({
          tab_id: tabId,
          kind: p.kind,
          name: "",
          width: 1,
          height: 1,
          position: paneCount,
          column_idx: rowIdx!,
          row_idx: paneCount,
        }).then(created => {
          useTilingStore.getState().focusNewPane(ws.id, columnId!, paneCount, created.id)
        }).catch(() => { })
      },
    })),
  })

  const paneDescriptor = paneRegistry.get(paneKind ?? '')
  const paneActions = isPaneContext && paneId != null && paneKind
    ? (paneDescriptor?.contextMenuActions?.(paneId) ?? [])
    : []

  const wsItems: ({ type: 'item'; text: string; action?: () => void } | { type: 'separator' })[] = [
    { type: 'item', text: 'New Workspace', action: () => createWorkspace(`untitled ${s.workspaces.length + 1}`).catch(() => { }) },
    { type: 'separator' },
    {
      type: 'item', text: 'Rename', action: () => {
        const event = new CustomEvent('workspace:start-rename', { detail: { wsIdx } })
        window.dispatchEvent(event)
      }
    },
    { type: 'item', text: 'Focus', action: () => s.selectWorkspace(wsIdx) },
    {
      type: 'item', text: 'Settings', action: () => {
        const ws = s.workspaces[wsIdx]
        if (ws) {
          const event = new CustomEvent('workspace:open-settings', { detail: { wsId: ws.id, wsName: ws.name } })
          window.dispatchEvent(event)
        }
      }
    },
    { type: 'separator' },
    { type: 'item', text: 'Close Workspace', action: () => deleteWorkspace(ws.id).catch(() => { }) },
  ]

  const paneItems: ({ type: 'item'; text: string; action?: () => void; submenu?: Submenu } | { type: 'separator' })[] = isPaneContext
    ? [
      ...(paneActions.length > 0
        ? [
          ...paneActions.map(a => ({
            type: 'item' as const,
            text: a.label,
            action: a.action,
          })),
          { type: 'separator' as const },
        ]
        : []),
      { type: 'item', text: 'New Pane', submenu: newPaneSubmenu },
      { type: 'item', text: 'Split Down', submenu: splitDownSubmenu },
      { type: 'item', text: 'Close Pane', action: () => deletePane(paneId!).catch(() => { }) },
    ]
    : []

  const items = isPaneContext
    ? [...wsItems, { type: 'separator' }, ...paneItems]
    : wsItems

  const menuItems = items.map(item => {
    if (item.type === 'separator') {
      return { item: 'Separator' as const }
    }
    if (item.submenu) {
      return item.submenu
    }
    return {
      text: item.text,
      action: item.action,
    }
  })

  const menu = await Menu.new({ items: menuItems })
  const appWindow = getCurrentWindow()
  await menu.popup(new LogicalPosition(e.clientX, e.clientY), appWindow)
}

function WorkspaceItem({
  ws,
  origIdx,
  isFocused,
  focusedPaneId,
  onSelectWorkspace,
  onFocusPane,
  onContextMenu,
  onOpenSettings,
}: {
  ws: TreeWorkspace
  origIdx: number
  isFocused: boolean
  focusedPaneId: number | null
  onSelectWorkspace: (i: number) => void
  onFocusPane: (paneId: number) => void
  onContextMenu: (
    e: React.MouseEvent,
    wsIdx: number,
    columnId?: string,
    rowIdx?: number,
    paneId?: number,
    paneKind?: string,
  ) => void
  onOpenSettings: (wsId: number, wsName: string) => void
}) {
  const [collapseOpen, setCollapseOpen] = useState(isFocused)
  const [hoveredPaneId, setHoveredPaneId] = useState<number | null>(null)
  return (
    <SortableItem value={ws.id} asHandle className="data-dragging:z-50 data-dragging:opacity-100">
      <div
        className={cn(
          "relative group/workspace space-y-4",
          "*:transform-none *:transition-none",
          isFocused && 'text-sidebar-accent-foreground'
        )}
        onContextMenu={e => {
          e.preventDefault()
          e.stopPropagation()
          onContextMenu(e, origIdx)
        }}
      >
        <Accordion
          title={
            <div className='relative flex px-4 items-center text-foreground gap-2 min-w-0'>
              <span
                className='text-muted-foreground'
                onClick={(e) => {
                  e.stopPropagation()
                  setCollapseOpen(!collapseOpen)
                }}
              >
                {collapseOpen ?
                  <FolderOne className="size-5 stroke-3" /> :
                  <FolderOneSolid className="size-5 stroke-3" />
                }
              </span>
              <span
                className="truncate min-w-0 flex-1 cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation()
                  onSelectWorkspace(origIdx)
                }}
              >{ws.name}</span>
            </div>
          }
          open={collapseOpen}
          onOpenChange={setCollapseOpen}
        >
          {(() => {
            const focusedTab = ws.tabs.find(t => t.id === ws.focusedTabId) ?? ws.tabs[0]
            if (!focusedTab) return null
            return (
              <div
                className="relative flex flex-col mt-1"
                onMouseLeave={() => setHoveredPaneId(null)}
              >
                {focusedTab.tiles.length < 1 && <div className='text-center text-muted-foreground p-2'> no panes</div>}
                {focusedTab.tiles.flatMap((tile) =>
                  tile.panes.map((pane) => (
                    <div
                      key={pane.id}
                      onClick={() => onFocusPane(pane.id)}
                      onMouseEnter={() => setHoveredPaneId(pane.id)}
                      onContextMenu={e => {
                        e.preventDefault()
                        e.stopPropagation()
                        onContextMenu(e, origIdx, tile.id, 0, pane.id, pane.kind)
                      }}
                      className={cn(
                        'group/pane relative z-10 p-2 my-1 mx-2 flex rounded-lg items-center justify-between gap-2 cursor-pointer',
                        focusedPaneId === pane.id ? 'text-foreground bg-secondary/30' : 'text-muted-foreground'
                      )}
                    >
                      {hoveredPaneId === pane.id && (
                        <motion.div
                          layoutId="pane-indicator"
                          className="absolute inset-0 rounded-lg bg-secondary/15"
                          transition={{ type: "spring", stiffness: 500, damping: 35 }}
                        />
                      )}
                      <div className='relative z-10 flex gap-1'>
                        {(() => {
                          const Icon = paneRegistry.getIcon(pane.kind) ?? FolderOne
                          return <div className='size-4.5'>
                            <Icon className="size-full stroke-2" />
                          </div>
                        })()}
                        <span>{!!pane.title ? pane.title : pane.cwd ? pane.cwd : pane.kind}</span>
                      </div>
                      <span className={cn(
                        'relative z-10 text-xs group-hover/pane:opacity-0',
                        focusedPaneId === pane.id ? 'text-muted-foreground' : 'text-muted-foreground/20'
                      )}>2h ago</span>
                      <button
                        onClick={e => {
                          e.stopPropagation()
                          onOpenSettings(ws.id, ws.name)
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 scale-95 group-hover/pane:opacity-100 group-hover/pane:scale-100 group-hover/pane:animate-in group-hover/pane:fade-in group-hover/pane:zoom-in-95 p-0.5 rounded hover:text-foreground text-muted-foreground transition-none"
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )
          })()}
        </Accordion>
        <button
          onClick={e => {
            e.stopPropagation()
            onOpenSettings(ws.id, ws.name)
          }}
          className="absolute right-0 top-0.5 opacity-0 scale-95 group-hover/workspace:opacity-100 group-hover/workspace:scale-100 group-hover/workspace:animate-in group-hover/workspace:fade-in group-hover/workspace:zoom-in-95 p-1 rounded hover:text-foreground text-muted-foreground transition-none z-20"
        >
          <Dots className="size-9" />
        </button>
      </div>
    </SortableItem>
  )
}

export function SidebarWorkspace({
  className,
  style,
}: {
  className?: string
  style?: React.CSSProperties
}) {
  const { tree: workspaces } = useWorkspacesTree()
  const { focusedWs, focusedPaneId, selectWorkspace, focusPaneById, workspaces: tilingWorkspaces } = useTilingStore()

  const [wsOrder, setWsOrder] = useState<number[]>([])

  const [settingsDialog, setSettingsDialog] = useState<{
    open: boolean
    wsId: number
    wsName: string
  }>({ open: false, wsId: 0, wsName: '' })

  useEffect(() => {
    if (workspaces.length > 0) {
      setWsOrder(prev => {
        const currentIds = workspaces.map(ws => ws.id)
        if (prev.length === 0) return currentIds
        const filtered = prev.filter(id => currentIds.includes(id))
        const newOnes = currentIds.filter(id => !filtered.includes(id))
        if (newOnes.length === 0 && filtered.length === currentIds.length) return prev
        return [...filtered, ...newOnes]
      })
    }
  }, [workspaces])

  const orderedWorkspaces = wsOrder.length > 0
    ? wsOrder
      .map(id => workspaces.find(ws => ws.id === id))
      .filter(Boolean) as typeof workspaces
    : workspaces


  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail?.wsId != null) {
        setSettingsDialog({ open: true, wsId: detail.wsId, wsName: detail.wsName })
      }
    }
    window.addEventListener('workspace:open-settings', handler)
    return () => window.removeEventListener('workspace:open-settings', handler)
  }, [])

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    })
  )

  return (
    <>
      <SidebarGroup className={cn("min-h-0 overflow-hidden text-sm t-resize", className)} style={style}>
        <SidebarGroupLabel>WORKSPACES</SidebarGroupLabel>
        <SidebarGroupAction onClick={() => createWorkspace(`untitled ${workspaces.length + 1}`).catch(() => { })}>
          <Plus strokeWidth={2.5} /> <span className="sr-only">Add Workspace</span>
        </SidebarGroupAction>
        <ScrollFade>
          <Sortable
            value={wsOrder}
            orientation="vertical"
            sensors={sensors}
            onValueChange={setWsOrder}
          >
            <SortableContent>
              {orderedWorkspaces.map((ws) => {
                const origIdx = workspaces.findIndex(w => w.id === ws.id)
                const tilingWs = tilingWorkspaces.find(tw => tw.id === ws.id)
                const focusedTabId = tilingWs?.focusedTabId ?? ws.focusedTabId
                return (
                  <WorkspaceItem
                    key={ws.id}
                    ws={{ ...ws, focusedTabId }}
                    origIdx={origIdx}
                    isFocused={origIdx === focusedWs}
                    focusedPaneId={focusedPaneId}
                    onSelectWorkspace={selectWorkspace}
                    onFocusPane={(paneId) => focusPaneById(paneId)}
                    onContextMenu={(e, wsIdx, columnId, rowIdx, paneId, paneKind) => {
                      const tabId = (() => {
                        const ws = workspaces[wsIdx]
                        if (!ws) return 0
                        const tilingWs = tilingWorkspaces.find(tw => tw.id === ws.id)
                        return tilingWs?.focusedTabId ?? ws.focusedTabId
                      })()
                      showWorkspaceContextMenu(e, wsIdx, tabId, columnId, rowIdx, paneId, paneKind)
                    }}
                    onOpenSettings={(wsId, wsName) => {
                      setSettingsDialog({ open: true, wsId, wsName })
                    }}
                  />
                )
              })}
            </SortableContent>
          </Sortable>
        </ScrollFade>
      </SidebarGroup>
      <WorkspaceSettingsDialog
        open={settingsDialog.open}
        onOpenChange={open => setSettingsDialog(prev => ({ ...prev, open }))}
        workspaceId={settingsDialog.wsId}
        workspaceName={settingsDialog.wsName}
      />
    </>
  )
}
