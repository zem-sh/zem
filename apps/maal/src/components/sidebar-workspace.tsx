import { useState, useRef, useEffect } from 'react'
import { useSensor, useSensors, PointerSensor } from '@dnd-kit/core'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupAction,
} from "@/components/ui/sidebar"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible"
import { paneRegistry } from "@maal/pane"
import { useTilingStore } from "@/store/tiling-store"
import type { TreeWorkspace } from "@/lib/queries"
import { cn } from '@/lib/utils'
import { ScrollFade } from "./scroll-fade"
import { ChevronRight, FolderOne, Plus, Dots } from '@mynaui/icons-react'
import { useWorkspacesTree, createWorkspace, updateWorkspace, deleteWorkspace, createPane, deletePane } from '@/lib/queries'
import { WorkspaceSettingsDialog } from '@/components/workspace-settings-dialog'
import { Sortable, SortableContent, SortableItem } from './ui/sortable'

type WsMenuItem = {
  label: string
  shortcut?: string
  disabled?: boolean
  danger?: boolean
  action?: () => void
  submenu?: { label: string; action: () => void }[]
}

function WorkspaceContextMenu({
  open,
  x,
  y,
  wsIdx,
  tabId,
  columnId,
  rowIdx,
  paneId,
  paneKind,
  onClose,
}: {
  open: boolean
  x: number
  y: number
  wsIdx: number
  tabId: number
  columnId?: string
  rowIdx?: number
  paneId?: number
  paneKind?: string
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const el = ref.current
    if (!el) return

    const onPointerDown = (e: PointerEvent) => {
      if (!el.contains(e.target as Node)) onClose()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }

    const id = setTimeout(() => {
      window.addEventListener('pointerdown', onPointerDown)
      window.addEventListener('keydown', onKeyDown)
    }, 0)

    return () => {
      clearTimeout(id)
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose])

  useEffect(() => {
    if (!open) return
    ref.current?.focus()
  }, [open])

  if (!open) return null

  const s = useTilingStore.getState()
  const ws = s.workspaces[wsIdx]
  if (!ws) return null

  const totalWs = s.workspaces.length
  const isPaneContext = columnId != null && rowIdx != null && paneId != null && paneKind != null

  const run = (fn: () => void) => {
    fn()
    onClose()
  }

  const allPanes = paneRegistry.getAll()

  const newItems = allPanes.map(p => ({
    label: p.title,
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
  }))

  const splitDownItems = allPanes.map(p => ({
    label: p.title,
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
  }))

  const paneDescriptor = paneRegistry.get(paneKind ?? '')
  const paneActions = isPaneContext && paneId != null && paneKind
    ? (paneDescriptor?.contextMenuActions?.(String(paneId)) ?? [])
    : []

  const wsItems: (WsMenuItem | 'separator')[] = [
    {
      label: 'New Workspace',
      shortcut: '\u2318N',
      action: () => createWorkspace(`untitled ${s.workspaces.length + 1}`).catch(() => { }),
    },
    'separator',
    {
      label: 'Rename',
      shortcut: '\u2318R',
      action: () => {
        onClose()
        const event = new CustomEvent('workspace:start-rename', { detail: { wsIdx } })
        window.dispatchEvent(event)
      },
    },
    { label: 'Focus', action: () => s.selectWorkspace(wsIdx) },
    {
      label: 'Settings',
      action: () => {
        onClose()
        const ws = s.workspaces[wsIdx]
        if (ws) {
          const event = new CustomEvent('workspace:open-settings', { detail: { wsId: ws.id, wsName: ws.name } })
          window.dispatchEvent(event)
        }
      },
    },
    'separator',
    {
      label: 'Close Workspace',
      shortcut: '\u2318W',
      danger: true,
      action: () => deleteWorkspace(ws.id).catch(() => { }),
    },
  ]

  const paneItems: (WsMenuItem | 'separator')[] = isPaneContext
    ? [
      ...(paneActions.length > 0
        ? [
          ...paneActions.map(a => ({
            label: a.label,
            shortcut: a.shortcut,
            action: a.action,
          })),
          'separator' as const,
        ]
        : []),
      { label: 'New Pane', submenu: newItems },
      { label: 'Split Down', submenu: splitDownItems },
      {
        label: 'Close Pane',
        shortcut: '\u2318W',
        danger: true,
        action: () => deletePane(paneId!).catch(() => { }),
      },
    ]
    : []

  const items: (WsMenuItem | 'separator')[] = isPaneContext
    ? [...wsItems, 'separator', ...paneItems]
    : wsItems

  return (
    <div
      ref={ref}
      tabIndex={-1}
      className="fixed z-50 min-w-44 py-1 rounded-lg bg-popover text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none"
      style={{ left: x, top: y }}
    >
      {items.map((item, i) =>
        item === 'separator' ? (
          <div key={`sep-${i}`} className="my-1 mx-1 h-px bg-border" />
        ) : (
          <div key={item.label} className="relative">
            <button
              className={cn(
                'flex w-full items-center gap-2 px-2 py-1 text-sm text-left outline-none',
                'hover:bg-accent hover:text-accent-foreground',
                item.danger && 'text-destructive hover:bg-destructive/10 hover:text-destructive',
                item.disabled && 'pointer-events-none opacity-50',
              )}
              disabled={item.disabled}
              onClick={() => item.action && run(item.action)}
            >
              <span className="flex-1">{item.label}</span>
              {item.shortcut && (
                <span className="text-xs text-muted-foreground">{item.shortcut}</span>
              )}
              {item.submenu && (
                <svg className="size-3.5 ml-1 text-muted-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              )}
            </button>
          </div>
        ),
      )}
    </div>
  )
}

function WorkspaceItem({
  ws,
  origIdx,
  isFocused,
  renaming,
  renameValue,
  inputRef,
  focusedPaneId,
  onRename,
  onCommitRename,
  onSetRenameValue,
  onSelectWorkspace,
  onFocusPane,
  onContextMenu,
  onOpenSettings,
}: {
  ws: TreeWorkspace
  origIdx: number
  isFocused: boolean
  renaming: number | null
  renameValue: string
  inputRef: React.RefObject<HTMLInputElement>
  focusedPaneId: number | null
  onRename: (i: number, current: string) => void
  onCommitRename: () => void
  onSetRenameValue: (v: string) => void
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
  return (
    <SortableItem value={ws.id} asHandle className="mb-4 data-[dragging]:z-50 data-[dragging]:opacity-100">
      <Collapsible
        defaultOpen={isFocused}
        className="group/collapsible"
        onContextMenu={e => {
          e.preventDefault()
          e.stopPropagation()
          onContextMenu(e, origIdx)
        }}
      >
        <div
          className={cn(
            "flex w-full py-1 gap-2 items-center",
            "*:transform-none *:transition-none",
            isFocused && 'text-sidebar-accent-foreground'
          )}
        >
          <CollapsibleTrigger>
            <ChevronRight
              strokeWidth={2.5}
              className="size-3.5 shrink-0 text-muted-foreground group-data-[open]/collapsible:rotate-90"
            />

          </CollapsibleTrigger>

          <div className='flex items-center text-foreground gap-2 min-w-0' onClick={() => onSelectWorkspace(origIdx)}>
            <span>
              <FolderOne strokeWidth={2.5} className="shrink-0 text-muted-foreground transition-none transform-none size-4.5" />
            </span>
            <span
              className="truncate min-w-0"
              onDoubleClick={e => {
                e.stopPropagation()
                onRename(origIdx, ws.name)
              }}
            >
              {renaming === origIdx ? (
                <input
                  ref={inputRef}
                  value={renameValue}
                  onChange={e => onSetRenameValue(e.target.value)}
                  onBlur={onCommitRename}
                  onKeyDown={e => {
                    if (e.key === 'Enter') onCommitRename()
                    if (e.key === 'Escape') onSetRenameValue('')
                  }}
                  onClick={e => e.stopPropagation()}
                  className="w-full bg-transparent outline-none"
                />
              ) : (
                ws.name
              )}
            </span>
          </div>
          <button
            onClick={e => {
              e.stopPropagation()
              onOpenSettings(ws.id, ws.name)
            }}
            className="opacity-0 group-hover/collapsible:opacity-100 ml-auto shrink-0 p-0.5 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
          >
            <Dots strokeWidth={2.5} className="size-3.5" />
          </button>
        </div>
        <CollapsibleContent>
          {(() => {
            const focusedTab = ws.tabs.find(t => t.id === ws.focusedTabId) ?? ws.tabs[0]
            if (!focusedTab) return null
            return focusedTab.tiles.flatMap((tile) =>
              tile.panes.map((pane, pi) => (
                <div
                  key={pane.id}
                  onClick={() => onFocusPane(pane.id)}
                  onContextMenu={e => {
                    e.preventDefault()
                    e.stopPropagation()
                    onContextMenu(e, origIdx, tile.id, pi, pane.id, pane.kind)
                  }}
                  className={cn(
                    'p-2.5 mx-1.5 border-l-[0.1px] border-muted-foreground/40 flex items-center gap-1 cursor-pointer',
                    focusedPaneId === pane.id ? 'text-foreground' : 'text-muted-foreground'
                  )}
                >
                  {(() => {
                    const Icon = paneRegistry.getIcon(pane.kind) ?? FolderOne
                    return <Icon className="size-4.5 mx-1" strokeWidth={2.5} />
                  })()}
                  <span>{!!pane.title ? pane.title : pane.cwd ? pane.cwd : pane.kind}</span>
                </div>
              ))
            )
          })()}
        </CollapsibleContent>
      </Collapsible>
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

  const [renaming, setRenaming] = useState<number | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const [ctxMenu, setCtxMenu] = useState<{
    open: boolean; x: number; y: number; wsIdx: number
    columnId?: string; rowIdx?: number; paneId?: number; paneKind?: string
  }>({
    open: false, x: 0, y: 0, wsIdx: 0,
  })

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
      if (detail?.wsIdx != null) {
        startRename(detail.wsIdx, workspaces[detail.wsIdx]?.name ?? '')
      }
    }
    window.addEventListener('workspace:start-rename', handler)
    return () => window.removeEventListener('workspace:start-rename', handler)
  }, [workspaces])

  const startRename = (i: number, current: string) => {
    setRenaming(i)
    setRenameValue(current)
    setTimeout(() => inputRef.current?.select(), 0)
  }

  const commitRename = () => {
    if (renaming !== null && renameValue.trim()) {
      const ws = workspaces[renaming]
      if (ws) updateWorkspace(ws.id, renameValue.trim()).catch(() => { })
    }
    setRenaming(null)
  }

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
                    renaming={renaming}
                    renameValue={renameValue}
                    inputRef={inputRef}
                    focusedPaneId={focusedPaneId}
                    onRename={startRename}
                    onCommitRename={commitRename}
                    onSetRenameValue={setRenameValue}
                    onSelectWorkspace={selectWorkspace}
                    onFocusPane={(paneId) => focusPaneById(paneId)}
                    onContextMenu={(e, wsIdx, columnId, rowIdx, paneId, paneKind) => {
                      setCtxMenu({
                        open: true, x: e.clientX, y: e.clientY, wsIdx,
                        columnId, rowIdx, paneId, paneKind,
                      })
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
      <WorkspaceContextMenu
        open={ctxMenu.open}
        x={ctxMenu.x}
        y={ctxMenu.y}
        wsIdx={ctxMenu.wsIdx}
        tabId={(() => {
          const ws = workspaces[ctxMenu.wsIdx]
          if (!ws) return 0
          const tilingWs = tilingWorkspaces.find(tw => tw.id === ws.id)
          return tilingWs?.focusedTabId ?? ws.focusedTabId
        })()}
        columnId={ctxMenu.columnId}
        rowIdx={ctxMenu.rowIdx}
        paneId={ctxMenu.paneId}
        paneKind={ctxMenu.paneKind}
        onClose={() => setCtxMenu(prev => ({ ...prev, open: false }))}
      />
      <WorkspaceSettingsDialog
        open={settingsDialog.open}
        onOpenChange={open => setSettingsDialog(prev => ({ ...prev, open }))}
        workspaceId={settingsDialog.wsId}
        workspaceName={settingsDialog.wsName}
      />
    </>
  )
}
