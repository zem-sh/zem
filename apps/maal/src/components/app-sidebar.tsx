import { useState, useRef, useCallback } from 'react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenuButton,
  SidebarTrigger,
  SidebarGroupAction,
  useSidebar,
} from "@/components/ui/sidebar"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible"
import { Button } from "./ui/button"
import { useTilingStore } from "@/store/tiling-store"
import { useSettingsStore } from "@/store/settings-store"
import { cn } from '@/lib/utils'
import { ScrollFade } from "./scroll-fade"
import { TrafficLights } from "./traffic-lights"
import { Kbd } from './ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'
import { Bell, CogFour, Database, FolderOne, Plus, Search, Terminal } from '@mynaui/icons-react'
import { BotIcon } from 'lucide-react'
import { useConnections, useWorkspacesTree } from '@/lib/queries'
import { SidebarWorkspace } from './sidebar-workspace'
import { Menu } from '@tauri-apps/api/menu'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { LogicalPosition } from '@tauri-apps/api/dpi'

export function AppSidebar() {
  const { sidebarMode, sidebarSide, setSidebarSide } = useSidebar()
  const setSettingsOpen = useSettingsStore(s => s.setOpen)
  const setSettingsTab = useSettingsStore(s => s.setTab)

  const { tree: workspaces } = useWorkspacesTree()
  const { focusedPaneId, focusPaneById } = useTilingStore()
  const { data: connections } = useConnections()

  const [ratios, setRatios] = useState([0.2, 0.2, 0.2, 0.2, 0.2])
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set([2, 3, 4]))
  const splitContainerRef = useRef<HTMLDivElement>(null)
  const isDragging = useRef<number | null>(null)

  const handleContextMenu = useCallback(async (e: React.MouseEvent) => {
    e.preventDefault()
    const menu = await Menu.new({
      items: [
        {
          id: 'toggle-side',
          text: `Move to ${sidebarSide === 'left' ? 'Right' : 'Left'}`,
          action: () => {
            setSidebarSide(sidebarSide === 'left' ? 'right' : 'left')
          },
        },
      ],
    })
    const appWindow = getCurrentWindow()
    await menu.popup(new LogicalPosition(e.clientX, e.clientY), appWindow)
  }, [sidebarSide, setSidebarSide])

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
    <Sidebar side={sidebarSide} collapsible={sidebarMode === 'floating' ? 'floating' : 'none'} onContextMenu={handleContextMenu}>
      <SidebarHeader>
        <div data-tauri-drag-region className='flex justify-between'>
          <div className='flex  items-center gap-2'>
            {sidebarSide === 'left' && <TrafficLights />}
            {sidebarSide === 'left' ? <SidebarTrigger /> : (
              <Button className='-ml-3' size={"icon-lg"} variant={"ghost"}>
                <Bell strokeWidth={2.5} />
              </Button>
            )}
          </div>
          <div>
            {sidebarSide === 'left' ? (
              <Button className='-mr-2.5' size={"icon-lg"} variant={"ghost"}>
                <Bell strokeWidth={2.5} />
              </Button>
            ) : <SidebarTrigger className='-mr-2' />}
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <>
          <div className="mx-2 border border-border shadow-lg justify-between flex rounded-lg items-center mb-2 text-sm px-1.5 py-2  text-muted-foreground">
            <div className='flex items-center gap-2'>
              <Search strokeWidth={2.5} className='size-5' />
              <span>Search</span>
            </div>
            <Kbd>⌘ P</Kbd>
          </div>

          <div ref={splitContainerRef} className="flex-1 flex flex-col min-h-0 gap-0">
            <SidebarWorkspace style={{ flex: groupFlex(0, ratios[0]) }} />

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
                    {workspaces.map((ws) => {
                      const focusedTab = ws.tabs.find(t => t.id === ws.focusedTabId) ?? ws.tabs[0]
                      if (!focusedTab) return null
                      return (
                        <div key={ws.id}>
                          {focusedTab.tiles.map((_, ti) => (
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
                      )
                    })}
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
                    {workspaces.map((ws) => {
                      const focusedTab = ws.tabs.find(t => t.id === ws.focusedTabId) ?? ws.tabs[0]
                      if (!focusedTab) return null
                      return (
                        <div key={ws.id}>
                          {focusedTab.tiles.flatMap((tile) =>
                            tile.panes
                              .filter(p => p.kind === 'explorer')
                              .map((pane) => (
                                <div
                                  key={pane.id}
                                  onClick={() => focusPaneById(pane.id)}
                                  className={cn(
                                    'p-2 flex items-center gap-2 cursor-pointer text-sm',
                                    focusedPaneId === pane.id ? 'text-foreground' : 'text-muted-foreground'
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
                      )
                    })}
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
                    {workspaces.flatMap((ws) => {
                      const focusedTab = ws.tabs.find(t => t.id === ws.focusedTabId) ?? ws.tabs[0]
                      if (!focusedTab) return []
                      return focusedTab.tiles.flatMap(tile =>
                        tile.panes
                          .filter(p => p.kind === 'db')
                          .map(pane => (
                            <div
                              key={pane.id}
                              onClick={() => focusPaneById(pane.id)}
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
                    })}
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
                    {workspaces.flatMap((ws) => {
                      const focusedTab = ws.tabs.find(t => t.id === ws.focusedTabId) ?? ws.tabs[0]
                      if (!focusedTab) return []
                      return focusedTab.tiles.flatMap(tile =>
                        tile.panes
                          .filter(p => p.kind === 'ssh')
                          .map(pane => (
                            <div
                              key={pane.id}
                              onClick={() => focusPaneById(pane.id)}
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
                    })}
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
          {connections?.map((conn) => (
            <Tooltip key={conn.name}>
              <TooltipTrigger
                render={
                  <button
                    className='shrink-0 inline-flex items-center justify-center rounded-md p-2 hover:bg-accent hover:text-accent-foreground transition-colors'
                    onClick={() => { setSettingsOpen(true); setSettingsTab('connections') }}
                  />
                }
              >
                <span className={cn(
                  'size-2 rounded-full',
                  'bg-green-400'
                )}></span>
              </TooltipTrigger>
              <TooltipContent side='top'>
                <p>{conn.name}</p>
                <p className='text-xs text-muted-foreground'>{conn.address}</p>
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
    </Sidebar>
  )
}
