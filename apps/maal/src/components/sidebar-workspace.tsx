import { useState, useRef, useEffect } from 'react'
import { Reorder, useDragControls } from 'motion/react'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupAction,
} from "@/components/ui/sidebar"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible"
import { paneRegistry } from "@maal/pane"
import { useTilingStore } from "@/store/tiling-store"
import { cn } from '@/lib/utils'
import { ScrollFade } from "./scroll-fade"
import { ChevronRight, FolderOne, Plus } from '@mynaui/icons-react'
import { useWorkspacesTree, createWorkspace, updateWorkspace, deleteWorkspace, createPane, deletePane } from '@/lib/queries'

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
  tileIdx,
  paneIdx,
  paneUuid,
  paneKind,
  onClose,
}: {
  open: boolean
  x: number
  y: number
  wsIdx: number
  tileIdx?: number
  paneIdx?: number
  paneUuid?: string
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
  const isPaneContext = tileIdx != null && paneIdx != null && paneUuid != null && paneKind != null

  const run = (fn: () => void) => {
    fn()
    onClose()
  }

  const allPanes = paneRegistry.getAll()

  const newItems = allPanes.map(p => ({
    label: p.title,
    action: () => {
      const tileCount = ws.tiles.length
      createPane({
        workspace_uuid: ws.uuid,
        kind: p.kind,
        name: "",
        width: 0.5,
        height: 1,
        position: tileCount,
        tile_index: tileCount,
        pane_index: 0,
      }).then(created => {
        useTilingStore.getState().focusPaneByUuid(created.uuid)
      }).catch(() => { })
    },
  }))

  const splitDownItems = allPanes.map(p => ({
    label: p.title,
    action: () => {
      const tile = ws.tiles[tileIdx!]
      const paneCount = tile?.panes.length ?? 0
      createPane({
        workspace_uuid: ws.uuid,
        kind: p.kind,
        name: "",
        width: 1,
        height: 1,
        position: paneCount,
        tile_index: tileIdx!,
        pane_index: paneCount,
      }).then(created => {
        useTilingStore.getState().focusPaneByUuid(created.uuid)
      }).catch(() => { })
    },
  }))

  const paneDescriptor = paneRegistry.get(paneKind ?? '')
  const paneActions = isPaneContext && paneUuid && paneKind
    ? (paneDescriptor?.contextMenuActions?.(paneUuid) ?? [])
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
    'separator',
    {
      label: 'Close Workspace',
      shortcut: '\u2318W',
      danger: true,
      action: () => deleteWorkspace(ws.uuid).catch(() => { }),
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
        action: () => deletePane(paneUuid!).catch(() => { }),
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
  focusedPaneUuid,
  onRename,
  onCommitRename,
  onSetRenameValue,
  onSelectWorkspace,
  onFocusPane,
  onContextMenu,
}: {
  ws: { uuid: string; name: string; tiles: { uuid: string; panes: { uuid: string; kind: string; title: string; cwd: string | null }[] }[] }
  origIdx: number
  isFocused: boolean
  renaming: number | null
  renameValue: string
  inputRef: React.RefObject<HTMLInputElement | null>
  focusedPaneUuid: string | null
  onRename: (idx: number, name: string) => void
  onCommitRename: () => void
  onSetRenameValue: (v: string) => void
  onSelectWorkspace: (idx: number) => void
  onFocusPane: (wsIdx: number, tileIdx: number, paneIdx: number) => void
  onContextMenu: (e: React.MouseEvent, wsIdx: number, tileIdx?: number, paneIdx?: number, paneUuid?: string, paneKind?: string) => void
}) {
  const controls = useDragControls()

  return (
    <Reorder.Item
      value={ws.uuid}
      as="div"
      dragListener={false}
      dragControls={controls}
    >
      <Collapsible
        defaultOpen={isFocused}
        className="group/collapsible mb-4"
        onContextMenu={e => {
          e.preventDefault()
          e.stopPropagation()
          onContextMenu(e, origIdx)
        }}
      >
        <div
          className={cn(
            "flex w-full py-1 gap-2 items-center cursor-grab active:cursor-grabbing",
            "*:transform-none *:transition-none",
            isFocused && 'text-sidebar-accent-foreground'
          )}
          onPointerDown={(e) => controls.start(e)}
        >
          <CollapsibleTrigger onPointerDown={e => e.stopPropagation()}>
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
                  onPointerDown={e => e.stopPropagation()}
                  className="w-full bg-transparent outline-none"
                />
              ) : (
                ws.name
              )}
            </span>
          </div>
        </div>
        <CollapsibleContent>
          {ws.tiles.map((tile, ti) => (
            tile.panes.map((pane, pi) => (
              <div
                key={pane.uuid}
                onClick={() => onFocusPane(origIdx, ti, pi)}
                onContextMenu={e => {
                  e.preventDefault()
                  e.stopPropagation()
                  onContextMenu(e, origIdx, ti, pi, pane.uuid, pane.kind)
                }}
                className={cn(
                  'p-2.5 mx-1.5 border-l-[0.1px] border-muted-foreground/40 flex items-center gap-1 cursor-pointer',
                  focusedPaneUuid === pane.uuid ? 'text-foreground' : 'text-muted-foreground'
                )}
              >
                {(() => {
                  const Icon = paneRegistry.getIcon(pane.kind) ?? FolderOne
                  return <Icon className="size-4.5 mx-1" strokeWidth={2.5} />
                })()}
                <span>{!!pane.title ? pane.title : pane.cwd}</span>
              </div>
            ))
          ))}
        </CollapsibleContent>
      </Collapsible>
    </Reorder.Item>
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
  const { focusedWs, focusedPaneUuid, selectWorkspace, focusPane } = useTilingStore()

  const [renaming, setRenaming] = useState<number | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const [ctxMenu, setCtxMenu] = useState<{
    open: boolean; x: number; y: number; wsIdx: number
    tileIdx?: number; paneIdx?: number; paneUuid?: string; paneKind?: string
  }>({
    open: false, x: 0, y: 0, wsIdx: 0,
  })

  const [wsOrder, setWsOrder] = useState<string[]>([])

  useEffect(() => {
    if (workspaces.length > 0) {
      setWsOrder(prev => {
        const currentUuids = workspaces.map(ws => ws.uuid)
        if (prev.length === 0) return currentUuids
        const filtered = prev.filter(uuid => currentUuids.includes(uuid))
        const newOnes = currentUuids.filter(uuid => !filtered.includes(uuid))
        if (newOnes.length === 0 && filtered.length === currentUuids.length) return prev
        return [...filtered, ...newOnes]
      })
    }
  }, [workspaces])

  const orderedWorkspaces = wsOrder.length > 0
    ? wsOrder
      .map(uuid => workspaces.find(ws => ws.uuid === uuid))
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
      if (ws) updateWorkspace(ws.uuid, renameValue.trim()).catch(() => { })
    }
    setRenaming(null)
  }

  return (
    <>
      <SidebarGroup className={cn("min-h-0 overflow-hidden text-sm t-resize", className)} style={style}>
        <SidebarGroupLabel>WORKSPACES</SidebarGroupLabel>
        <SidebarGroupAction onClick={() => createWorkspace(`untitled ${workspaces.length + 1}`).catch(() => { })}>
          <Plus strokeWidth={2.5} /> <span className="sr-only">Add Workspace</span>
        </SidebarGroupAction>
        <ScrollFade>
          <Reorder.Group
            axis="y"
            values={wsOrder}
            onReorder={setWsOrder}
            as="div"
          >
            {orderedWorkspaces.map((ws) => {
              const origIdx = workspaces.findIndex(w => w.uuid === ws.uuid)
              return (
                <WorkspaceItem
                  key={ws.uuid}
                  ws={ws}
                  origIdx={origIdx}
                  isFocused={origIdx === focusedWs}
                  renaming={renaming}
                  renameValue={renameValue}
                  inputRef={inputRef}
                  focusedPaneUuid={focusedPaneUuid}
                  onRename={startRename}
                  onCommitRename={commitRename}
                  onSetRenameValue={setRenameValue}
                  onSelectWorkspace={selectWorkspace}
                  onFocusPane={focusPane}
                  onContextMenu={(e, wsIdx, tileIdx, paneIdx, paneUuid, paneKind) => {
                    setCtxMenu({
                      open: true, x: e.clientX, y: e.clientY, wsIdx,
                      tileIdx, paneIdx, paneUuid, paneKind,
                    })
                  }}
                />
              )
            })}
          </Reorder.Group>
        </ScrollFade>
      </SidebarGroup>
      <WorkspaceContextMenu
        open={ctxMenu.open}
        x={ctxMenu.x}
        y={ctxMenu.y}
        wsIdx={ctxMenu.wsIdx}
        tileIdx={ctxMenu.tileIdx}
        paneIdx={ctxMenu.paneIdx}
        paneUuid={ctxMenu.paneUuid}
        paneKind={ctxMenu.paneKind}
        onClose={() => setCtxMenu(prev => ({ ...prev, open: false }))}
      />
    </>
  )
}
