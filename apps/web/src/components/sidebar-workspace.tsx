import { useState, useEffect } from 'react'
import { motion } from 'motion/react'
import { useSensor, useSensors, PointerSensor } from '@dnd-kit/core'
import {
  SidebarGroup,
  SidebarGroupLabel,
} from "@/components/ui/sidebar"
import { Accordion } from "./accordion"
import { paneRegistry } from "@zem/pane"
import { useLayoutStore } from "@/store/layout-store"
import type { TreeWorkspace } from "@/lib/queries"
import { cn } from '@/lib/utils'
import { ScrollFade } from "./scroll-fade"
import { FolderOne, X, FolderOneSolid, Square, DotsSolid } from '@mynaui/icons-react'
import { useWorkspacesTree, createWorkspace, deleteWorkspace, createPane, deletePane, updateWorkspace, updateTab, updatePane } from '@/lib/queries'
import { resolvePaneIcon } from '@/lib/pane-icons'
import { WorkspaceSettingsDialog } from '@/components/dialog'
import { useDialogStore } from '@/store/dialog-store'
import { useContextMenuStore, type ContextMenuEntry } from '@/store/context-menu-store'
import { Sortable, SortableContent, SortableItem } from './ui/sortable'

function paneStatusColor(status: string) {
  switch (status) {
    case 'running': return 'text-green-500'
    case 'success': return 'text-blue-500'
    case 'error': return 'text-red-500'
    default: return 'text-muted-foreground/40'
  }
}

function paneDotColor(status: string) {
  switch (status) {
    case 'running': return 'bg-green-500'
    case 'success': return 'bg-blue-500'
    case 'error': return 'bg-red-500'
    default: return 'bg-muted-foreground/40'
  }
}

export function PaneItem({
  pane,
  isFocused,
  isHovered,
  onHover,
  showWorkspaceName,
  workspaceName,
  onFocusPane,
  onContextMenu,
  onOpenSettings,
}: {
  pane: { id: number; title: string; kind: string; icon: string | null; cwd: string | null; status: string; collection: string | null }
  isFocused: boolean
  isHovered: boolean
  onHover: (hovered: boolean) => void
  showWorkspaceName?: boolean
  workspaceName?: string
  onFocusPane: () => void
  onContextMenu?: (e: React.MouseEvent) => void
  onOpenSettings?: () => void
}) {
  return (
    <div
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      className="relative"
    >
      {isHovered && (
        <motion.div
          layoutId="pane-hover-indicator"
          className="absolute inset-0 my-px rounded-lg bg-secondary/15"
          transition={{ type: "spring", stiffness: 500, damping: 35 }}
        />
      )}
      <div
        onClick={onFocusPane}
        onContextMenu={onContextMenu}
        className={cn(
          'group/pane relative z-10 py-2 pl-4 pr-2 flex rounded-lg items-center justify-between gap-2 cursor-pointer transition-all duration-200',
          isFocused ? 'text-foreground bg-secondary/30' : 'text-muted-foreground'
        )}
      >
        <div className='relative z-10 flex gap-2 items-center min-w-0 flex-1'>
          {(() => {
            const Icon = resolvePaneIcon(pane.icon, Square)
            return <div className='size-4.5 shrink-0'>
              <Icon className="size-full stroke-2" />
            </div>
          })()}
          <span className="truncate">{!!pane.title ? pane.title : pane.cwd ? pane.cwd : pane.kind}</span>
          {showWorkspaceName && workspaceName && (
            <span className='text-muted-foreground text-xs shrink-0'>({workspaceName})</span>
          )}
        </div>
        <div className='relative z-10 flex items-center gap-1.5 px-1 h-full shrink-0 group-hover/pane:opacity-0'>
          <span className={cn('size-1.5 rounded-full shrink-0 relative top-px', paneDotColor(pane.status))} />
          <span className={cn(
            'text-xs leading-none',
            isFocused ? paneStatusColor(pane.status) : 'text-muted-foreground/20'
          )}>{pane.status}</span>
        </div>
        {onOpenSettings && (
          <button
            onClick={e => {
              e.stopPropagation()
              onOpenSettings()
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 scale-95 group-hover/pane:opacity-100 group-hover/pane:scale-100 group-hover/pane:animate-in group-hover/pane:fade-in group-hover/pane:zoom-in-95 p-0.5 rounded hover:text-foreground text-muted-foreground transition-none"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
    </div>
  )
}

function showWorkspaceContextMenu(
  e: React.MouseEvent,
  wsIdx: number,
) {
  e.preventDefault()
  e.stopPropagation()

  const s = useLayoutStore.getState()
  const ws = s.workspaces[wsIdx]
  if (!ws) return

  const items = [
    { type: 'item' as const, label: 'New Workspace', onClick: () => createWorkspace(`untitled ${s.workspaces.length + 1}`).catch(() => { }) },
    { type: 'separator' as const },
    {
      type: 'item' as const, label: 'Rename Workspace', onClick: () => {
        const event = new CustomEvent('workspace:start-rename', { detail: { wsIdx, wsId: ws.id, wsName: ws.name } })
        window.dispatchEvent(event)
      }
    },
    { type: 'item' as const, label: 'Focus', onClick: () => s.selectWorkspace(wsIdx) },
    {
      type: 'item' as const, label: 'Settings', onClick: () => {
        const event = new CustomEvent('workspace:open-settings', { detail: { wsId: ws.id, wsName: ws.name } })
        window.dispatchEvent(event)
      }
    },
    { type: 'separator' as const },
    { type: 'item' as const, label: 'Close Workspace', danger: true, onClick: () => deleteWorkspace(ws.id).catch(() => { }) },
  ]

  useContextMenuStore.getState().show(e.clientX, e.clientY, items)
}

function showPaneContextMenu(
  e: React.MouseEvent,
  wsIdx: number,
  paneId: number,
  paneKind: string,
  treeWs: TreeWorkspace | undefined,
  tileId: string,
) {
  e.preventDefault()
  e.stopPropagation()

  const s = useLayoutStore.getState()
  const ws = s.workspaces[wsIdx]
  if (!ws) return

  const allPanes = paneRegistry.getAll()

  const newPaneChildren = allPanes.map(p => ({
    type: 'item' as const,
    label: p.title,
    onClick: () => {
      const activeTab = ws.tabs.find(t => t.id === (treeWs?.focusedTabId ?? ws.tabs[0]?.id)) ?? ws.tabs[0]
      const tileCount = activeTab?.columns.length ?? 0
      const tabId = treeWs?.focusedTabId ?? ws.tabs[0]?.id ?? 0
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
        useLayoutStore.getState().focusNewPane(ws.id, String(tileCount), 0, created.id)
      }).catch(() => { })
    },
  }))

  const splitDownChildren = allPanes.map(p => ({
    type: 'item' as const,
    label: p.title,
    onClick: () => {
      const activeTab = ws.tabs.find(t => t.id === (treeWs?.focusedTabId ?? ws.tabs[0]?.id)) ?? ws.tabs[0]
      const paneCount = activeTab ? activeTab.panes.filter(pn => pn.columnId === tileId).length : 0
      const tabId = treeWs?.focusedTabId ?? ws.tabs[0]?.id ?? 0
      createPane({
        tab_id: tabId,
        kind: p.kind,
        name: "",
        width: 1,
        height: 1,
        position: paneCount,
        column_idx: 0,
        row_idx: paneCount,
      }).then(created => {
        useLayoutStore.getState().focusNewPane(ws.id, tileId, paneCount, created.id)
      }).catch(() => { })
    },
  }))

  const paneDescriptor = paneRegistry.get(paneKind)
  const paneActions = paneDescriptor?.contextMenuActions?.(paneId) ?? []

  const items: ContextMenuEntry[] = [
    ...(paneActions.length > 0
      ? [
        ...paneActions.map(a => ({
          type: 'item' as const,
          label: a.label,
          onClick: a.action,
        })),
        { type: 'separator' as const },
      ]
      : []),
    {
      type: 'item' as const, label: 'Rename', onClick: () => {
        const focusedTab = treeWs?.tabs.find(t => t.id === treeWs.focusedTabId) ?? treeWs?.tabs[0]
        const pane = focusedTab?.tiles.flatMap(t => t.panes).find(p => p.id === paneId)
        if (pane) {
          const event = new CustomEvent('pane:start-rename', { detail: { paneId, paneTitle: pane.title || pane.kind } })
          window.dispatchEvent(event)
        }
      }
    },
    { type: 'item' as const, label: 'New Pane', children: newPaneChildren },
    { type: 'item' as const, label: 'Split Down', children: splitDownChildren },
    { type: 'separator' as const },
    { type: 'item' as const, label: 'Close Pane', danger: true, onClick: () => deletePane(paneId).catch(() => { }) },
  ]

  useContextMenuStore.getState().show(e.clientX, e.clientY, items)
}

function WorkspaceItem({
  ws,
  origIdx,
  isFocused,
  focusedPaneId,
  hoveredPaneId,
  onHoverPane,
  onSelectWorkspace,
  onFocusPane,
  onWorkspaceContextMenu,
  onPaneContextMenu,
  onOpenSettings,
}: {
  ws: TreeWorkspace
  origIdx: number
  isFocused: boolean
  focusedPaneId: number | null
  hoveredPaneId: number | null
  onHoverPane: (paneId: number | null) => void
  onSelectWorkspace: (i: number) => void
  onFocusPane: (paneId: number) => void
  onWorkspaceContextMenu: (e: React.MouseEvent, wsIdx: number) => void
  onPaneContextMenu: (e: React.MouseEvent, wsIdx: number, paneId: number, paneKind: string, tileId: string) => void
  onOpenSettings: (wsId: number, wsName: string) => void
}) {
  const [collapseOpen, setCollapseOpen] = useState(isFocused)
  return (
    <SortableItem value={ws.id} asHandle className="data-dragging:z-50 data-dragging:opacity-100">
      <div
        className={cn(
          "relative group/workspace",
          isFocused && 'text-sidebar-accent-foreground'
        )}
        onContextMenu={e => onWorkspaceContextMenu(e, origIdx)}
      >
        <Accordion
          title={
            <div className='relative   pl-1.5 justify-between w-full flex items-center text-foreground  min-w-0'>
              <div className='flex items-center gap-2 px-2'>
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
              <div>
                <button
                  onClick={e => {
                    e.stopPropagation()
                    onOpenSettings(ws.id, ws.name)
                  }}
                  className="opacity-0 mt-px scale-95 group-hover/workspace:opacity-100 group-hover/workspace:scale-100 group-hover/workspace:animate-in group-hover/workspace:fade-in group-hover/workspace:zoom-in-95 p-1 rounded hover:text-foreground text-muted-foreground"
                >
                  <DotsSolid className="size-7" />
                </button>
              </div>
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
                className="relative flex flex-col  px-2"
              >
                {focusedTab.tiles.length < 1 && <div className='text-center text-muted-foreground p-2'> no panes</div>}
                {focusedTab.tiles.flatMap((tile) =>
                  tile.panes.map((pane) => (
                    <PaneItem
                      key={pane.id}
                      pane={pane}
                      isFocused={focusedPaneId === pane.id}
                      isHovered={hoveredPaneId === pane.id}
                      onHover={(hovered) => onHoverPane(hovered ? pane.id : null)}
                      onFocusPane={() => onFocusPane(pane.id)}
                      onContextMenu={e => onPaneContextMenu(e, origIdx, pane.id, pane.kind, tile.id)}
                      onOpenSettings={() => onOpenSettings(ws.id, ws.name)}
                    />
                  ))
                )}
              </div>
            )
          })()}
        </Accordion>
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
  const { focusedWs, focusedPaneId, selectWorkspace, focusPaneById, workspaces: tilingWorkspaces } = useLayoutStore()

  const [wsOrder, setWsOrder] = useState<number[]>([])
  const [hoveredPaneId, setHoveredPaneId] = useState<number | null>(null)

  const [settingsDialog, setSettingsDialog] = useState<{
    open: boolean
    wsId: number
    wsName: string
  }>({ open: false, wsId: 0, wsName: '' })

  const showTextEdit = useDialogStore(s => s.showTextEdit)

  useEffect(() => {
    if (workspaces.length > 0) {
      setWsOrder(prev => {
        const currentIds = workspaces.map((ws: TreeWorkspace) => ws.id)
        if (prev.length === 0) return currentIds
        const filtered = prev.filter(id => currentIds.includes(id))
        const newOnes = currentIds.filter((id: number) => !filtered.includes(id))
        if (newOnes.length === 0 && filtered.length === currentIds.length) return prev
        return [...filtered, ...newOnes]
      })
    }
  }, [workspaces])

  const orderedWorkspaces = wsOrder.length > 0
    ? wsOrder
      .map((id: number) => workspaces.find((ws: TreeWorkspace) => ws.id === id))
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

  useEffect(() => {
    const handler = async (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail?.wsId != null && detail?.wsName != null) {
        const newName = await showTextEdit({ defaultValue: detail.wsName, confirmLabel: 'Rename' })
        if (newName && newName !== detail.wsName) {
          updateWorkspace(detail.wsId, newName).catch(() => { })
        }
      }
    }
    window.addEventListener('workspace:start-rename', handler)
    return () => window.removeEventListener('workspace:start-rename', handler)
  }, [showTextEdit])

  useEffect(() => {
    const handler = async (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail?.tabId != null && detail?.tabName != null) {
        const newName = await showTextEdit({ defaultValue: detail.tabName, confirmLabel: 'Rename' })
        if (newName && newName !== detail.tabName) {
          updateTab(detail.tabId, newName).catch(() => { })
        }
      }
    }
    window.addEventListener('tab:start-rename', handler)
    return () => window.removeEventListener('tab:start-rename', handler)
  }, [showTextEdit])

  useEffect(() => {
    const handler = async (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail?.paneId != null && detail?.paneTitle != null) {
        const newName = await showTextEdit({ defaultValue: detail.paneTitle, confirmLabel: 'Rename' })
        if (newName && newName !== detail.paneTitle) {
          updatePane(detail.paneId, { name: newName }).catch(() => { })
        }
      }
    }
    window.addEventListener('pane:start-rename', handler)
    return () => window.removeEventListener('pane:start-rename', handler)
  }, [showTextEdit])

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    })
  )

  return (
    <>
      <SidebarGroup className={cn("min-h-0 p-0 overflow-hidden text-sm t-resize", className)} style={style}>
        <SidebarGroupLabel items={3}>workspaces</SidebarGroupLabel>
        <ScrollFade>
          <Sortable
            value={wsOrder}
            orientation="vertical"
            sensors={sensors}
            onValueChange={setWsOrder}
          >
            <SortableContent>
              {orderedWorkspaces.map((ws: TreeWorkspace) => {
                const origIdx = workspaces.findIndex((w: TreeWorkspace) => w.id === ws.id)
                const tilingWs = tilingWorkspaces.find(tw => tw.id === ws.id)
                const focusedTabId = tilingWs?.focusedTabId ?? ws.focusedTabId
                return (
                  <WorkspaceItem
                    key={ws.id}
                    ws={{ ...ws, focusedTabId }}
                    origIdx={origIdx}
                    isFocused={origIdx === focusedWs}
                    focusedPaneId={focusedPaneId}
                    hoveredPaneId={hoveredPaneId}
                    onHoverPane={setHoveredPaneId}
                    onSelectWorkspace={selectWorkspace}
                    onFocusPane={(paneId) => focusPaneById(paneId)}
                    onWorkspaceContextMenu={(e, wsIdx) => {
                      showWorkspaceContextMenu(e, wsIdx)
                    }}
                    onPaneContextMenu={(e, wsIdx, paneId, paneKind, tileId) => {
                      const treeWs = workspaces[wsIdx]
                      showPaneContextMenu(e, wsIdx, paneId, paneKind, treeWs, tileId)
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
