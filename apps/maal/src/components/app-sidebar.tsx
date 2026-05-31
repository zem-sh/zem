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
import {
  BellIcon, BotIcon, ChevronRight, Folder, Plus,
  SearchIcon, Settings, Terminal, Database, Globe,
} from "lucide-react"
import { paneRegistry } from "@maal/pane"
import { Button } from "./ui/button"
import { useTilingStore } from "@/store/tiling-store"
import { useSettingsStore } from "@/store/settings-store"
import { cn } from '@/lib/utils'
import { ScrollFade } from "./scroll-fade"

export function AppSidebar() {
  const { sidebarMode } = useSidebar()
  const setSettingsOpen = useSettingsStore(s => s.setOpen)
  const setSettingsTab = useSettingsStore(s => s.setTab)

  const { workspaces, focusedWs, focusedPaneId, selectWorkspace, newWorkspace, renameWorkspace, focusPane } = useTilingStore()

  const [renaming, setRenaming] = useState<number | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const [ratios, setRatios] = useState([0.166, 0.166, 0.166, 0.166, 0.166, 0.166])
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set())
  const splitContainerRef = useRef<HTMLDivElement>(null)
  const isDragging = useRef<number | null>(null)

  const startRename = (i: number, current: string) => {
    setRenaming(i)
    setRenameValue(current)
    setTimeout(() => inputRef.current?.select(), 0)
  }

  const commitRename = () => {
    if (renaming !== null && renameValue.trim()) {
      renameWorkspace(renaming, renameValue.trim())
    }
    setRenaming(null)
  }

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault()
        setSettingsOpen(true)
        setSettingsTab('general')
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [setSettingsOpen, setSettingsTab])

  const toggleCollapse = (i: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      next.has(i) ? next.delete(i) : next.add(i)
      return next
    })

  const groupFlex = (i: number, base: number): string => {
    if (collapsed.has(i)) return "0 0 auto"
    const expanded = [0, 1, 2, 3, 4, 5].filter(j => !collapsed.has(j))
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
            <div className='flex items-center gap-2'>
              <span className="size-4 bg-muted-foreground/50 rounded-full"></span>
              <span className="size-4 bg-muted-foreground/50 rounded-full"></span>
              <span className="size-4  bg-muted-foreground/50 rounded-full"></span>
            </div>
            <SidebarTrigger />
          </div>
          <div>
            <Button className='-mr-2.5' size={"icon-lg"} variant={"ghost"}>
              <BellIcon />
            </Button>
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <>
          <div className="bg-secondary/40 justify-between mx-px flex rounded-lg items-center mb-2 text-sm px-2 py-2.5 text-muted-foreground">
            <div className='flex  items-center gap-1'>
              <SearchIcon size={14} />
              <span>Search</span>
            </div>
          </div>
          <div ref={splitContainerRef} className="flex-1 flex flex-col min-h-0 gap-0">
            <SidebarGroup className="min-h-0 overflow-hidden text-sm t-resize" style={{ flex: groupFlex(0, ratios[0]) }}>
              <SidebarGroupLabel>WORKSPACES</SidebarGroupLabel>
              <SidebarGroupAction onClick={newWorkspace}>
                <Plus /> <span className="sr-only">Add Workspace</span>
              </SidebarGroupAction>
              <ScrollFade>
                {workspaces.map((ws, i) => {
                  const isFocused = i === focusedWs
                  return (
                    <Collapsible key={ws.id} defaultOpen={isFocused} className="group/collapsible">
                      <CollapsibleTrigger
                        onClick={() => selectWorkspace(i)}
                        className={cn("flex w-full py-1  gap-3 items-center", isFocused && 'text-sidebar-accent-foreground')}
                      >
                        <ChevronRight
                          className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]/collapsible:rotate-90"
                        />
                        <div className='flex items-center text-foreground gap-2'>

                          <Folder className="shrink-0 size-4" />
                          <span
                            className="truncate"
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
                      <CollapsibleContent className={"mb-2"}>
                        {ws.tiles.map((tile, ti) => (
                          tile.panes.map((pane, pi) => (
                            <div
                              key={pane.id}
                              onClick={() => focusPane(i, ti, pi)}
                              className={cn(
                                'p-2 border-l-[0.1px] border-muted-foreground/40 mx-1.5 flex items-center gap-2 cursor-pointer',
                                focusedPaneId === pane.id ? 'text-foreground' : 'text-muted-foreground'
                              )}
                            >
                              {(() => {
                                const Icon = paneRegistry.getIcon(pane.kind) ?? Folder
                                return <Icon className="size-3.5" />
                              })()}
                              <span>{pane.title} #{pane.id}</span>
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
                  <Plus />
                </SidebarGroupAction>
                <CollapsibleContent className="flex flex-col text-sm flex-1 min-h-0 overflow-hidden">
                  <ScrollFade>
                    {workspaces.map((ws) => (
                      <div key={ws.id}>
                        {ws.tiles.map((_, ti) => (
                          <div key={ti} className='text-foreground py-2 mx-1.5 flex items-center justify-between'>
                            <div className='flex items-center'>
                              <div className='flex items-center text-foreground gap-2'>
                                <div className='size-2 bg-green-400/80 rounded-full'></div>
                                <BotIcon className='size-3.5' />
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
                  <Plus />
                </SidebarGroupAction>
                <CollapsibleContent className="flex flex-col flex-1 min-h-0 overflow-hidden">
                  <ScrollFade>
                    {workspaces.flatMap((ws, wi) =>
                      ws.tiles.flatMap(tile =>
                        tile.panes
                          .filter(p => p.kind === 'explorer')
                          .map(pane => (
                            <div
                              key={pane.id}
                              onClick={() => focusPane(wi, ws.tiles.indexOf(tile), tile.panes.indexOf(pane))}
                              className={cn(
                                'p-2 flex items-center gap-2 cursor-pointer text-sm',
                                focusedPaneId === pane.id ? 'text-foreground' : 'text-muted-foreground'
                              )}
                            >
                              <div className='size-2 bg-green-400/80 rounded-full'></div>
                              <Folder className="shrink-0 size-3.5" />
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
              style={{ display: !collapsed.has(2) && !collapsed.has(3) ? undefined : "none" }}
              onMouseDown={startSplitDrag(2)}
            />

            <SidebarGroup className="min-h-0 overflow-hidden t-resize" style={{ flex: groupFlex(3, ratios[3]) }}>
              <Collapsible open={!collapsed.has(3)} onOpenChange={() => toggleCollapse(3)} className="flex flex-col min-h-0 flex-1 group/collapsible">
                <CollapsibleTrigger>
                  <SidebarGroupLabel>API CLIENT</SidebarGroupLabel>
                </CollapsibleTrigger>
                <SidebarGroupAction>
                  <Plus />
                </SidebarGroupAction>
                <CollapsibleContent className="flex flex-col flex-1 min-h-0 overflow-hidden">
                  <ScrollFade>
                    {workspaces.flatMap((ws, wi) =>
                      ws.tiles.flatMap(tile =>
                        tile.panes
                          .filter(p => p.kind === 'rest-client')
                          .map(pane => (
                            <div
                              key={pane.id}
                              onClick={() => focusPane(wi, ws.tiles.indexOf(tile), tile.panes.indexOf(pane))}
                              className={cn(
                                'p-2 flex items-center gap-2 cursor-pointer text-sm',
                                focusedPaneId === pane.id ? 'text-foreground' : 'text-muted-foreground'
                              )}
                            >
                              <div className='size-2 bg-green-400/80 rounded-full'></div>
                              <Globe className="shrink-0 size-3.5" />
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
                  <SidebarGroupLabel>DATABASE</SidebarGroupLabel>
                </CollapsibleTrigger>
                <SidebarGroupAction>
                  <Plus />
                </SidebarGroupAction>
                <CollapsibleContent className="flex flex-col flex-1 min-h-0 overflow-hidden">
                  <ScrollFade>
                    {workspaces.flatMap((ws, wi) =>
                      ws.tiles.flatMap(tile =>
                        tile.panes
                          .filter(p => p.kind === 'db')
                          .map(pane => (
                            <div
                              key={pane.id}
                              onClick={() => focusPane(wi, ws.tiles.indexOf(tile), tile.panes.indexOf(pane))}
                              className={cn(
                                'p-2 flex items-center gap-2 cursor-pointer text-sm',
                                focusedPaneId === pane.id ? 'text-foreground' : 'text-muted-foreground'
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
              style={{ display: !collapsed.has(4) && !collapsed.has(5) ? undefined : "none" }}
              onMouseDown={startSplitDrag(4)}
            />

            <SidebarGroup className="min-h-0 overflow-hidden t-resize" style={{ flex: groupFlex(5, ratios[5]) }}>
              <Collapsible open={!collapsed.has(5)} onOpenChange={() => toggleCollapse(5)} className="flex flex-col min-h-0 flex-1 group/collapsible">
                <CollapsibleTrigger>
                  <SidebarGroupLabel>SSH</SidebarGroupLabel>
                </CollapsibleTrigger>
                <SidebarGroupAction>
                  <Plus />
                </SidebarGroupAction>
                <CollapsibleContent className="flex flex-col flex-1 min-h-0 overflow-hidden">
                  <ScrollFade>
                    {workspaces.flatMap((ws, wi) =>
                      ws.tiles.flatMap(tile =>
                        tile.panes
                          .filter(p => p.kind === 'ssh')
                          .map(pane => (
                            <div
                              key={pane.id}
                              onClick={() => focusPane(wi, ws.tiles.indexOf(tile), tile.panes.indexOf(pane))}
                              className={cn(
                                'p-2 flex items-center gap-2 cursor-pointer text-sm',
                                focusedPaneId === pane.id ? 'text-foreground' : 'text-muted-foreground'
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

      <SidebarFooter className="flex-col justify-center items-center">
        <SidebarMenuButton
          className="text-muted-foreground"
          onClick={() => { setSettingsOpen(true); setSettingsTab('general') }}
        >
          <Settings />
          <>Settings</>
        </SidebarMenuButton>
      </SidebarFooter>
      {sidebarMode !== 'floating' && <SidebarRail />}
    </Sidebar>
  )
}
