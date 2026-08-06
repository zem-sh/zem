import { useState, useCallback, useMemo, useEffect } from 'react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenuButton,
  SidebarTrigger,
  useSidebar,
  SidebarGroupLabel,
} from "@/components/ui/sidebar"
import { useSettingsStore } from "@/store/settings-store"
import { useCommandPaletteStore } from "@/store/command-palette-store"
import { TrafficLights } from "./traffic-lights"
import { Kbd } from './ui/kbd'
import { CogFour, Search } from '@mynaui/icons-react'
import { useProjectsTree } from '@/lib/queries'
import { SidebarProject } from './sidebar-project'
import { SidebarSections, type SidebarSection } from './sidebar-sections'
import { CollectionBody, type CollectionPane } from './sidebar-collection'
import { useContextMenuStore } from '@/store/context-menu-store'
import { addonApi } from '@/lib/api'
import { useQuery } from '@tanstack/react-query'
import { useCollectionStore } from '@/store/collection-store'
import { useConnectionStore } from '@/store/connection-store'
import { ServerWorkspaceSelector } from './server-workspace-selector'
import { CreateMenu, NotificationPopover, PresenceMenu } from './popover'

export function AppSidebar() {
  const { sidebarMode, sidebarSide, setSidebarSide } = useSidebar()
  const setSettingsOpen = useSettingsStore(s => s.setSettingsOpen)
  const setSettingsTab = useSettingsStore(s => s.setSettingsTab)
  const toggleCommandPalette = useCommandPaletteStore(s => s.toggleOpen)

  const { tree: projects } = useProjectsTree()

  const { data: addons } = useQuery({
    queryKey: ['addons'],
    queryFn: () => addonApi.listInstalled(),
    staleTime: 60_000,
  })

  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const collections = useCollectionStore(s => s.collections)
  const loadCollections = useCollectionStore(s => s.load)

  useEffect(() => {
    if (activeWorkspace?.workspaceId) {
      loadCollections(activeWorkspace.workspaceId)
    }
  }, [activeWorkspace?.workspaceId, loadCollections])

  useEffect(() => {
    const handler = () => {
      if (activeWorkspace?.workspaceId) {
        loadCollections(activeWorkspace.workspaceId)
      }
    }
    window.addEventListener('collections_changed', handler)
    return () => window.removeEventListener('collections_changed', handler)
  }, [activeWorkspace?.workspaceId, loadCollections])

  const collectionGroups = useMemo(() => {
    return collections
      .filter(c => c.enabled)
      .map(c => ({ id: c.id, name: c.name }))
  }, [collections])

  const { collectionPanes, groupsWithItems } = useMemo(() => {
    const panesMap = new Map<string, Array<{ id: number; title: string; kind: string; icon: string | null; cwd: string | null; status: string; collections: string[] }>>()
    const hasItems = new Set<string>()
    for (const project of projects) {
      for (const tab of project.tabs) {
        for (const tile of tab.tiles) {
          for (const pane of tile.panes) {
            for (const cid of pane.collections) {
              hasItems.add(cid)
              const arr = panesMap.get(cid) ?? []
              arr.push(pane)
              panesMap.set(cid, arr)
            }
          }
        }
      }
    }
    return { collectionPanes: panesMap, groupsWithItems: hasItems }
  }, [projects])

  const [collapsedIds, setCollapsedIds] = useState<Set<number>>(new Set())
  const [userExpandedEmpty, setUserExpandedEmpty] = useState<Set<number>>(new Set())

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

  const isCollectionCollapsed = (groupIdx: number) => {
    if (collapsedIds.has(groupIdx)) return true
    const col = collectionGroups[groupIdx - 1]
    if (!col) return false
    if (!groupsWithItems.has(col.id) && !userExpandedEmpty.has(groupIdx)) return true
    return false
  }

  const toggleCollection = (groupIdx: number, open: boolean) => {
    const col = collectionGroups[groupIdx - 1]
    if (col && !groupsWithItems.has(col.id)) {
      setUserExpandedEmpty(prev => {
        const next = new Set(prev)
        open ? next.add(groupIdx) : next.delete(groupIdx)
        return next
      })
    }
    setCollapsedIds(prev => {
      const next = new Set(prev)
      open ? next.delete(groupIdx) : next.add(groupIdx)
      return next
    })
  }

  const sections = useMemo<SidebarSection[]>(() => {
    const projectCount = projects.length
    const list: SidebarSection[] = [
      {
        id: 'projects',
        collapsible: false,
        open: true,
        onToggle: () => {},
        initialWeight: 0.25,
        body: <SidebarProject className="flex-1" />,
      },
    ]

    collectionGroups.forEach((col, idx) => {
      const groupIdx = idx + 1
      const panes = collectionPanes.get(col.id) ?? []
      const open = !isCollectionCollapsed(groupIdx)
      list.push({
        id: col.id,
        collapsible: true,
        open,
        onToggle: () => toggleCollection(groupIdx, !open),
        initialWeight: 0.12,
        label: <span className="truncate">{col.name}</span>,
        trailing: (
          <span className="shrink-0 text-xs text-muted-foreground/70">{panes.length}</span>
        ),
        body: (
          <CollectionBody
            collection={col}
            panes={panes as CollectionPane[]}
            projects={projects}
            isEmpty={!groupsWithItems.has(col.id)}
          />
        ),
      })
    })
    return list
  }, [projects, collectionGroups, collectionPanes, groupsWithItems, collapsedIds, userExpandedEmpty])

  return (
    <Sidebar side={sidebarSide} collapsible={sidebarMode === 'floating' ? 'floating' : 'none'} onContextMenu={handleContextMenu}>
      <SidebarHeader>
        <div data-tauri-drag-region className='flex px-1.5 pb-1 justify-between'>
          <div className='flex  items-center    gap-2'>
            {sidebarSide === 'left' && <TrafficLights />}
            {sidebarSide === 'left' ? <SidebarTrigger /> : (
              <>
                <NotificationPopover />
              </>
            )}
          </div>
          <div className='flex items-center'>
            {sidebarSide === 'left' ? (
              <>
                <CreateMenu />
                <NotificationPopover />
              </>
            ) : <SidebarTrigger />}
          </div>
        </div>

        <ServerWorkspaceSelector />

        <div
          className="bg-foreground/5 mx-2 mt-2  justify-between flex rounded-lg items-center text-sm px-1.5 py-2 text-muted-foreground cursor-pointer hover:bg-foreground/10 transition-colors"
          onClick={toggleCommandPalette}
        >
          <div className='flex items-center gap-2'>
            <Search strokeWidth={2.5} className='size-5' />
            <span>Search</span>
          </div>
          <Kbd>⌘ P</Kbd>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarSections sections={sections} />
      </SidebarContent>

      <SidebarFooter className='flex-row justify-between items-center text-muted-foreground '>
        <SidebarMenuButton
          onClick={() => { setSettingsOpen(true); setSettingsTab('general') }}
        >
          <CogFour strokeWidth={2.5} className='size-3' />
          <span>Settings</span>
        </SidebarMenuButton>
        {activeWorkspace && <PresenceMenu />}
      </SidebarFooter>
    </Sidebar>
  )
}
