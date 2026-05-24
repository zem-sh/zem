import { useState, useRef, useEffect } from 'react'
import { useNavigate, useLocation } from '@tanstack/react-router'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarTrigger,
  SidebarGroupAction,
  useSidebar,
} from "@/components/ui/sidebar"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible"
import {
  ArrowLeft, BellIcon, BotIcon, ChevronRight, Folder, Info, Keyboard, Plus,
  SearchIcon,
  Settings, Terminal,
} from "lucide-react"
import { Button } from "./ui/button"
import { useTilingStore } from "@/store/tiling-store"
import { cn } from '@/lib/utils'
import { Kbd } from '@maal/keyboard/kbd'

const settingsNav = [
  { tab: 'general', label: 'General', icon: Settings },
  { tab: 'keybindings', label: 'Keybindings', icon: Keyboard },
  { tab: 'about', label: 'About', icon: Info },
] as const

export function AppSidebar() {
  const navigate = useNavigate()
  const { sidebarMode } = useSidebar()
  const location = useLocation()
  const isSettings = location.pathname === '/settings'
  const currentTab = isSettings
    ? new URLSearchParams(window.location.search).get('tab') || 'general'
    : null

  const { workspaces, focusedWs, focusedPaneId, selectWorkspace, newWorkspace, renameWorkspace, focusPane } = useTilingStore()

  const [renaming, setRenaming] = useState<number | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const [splitRatio, setSplitRatio] = useState(0.5)
  const splitContainerRef = useRef<HTMLDivElement>(null)
  const isDragging = useRef(false)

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
        navigate({ to: '/settings', search: { tab: 'general' } })
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [navigate])

  const onSplitMouseDown = (e: React.MouseEvent) => {
    e.preventDefault()
    isDragging.current = true
    const startY = e.clientY
    const startRatio = splitRatio

    const onMouseMove = (e: MouseEvent) => {
      if (!isDragging.current || !splitContainerRef.current) return
      const rect = splitContainerRef.current.getBoundingClientRect()
      const ratio = Math.max(0.15, Math.min(0.85, startRatio + (e.clientY - startY) / rect.height))
      setSplitRatio(ratio)
    }

    const onMouseUp = () => {
      isDragging.current = false
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }

    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
  }

  return (
    <Sidebar collapsible={sidebarMode === 'floating' ? 'floating' : sidebarMode === 'icon' ? 'icon' : 'none'}>
      <SidebarHeader>
        <div data-tauri-drag-region className='flex justify-between'>
          <div className='flex  items-center  gap-2'>
            <div className='flex items-center gap-2 p-2'>
              <span className="size-3.5  bg-muted-foreground/50 rounded-full"></span>
              <span className="size-3.5  bg-muted-foreground/50 rounded-full"></span>
              <span className="size-3.5  bg-muted-foreground/50 rounded-full"></span>
            </div>
            {sidebarMode !== 'icon' &&
              <SidebarTrigger />
            }
          </div>
          {sidebarMode !== 'icon' &&
            <div>
              <Button variant={"ghost"}>
                <BellIcon />
              </Button>
            </div>
          }
        </div>
      </SidebarHeader>

      <SidebarContent>
        {isSettings ? (
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {settingsNav.map(item => (
                  <SidebarMenuItem key={item.tab}>
                    <SidebarMenuButton
                      onClick={() => navigate({ to: '/settings', search: { tab: item.tab } })}
                      className={cn(currentTab === item.tab && 'bg-sidebar-accent text-sidebar-accent-foreground')}
                    >
                      <item.icon size={16} />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ) : (
          <>
            <div className="bg-secondary justify-between mx-px flex rounded-lg items-center mb-2 text-xs p-2 text-muted-foreground">
              <div className='flex  items-center gap-1'>
                <SearchIcon size={14} />
                {sidebarMode !== 'icon' && <span>Search</span>}
              </div>
              {sidebarMode !== 'icon' && <Kbd>⌘ P</Kbd>}
            </div>
            <div ref={splitContainerRef} className="flex-1 flex flex-col min-h-0 gap-0">
              <SidebarGroup className="overflow-y-auto min-h-0" style={{ flex: splitRatio }}>
                {sidebarMode !== 'icon' && <SidebarGroupLabel>
                  WORKSPACES
                </SidebarGroupLabel>}
                {sidebarMode !== 'icon' && <SidebarGroupAction onClick={newWorkspace}>
                  <Plus /> <span className="sr-only">Add Workspace</span>
                </SidebarGroupAction>}
                <SidebarGroupContent>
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
                          <div className='flex items-center text-foreground text-xs gap-2'>

                            <Folder className="shrink-0 size-3.5" />
                            {sidebarMode !== 'icon' && (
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
                            )}
                          </div>
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                          {ws.tiles.map((tile, ti) => (
                            tile.panes.map((pane, pi) => (
                              <div
                                key={pane.id}
                                onClick={() => focusPane(i, ti, pi)}
                                className={cn(
                                  'p-2 border-l-[0.1px] border-muted-foreground mx-1.5 flex items-center gap-2 cursor-pointer',
                                  focusedPaneId === pane.id ? 'text-foreground' : 'text-muted-foreground'
                                )}
                              >
                                <Terminal size={14} />
                                {sidebarMode !== 'icon' && <span>{pane.title} #{pane.id}</span>}
                              </div>
                            ))
                          ))}
                        </CollapsibleContent>
                      </Collapsible>
                    )
                  })}
                </SidebarGroupContent>
              </SidebarGroup>

              <div
                className="h-1 mx-1 rounded-full cursor-row-resize hover:bg-sidebar-accent hover:opacity-80 transition-colors shrink-0"
                onMouseDown={onSplitMouseDown}
              />

              <SidebarGroup className="overflow-y-auto min-h-0" style={{ flex: 1 - splitRatio }}>
                {sidebarMode !== 'icon' && <SidebarGroupLabel>
                  AGENTS
                </SidebarGroupLabel>}
                {sidebarMode !== 'icon' && <SidebarGroupAction onClick={newWorkspace}>
                  <Plus /> <span className="sr-only">Add Workspace</span>
                </SidebarGroupAction>}
                <SidebarGroupContent>
                  {workspaces.map((ws) => {
                    return (
                      <div>
                        {ws.tiles.map(() => (
                          <div className='text-foreground py-2 mx-1.5 flex items-center justify-between' >
                            <div className='flex gap-3 items-center'>
                              <div className='size-2 bg-green-400/80 rounded-full'></div>
                              <div className='flex items-center text-foreground text-xs gap-2'>
                                <BotIcon className='size-3.5' />
                                {sidebarMode !== 'icon' && <span>opencode</span>}
                                {sidebarMode !== 'icon' && <span className='text-muted-foreground text-[11px]'>(ws 1)</span>}
                              </div>
                            </div>
                            {sidebarMode !== 'icon' && <div className='text-muted-foreground text-xs'>
                              1h ago
                            </div>}
                          </div>
                        ))}
                      </div>
                    )
                  })}
                </SidebarGroupContent>
              </SidebarGroup>
            </div>
          </>
        )}
      </SidebarContent>

      <SidebarFooter className="flex-row justify-center items-center">
        <SidebarMenuButton
          className={cn(" text-muted-foreground text-xs", isSettings && 'text-sidebar-accent-foreground')}
          onClick={() => navigate({ to: isSettings ? '/' : '/settings', search: { tab: 'general' } })}
        >
          {isSettings ? <>
            <ArrowLeft />
            {sidebarMode !== 'icon' && <>Back</>}
          </> : <>
            <Settings />
            {sidebarMode !== 'icon' && <>Settings</>}
          </>}
        </SidebarMenuButton>
      </SidebarFooter>
      {sidebarMode !== 'floating' && <SidebarRail />}
    </Sidebar>
  )
}
