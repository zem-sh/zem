import { useState, useRef, useCallback, useMemo } from 'react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenuButton,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import { Button } from "./ui/button"
import { useSettingsStore } from "@/store/settings-store"
import { useCommandPaletteStore } from "@/store/command-palette-store"
import { cn } from '@/lib/utils'
import { TrafficLights } from "./traffic-lights"
import { Kbd } from './ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'
import { Bell, CogFour, Download, Plus, Search } from '@mynaui/icons-react'
import { useConnections, useWorkspacesTree } from '@/lib/queries'
import { SidebarWorkspace } from './sidebar-workspace'
import { SidebarCollections } from './sidebar-collections'
import { useContextMenuStore } from '@/store/context-menu-store'
import { addonApi } from '@/lib/api'
import { useQuery } from '@tanstack/react-query'

export function AppSidebar() {
  const { sidebarMode, sidebarSide, setSidebarSide } = useSidebar()
  const setSettingsOpen = useSettingsStore(s => s.setOpen)
  const setSettingsTab = useSettingsStore(s => s.setTab)
  const toggleCommandPalette = useCommandPaletteStore(s => s.toggleOpen)

  const { tree: workspaces } = useWorkspacesTree()
  const { data: connections } = useConnections()

  const { data: addons } = useQuery({
    queryKey: ['addons'],
    queryFn: () => addonApi.listInstalled(),
    staleTime: 60_000,
  })

  const collectionGroups = useMemo(() => {
    const groups: Array<{ id: string; name: string }> = []
    const seen = new Set<string>()
    for (const addon of addons ?? []) {
      for (const col of addon.collections ?? []) {
        if (!seen.has(col.id)) {
          seen.add(col.id)
          groups.push({ id: col.id, name: col.name })
        }
      }
    }
    return groups
  }, [addons])

  const { collectionPanes, groupsWithItems } = useMemo(() => {
    const panesMap = new Map<string, Array<{ id: number; title: string; kind: string; icon: string | null; cwd: string | null; status: string; collection: string | null }>>()
    const hasItems = new Set<string>()
    for (const ws of workspaces) {
      for (const tab of ws.tabs) {
        for (const tile of tab.tiles) {
          for (const pane of tile.panes) {
            if (pane.collection) {
              hasItems.add(pane.collection)
              const arr = panesMap.get(pane.collection) ?? []
              arr.push(pane)
              panesMap.set(pane.collection, arr)
            }
          }
        }
      }
    }
    return { collectionPanes: panesMap, groupsWithItems: hasItems }
  }, [workspaces])

  const groupCount = 1 + collectionGroups.length
  const [ratios, setRatios] = useState<number[]>([0.3])
  const [collapsedIds, setCollapsedIds] = useState<Set<number>>(new Set())
  const [userExpandedEmpty, setUserExpandedEmpty] = useState<Set<number>>(new Set())
  const splitContainerRef = useRef<HTMLDivElement>(null)
  const isDragging = useRef<number | null>(null)

  const stableRatios = useMemo(() => {
    const r = [...ratios]
    while (r.length < groupCount) r.push(0.2)
    if (r.length > groupCount) r.length = groupCount
    return r
  }, [ratios, groupCount])

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    useContextMenuStore.getState().show(e.clientX, e.clientY, [
      {
        type: 'item',
        label: `Move to ${sidebarSide === 'left' ? 'Right' : 'Left'}`,
        onClick: () => setSidebarSide(sidebarSide === 'left' ? 'right' : 'left'),
      },
    ])
  }, [sidebarSide, setSidebarSide])

  const handleCollectionOpenChange = (groupIdx: number, open: boolean) => {
    const isEmpty = !groupsWithItems.has(collectionGroups[groupIdx - 1].id)
    if (isEmpty && open) {
      setUserExpandedEmpty(prev => new Set(prev).add(groupIdx))
    } else if (isEmpty && !open) {
      setUserExpandedEmpty(prev => { const n = new Set(prev); n.delete(groupIdx); return n })
    }
    setCollapsedIds(prev => {
      const next = new Set(prev)
      open ? next.delete(groupIdx) : next.add(groupIdx)
      return next
    })
  }

  const isGroupCollapsed = (i: number) => {
    if (i === 0) return false
    if (collapsedIds.has(i)) return true
    if (!groupsWithItems.has(collectionGroups[i - 1].id) && !userExpandedEmpty.has(i)) return true
    return false
  }

  const groupFlex = (i: number, base: number): string => {
    if (isGroupCollapsed(i)) return "0 0 auto"
    const expanded = Array.from({ length: groupCount }, (_, j) => j).filter(j => !isGroupCollapsed(j))
    if (expanded.length <= 1) return "1"
    const sum = expanded.reduce((s, j) => s + stableRatios[j], 0)
    return String(base / sum)
  }

  const startSplitDrag = (index: number) => (e: React.MouseEvent) => {
    e.preventDefault()
    isDragging.current = index
    splitContainerRef.current?.querySelectorAll('[data-slot="sidebar-group"]').forEach(el => (el as HTMLElement).style.setProperty('transition', 'none'))
    const startY = e.clientY
    const startRatios = [...stableRatios]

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
              <>
                <Button className='-ml-3' size={"icon-lg"} variant={"ghost"}>
                  <Bell strokeWidth={2.5} />
                </Button>
                <Button className='-ml-3' size={"icon-lg"} variant={"ghost"}>
                  <Bell strokeWidth={2.5} />
                </Button>
              </>
            )}
          </div>
          <div className='flex items-center'>
            {sidebarSide === 'left' ? (
              <>
                <Button size={"icon-lg"} variant={"ghost"}>
                  <Plus strokeWidth={2.5} />
                </Button>
                <Button className='-mr-2.5' size={"icon-lg"} variant={"ghost"}>
                  <Bell strokeWidth={2.5} />
                </Button>
              </>
            ) : <SidebarTrigger className='-mr-2' />}
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <>
          <div
            className="mx-2 bg-foreground/5 justify-between flex rounded-lg items-center text-sm px-1.5 py-2 text-muted-foreground cursor-pointer hover:bg-foreground/10 transition-colors"
            onClick={toggleCommandPalette}
          >
            <div className='flex items-center gap-2'>
              <Search strokeWidth={2.5} className='size-5' />
              <span>Search</span>
            </div>
            <Kbd>⌘ P</Kbd>
          </div>

          <div ref={splitContainerRef} className="flex-1 flex flex-col min-h-0 gap-0">
            <SidebarWorkspace style={{ flex: groupFlex(0, stableRatios[0]) }} />

            <SidebarCollections
              collectionGroups={collectionGroups}
              groupsWithItems={groupsWithItems}
              collectionPanes={collectionPanes}
              workspaces={workspaces}
              stableRatios={stableRatios}
              isGroupCollapsed={isGroupCollapsed}
              onCollectionOpenChange={handleCollectionOpenChange}
              onFirstDragStart={startSplitDrag(0)}
            />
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
