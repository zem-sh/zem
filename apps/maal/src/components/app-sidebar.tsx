import { useState, useRef, useEffect } from 'react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenuButton,
  SidebarRail,
  SidebarTrigger,
  SidebarGroupAction,
  useSidebar,
} from "@/components/ui/sidebar"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible"
import { paneRegistry } from "@maal/pane"
import { Button } from "./ui/button"
import { useTilingStore } from "@/store/tiling-store"
import { useSettingsStore } from "@/store/settings-store"
import { cn } from '@/lib/utils'
import { ScrollFade } from "./scroll-fade"
import { TrafficLights } from "./traffic-lights"
import { Kbd } from './ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'
import { Bell, ChevronRight, CogFour, Database, FolderOne, Plus, Search, Terminal } from '@mynaui/icons-react'
import { BotIcon } from 'lucide-react'
import { useServers, useWorkspacesTree, createWorkspace, updateWorkspace, deleteWorkspace, createPane, deletePane } from '@/lib/queries'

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
      }).catch(() => {})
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
      }).catch(() => {})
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
      action: () => createWorkspace(`untitled ${s.workspaces.length + 1}`).catch(() => {}),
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
      action: () => deleteWorkspace(ws.uuid).catch(() => {}),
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
        action: () => deletePane(paneUuid!).catch(() => {}),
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

export function AppSidebar() {
  const { sidebarMode } = useSidebar()
  const setSettingsOpen = useSettingsStore(s => s.setOpen)
  const setSettingsTab = useSettingsStore(s => s.setTab)

  const { tree: workspaces } = useWorkspacesTree()
  const { focusedWs, focusedPaneUuid, selectWorkspace, focusPane } = useTilingStore()
  const { data: servers } = useServers()

  const [renaming, setRenaming] = useState<number | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const [ctxMenu, setCtxMenu] = useState<{
    open: boolean; x: number; y: number; wsIdx: number
    tileIdx?: number; paneIdx?: number; paneUuid?: string; paneKind?: string
  }>({
    open: false, x: 0, y: 0, wsIdx: 0,
  })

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

  const [ratios, setRatios] = useState([0.2, 0.2, 0.2, 0.2, 0.2])
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set([2, 3, 4]))
  const splitContainerRef = useRef<HTMLDivElement>(null)
  const isDragging = useRef<number | null>(null)

  const startRename = (i: number, current: string) => {
    setRenaming(i)
    setRenameValue(current)
    setTimeout(() => inputRef.current?.select(), 0)
  }

  const commitRename = () => {
    if (renaming !== null && renameValue.trim()) {
      const ws = workspaces[renaming]
      if (ws) updateWorkspace(ws.uuid, renameValue.trim()).catch(() => {})
    }
    setRenaming(null)
  }

  const toggleCollapse = (i: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      next.has(i) ? next.delete(i) : next.add(i)
      return next
    })

  const groupFlex = (i: number, base: number): string => {
    if (collapsed.has(i)) return "0 0 auto"
    const expanded = [0, 1, 2, 3, 4].filter(j => !collapsed.has(j))
    if (expanded.length <= 1) return "1"
    const sum = expanded.reduce((s, j) => s + ratios[j], 0)
    return String(base / sum)
  }

  const startSplitDrag = (index: number) => (e: React.MouseEvent) => {
    e.preventDefault()
    isDragging.current = index
    splitContainerRef.current?.querySelectorAll('[data-slot="sidebar-group"]').forEach(el => (el as HTMLElement).style.setProperty('transition', 'none'))
    const startY = e.clientY
    const startRatios = [...ratios]

    const onMouseMove = (e: MouseEvent) => {
      if (isDragging.current !== index || !splitContainerRef.current) return
      const rect = splitContainerRef.current.getBoundingClientRect()
      const d = (e.clientY - startY) / rect.height
      const pair = startRatios[index] + startRatios[index + 1]
      const r = Math.max(0.05, Math.min(0.95, startRatios[index] / pair + d))

      setRatios((prev) => {
        const next = [...prev]
        next[index] = r * pair
        next[index + 1] = (1 - r) * pair
        return next
      })
    }

    const onMouseUp = () => {
      isDragging.current = null
      splitContainerRef.current?.querySelectorAll('[data-slot="sidebar-group"]').forEach(el => (el as HTMLElement).style.removeProperty('transition'))
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }

    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
  }

  return (
    <Sidebar collapsible={sidebarMode === 'floating' ? 'floating' : 'none'}>
      <SidebarHeader>
        <div data-tauri-drag-region className='flex justify-between'>
          <div className='flex  items-center gap-2'>
            <TrafficLights />
            <SidebarTrigger />
          </div>
          <div>
            <Button className='-mr-2.5' size={"icon-lg"} variant={"ghost"}>
              <Bell strokeWidth={2.5} />
            </Button>
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <>
          <div className="bg-secondary/30 border border-border/30 shadow-lg justify-between flex rounded-lg items-center mb-2 text-sm px-1 py-2  text-muted-foreground">
            <div className='flex items-center gap-2'>
              <Search strokeWidth={2.5} className='size-5' />
              <span>Search</span>
            </div>
            <Kbd>⌘ P</Kbd>
          </div>
          <div ref={splitContainerRef} className="flex-1 flex flex-col min-h-0 gap-0">
            <SidebarGroup className="min-h-0 overflow-hidden text-sm t-resize" style={{ flex: groupFlex(0, ratios[0]) }}>
              <SidebarGroupLabel>WORKSPACES</SidebarGroupLabel>
              <SidebarGroupAction onClick={() => createWorkspace(`untitled ${workspaces.length + 1}`).catch(() => {})}>
                <Plus strokeWidth={2.5} /> <span className="sr-only">Add Workspace</span>
              </SidebarGroupAction>
              <ScrollFade>
                {workspaces.map((ws, i) => {
                  const isFocused = i === focusedWs
                  return (
                    <Collapsible
                      key={ws.uuid}
                      defaultOpen={isFocused}
                      className="group/collapsible mb-4"
                      onContextMenu={e => {
                        e.preventDefault()
                        e.stopPropagation()
                        setCtxMenu({ open: true, x: e.clientX, y: e.clientY, wsIdx: i })
                      }}
                    >
                      <CollapsibleTrigger
                        className={cn(
                          "flex w-full py-1 gap-2 items-center",
                          "*:transform-none *:transition-none",
                          isFocused && 'text-sidebar-accent-foreground'
                        )}
                      >

                        <ChevronRight
                          strokeWidth={2.5}
                          className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[open]/collapsible:rotate-90"
                        />

                        <div className='flex items-center text-foreground gap-2 min-w-0' onClick={() => selectWorkspace(i)}>
                          <span>
                            <FolderOne strokeWidth={2.5} className="shrink-0 text-muted-foreground transition-none transform-none size-4.5" />
                          </span>
                          <span
                            className="truncate min-w-0"
                            onDoubleClick={e => {
                              e.stopPropagation()
                              startRename(i, ws.name)
                            }}
                          >
                            {renaming === i ? (
                              <input
                                ref={inputRef}
                                value={renameValue}
                                onChange={e => setRenameValue(e.target.value)}
                                onBlur={commitRename}
                                onKeyDown={e => {
                                  if (e.key === 'Enter') commitRename()
                                  if (e.key === 'Escape') setRenaming(null)
                                }}
                                onClick={e => e.stopPropagation()}
                                className="w-full bg-transparent outline-none"
                              />
                            ) : (
                              ws.name
                            )}
                          </span>
                        </div>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        {ws.tiles.map((tile, ti) => (
                          tile.panes.map((pane, pi) => (
                            <div
                              key={pane.uuid}
                              onClick={() => focusPane(i, ti, pi)}
                              onContextMenu={e => {
                                e.preventDefault()
                                e.stopPropagation()
                                setCtxMenu({
                                  open: true, x: e.clientX, y: e.clientY,
                                  wsIdx: i, tileIdx: ti, paneIdx: pi,
                                  paneUuid: pane.uuid, paneKind: pane.kind,
                                })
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
                  )
                })}
              </ScrollFade>
            </SidebarGroup>

            <div
              className="h-1 mx-1 rounded-full cursor-row-resize hover:bg-sidebar-accent hover:opacity-80 transition-colors shrink-0"
              style={{ display: !collapsed.has(1) ? undefined : "none" }}
              onMouseDown={startSplitDrag(0)}
            />

            <SidebarGroup className="min-h-0 overflow-hidden t-resize" style={{ flex: groupFlex(1, ratios[1]) }}>
              <Collapsible open={!collapsed.has(1)} onOpenChange={() => toggleCollapse(1)} className="flex flex-col min-h-0 flex-1 group/collapsible">
                <CollapsibleTrigger>
                  <SidebarGroupLabel>AGENTS</SidebarGroupLabel>
                </CollapsibleTrigger>
                <SidebarGroupAction>
                  <Plus strokeWidth={2.5} />
                </SidebarGroupAction>
                <CollapsibleContent className="flex flex-col text-sm flex-1 min-h-0 overflow-hidden">
                  <ScrollFade>
                    {workspaces.map((ws) => (
                      <div key={ws.uuid}>
                        {ws.tiles.map((_, ti) => (
                          <div key={ti} className='text-foreground py-2 mx-1.5 flex items-center justify-between'>
                            <div className='flex items-center'>
                              <div className='flex items-center text-foreground gap-2'>
                                <div className='size-2 bg-green-400/80 rounded-full'></div>
                                <BotIcon className='size-5' strokeWidth={2} />
                                <span>opencode</span>
                                <span className='text-muted-foreground text-xs'>(ws 1)</span>
                              </div>
                            </div>
                            <div className='text-muted-foreground'>1h ago</div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </ScrollFade>
                </CollapsibleContent>
              </Collapsible>
            </SidebarGroup>

            <div
              className="h-1 mx-1 rounded-full cursor-row-resize hover:bg-sidebar-accent hover:opacity-80 transition-colors shrink-0"
              style={{ display: !collapsed.has(1) && !collapsed.has(2) ? undefined : "none" }}
              onMouseDown={startSplitDrag(1)}
            />

            <SidebarGroup className="min-h-0 overflow-hidden t-resize" style={{ flex: groupFlex(2, ratios[2]) }}>
              <Collapsible open={!collapsed.has(2)} onOpenChange={() => toggleCollapse(2)} className="flex flex-col min-h-0 flex-1 group/collapsible">
                <CollapsibleTrigger >
                  <SidebarGroupLabel>EXPLORER</SidebarGroupLabel>
                </CollapsibleTrigger>
                <SidebarGroupAction>
                  <Plus strokeWidth={2.5} />
                </SidebarGroupAction>
                <CollapsibleContent className="flex flex-col flex-1 min-h-0 overflow-hidden">
                  <ScrollFade>
                    {workspaces.map((ws, wi) => (
                      <div key={ws.uuid}>
                        {ws.tiles.flatMap((tile, ti) =>
                          tile.panes
                            .filter(p => p.kind === 'explorer')
                            .map((pane) => (
                              <div
                                key={pane.uuid}
                                onClick={() => focusPane(wi, ti, tile.panes.indexOf(pane))}
                                className={cn(
                                  'p-2 flex items-center gap-2 cursor-pointer text-sm',
                                  focusedPaneUuid === pane.uuid ? 'text-foreground' : 'text-muted-foreground'
                                )}
                              >
                                <div className='size-2 bg-green-400/80 rounded-full'></div>
                                <FolderOne className="shrink-0 size-3.5" />
                                <span className="truncate">{pane.title}</span>
                                <span className='text-muted-foreground text-xs'>({ws.name})</span>
                              </div>
                            ))
                        )}
                      </div>
                    ))}
                  </ScrollFade>
                </CollapsibleContent>
              </Collapsible>
            </SidebarGroup>

            <div
              className="h-1 mx-1 rounded-full cursor-row-resize hover:bg-sidebar-accent hover:opacity-80 transition-colors shrink-0"
              style={{ display: !collapsed.has(2) && !collapsed.has(3) ? undefined : "none" }}
              onMouseDown={startSplitDrag(2)}
            />

            <SidebarGroup className="min-h-0 overflow-hidden t-resize" style={{ flex: groupFlex(3, ratios[3]) }}>
              <Collapsible open={!collapsed.has(3)} onOpenChange={() => toggleCollapse(3)} className="flex flex-col min-h-0 flex-1 group/collapsible">
                <CollapsibleTrigger>
                  <SidebarGroupLabel>DATABASE</SidebarGroupLabel>
                </CollapsibleTrigger>
                <SidebarGroupAction>
                  <Plus strokeWidth={2.5} />
                </SidebarGroupAction>
                <CollapsibleContent className="flex flex-col flex-1 min-h-0 overflow-hidden">
                  <ScrollFade>
                    {workspaces.flatMap((ws, wi) =>
                      ws.tiles.flatMap(tile =>
                        tile.panes
                          .filter(p => p.kind === 'db')
                          .map(pane => (
                            <div
                              key={pane.uuid}
                              onClick={() => focusPane(wi, ws.tiles.indexOf(tile), tile.panes.indexOf(pane))}
                              className={cn(
                                'p-2 flex items-center gap-2 cursor-pointer text-sm',
                                focusedPaneUuid === pane.uuid ? 'text-foreground' : 'text-muted-foreground'
                              )}
                            >
                              <div className='size-2 bg-green-400/80 rounded-full'></div>
                              <Database className="shrink-0 size-3.5" />
                              <span className="truncate">{pane.title}</span>
                              <span className='text-muted-foreground text-xs'>({ws.name})</span>
                            </div>
                          ))
                      )
                    )}
                  </ScrollFade>
                </CollapsibleContent>
              </Collapsible>
            </SidebarGroup>

            <div
              className="h-1 mx-1 rounded-full cursor-row-resize hover:bg-sidebar-accent hover:opacity-80 transition-colors shrink-0"
              style={{ display: !collapsed.has(3) && !collapsed.has(4) ? undefined : "none" }}
              onMouseDown={startSplitDrag(3)}
            />

            <SidebarGroup className="min-h-0 overflow-hidden t-resize" style={{ flex: groupFlex(4, ratios[4]) }}>
              <Collapsible open={!collapsed.has(4)} onOpenChange={() => toggleCollapse(4)} className="flex flex-col min-h-0 flex-1 group/collapsible">
                <CollapsibleTrigger>
                  <SidebarGroupLabel>SSH</SidebarGroupLabel>
                </CollapsibleTrigger>
                <SidebarGroupAction>
                  <Plus strokeWidth={2.5} />
                </SidebarGroupAction>
                <CollapsibleContent className="flex flex-col flex-1 min-h-0 overflow-hidden">
                  <ScrollFade>
                    {workspaces.flatMap((ws, wi) =>
                      ws.tiles.flatMap(tile =>
                        tile.panes
                          .filter(p => p.kind === 'ssh')
                          .map(pane => (
                            <div
                              key={pane.uuid}
                              onClick={() => focusPane(wi, ws.tiles.indexOf(tile), tile.panes.indexOf(pane))}
                              className={cn(
                                'p-2 flex items-center gap-2 cursor-pointer text-sm',
                                focusedPaneUuid === pane.uuid ? 'text-foreground' : 'text-muted-foreground'
                              )}
                            >
                              <div className='size-2 bg-green-400/80 rounded-full'></div>
                              <Terminal className="shrink-0 size-3.5" />
                              <span className="truncate">{pane.title}</span>
                              <span className='text-muted-foreground text-xs'>({ws.name})</span>
                            </div>
                          ))
                      )
                    )}
                  </ScrollFade>
                </CollapsibleContent>
              </Collapsible>
            </SidebarGroup>

          </div>
        </>
      </SidebarContent>

      <SidebarFooter className='flex-row justify-between '>
        <SidebarMenuButton
          onClick={() => { setSettingsOpen(true); setSettingsTab('general') }}
        >
          <CogFour strokeWidth={2.5} />
        </SidebarMenuButton>
        <div className='w-full flex justify-center gap-3 items-center overflow-x-auto scrollbar-none'>
          {servers?.map((server) => (
            <Tooltip key={server.uuid}>
              <TooltipTrigger
                render={
                  <button
                    className='shrink-0 inline-flex items-center justify-center rounded-md p-2 hover:bg-accent hover:text-accent-foreground transition-colors'
                    onClick={() => { setSettingsOpen(true); setSettingsTab('servers') }}
                  />
                }
              >
                <span className={cn(
                  'size-2 rounded-full',
                  server.status === 'connected' ? 'bg-green-400' : 'bg-muted-foreground/70'
                )}></span>
              </TooltipTrigger>
              <TooltipContent side='top'>
                <p>{server.name}</p>
                <p className='text-xs text-muted-foreground'>{server.host}:{server.port}</p>
              </TooltipContent>
            </Tooltip>
          ))}
        </div>

        <SidebarMenuButton
          onClick={() => { setSettingsOpen(true); setSettingsTab('general') }}
        >
          <Plus strokeWidth={2.5} />
        </SidebarMenuButton>
      </SidebarFooter>
      <SidebarRail />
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
    </Sidebar>
  )
}
