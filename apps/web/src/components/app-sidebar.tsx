import { useState, useCallback, useMemo, useEffect } from 'react'
import { AnimatePresence, motion } from 'motion/react'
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
import { KbdGroup, Kbd } from './ui/kbd'
import { formatChord, isMacPlatform, useRegistrySnapshot } from '@zem-sh/keybinding'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { CogFour, Search } from '@mynaui/icons-react'
import { useProjectsTree, deletePane, togglePanePinned, type TreeProject } from '@/lib/queries'
import { SidebarProject, PaneItem } from './sidebar-project'
import { SidebarSections, type SidebarSection } from './sidebar-sections'
import { CollectionBody, type CollectionPane } from './sidebar-collection'
import { useDesktopStore } from '@/store/desktop-store'
import { ScrollFade } from './scroll-fade'
import { useLayoutStore } from '@/store/layout-store'
import { useContextMenuStore } from '@/store/context-menu-store'
import { addonApi } from '@/lib/api'
import { useQuery } from '@tanstack/react-query'
import { useCollectionStore } from '@/store/collection-store'
import { useConnectionStore } from '@/store/connection-store'
import { ServerWorkspaceSelector } from './server-workspace-selector'
import { CreateMenu, NotificationPopover, PresenceMenu } from './popover'

export type PinnedPane = CollectionPane

/**
 * Renders the keys the keybinding registry currently resolves for `bindingId`,
 * so the hint follows the configured leader, user overrides and platform.
 */
function ShortcutHint({ bindingId }: { bindingId: string }) {
  const { bindings } = useRegistrySnapshot(getKeybindingEngine().registry)
  const binding = bindings.find(b => b.id === bindingId)
  if (!binding) return null
  const mac = isMacPlatform()
  return (
    <KbdGroup>
      {binding.keys.map((chord, i) => (
        <Kbd key={i}>{formatChord(chord, { mac }).join(mac ? '' : '+')}</Kbd>
      ))}
    </KbdGroup>
  )
}

export function PinnedBody({
  panes,
  projects,
}: {
  panes: (CollectionPane & { projectId: number; projectName: string })[]
  projects: TreeProject[]
}) {
  const { focusedPaneId, focusPaneById } = useLayoutStore()
  const { isMobile, setOpen } = useSidebar()
  return (
    <div className="flex min-h-0 flex-1 flex-col text-sm">
      {panes.length === 0 ? (
        <p className="px-2 py-3 text-center text-xs text-muted-foreground">No pinned panes</p>
      ) : (
        <ScrollFade>
          {panes.map((pane) => (
            <PaneItem
              key={pane.id}
              pane={pane}
              isFocused={focusedPaneId === pane.id}
              isHovered={false}
              onHover={() => { }}
              showProjectName
              projectName={pane.projectName}
              onFocusPane={() => {
                focusPaneById(pane.id)
                if (isMobile) setOpen(false)
              }}
              onClose={() => deletePane(pane.id).catch(() => { })}
              onContextMenu={(e) => {
                e.preventDefault()
                e.stopPropagation()
                useContextMenuStore.getState().show(e.clientX, e.clientY, [
                  { type: 'item', label: 'Unpin', onClick: () => togglePanePinned(pane.id, false).catch(() => { }) },
                  { type: 'item', label: 'Focus', onClick: () => focusPaneById(pane.id) },
                ])
              }}
            />
          ))}
        </ScrollFade>
      )}
    </div>
  )
}

export function AppSidebar() {
  const { sidebarMode, sidebarSide, setSidebarSide, isMobile } = useSidebar()
  const trafficLightsVisible = useDesktopStore(s => s.state?.traffic_lights_visible ?? true)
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
    const panesMap = new Map<string, Array<CollectionPane>>()
    const hasItems = new Set<string>()
    for (const project of projects) {
      for (const tab of project.tabs) {
        for (const tile of tab.tiles) {
          for (const pane of tile.panes) {
            for (const cid of pane.collections) {
              hasItems.add(cid)
              const arr = panesMap.get(cid) ?? []
              arr.push({ ...pane, extra: pane.extra })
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
  const [pinnedOpen, setPinnedOpen] = useState(true)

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

  const pinnedPanes = useMemo(() => {
    const panes: Array<{ id: number; title: string; kind: string; icon: string | null; cwd: string | null; status: string; collections: string[]; projectId: number; projectName: string }> = []
    for (const project of projects) {
      for (const tab of project.tabs) {
        for (const tile of tab.tiles) {
          for (const pane of tile.panes) {
            if (pane.pinned) {
              panes.push({ ...pane, projectId: project.id, projectName: project.name })
            }
          }
        }
      }
    }
    return panes
  }, [projects])

  const sections = useMemo<SidebarSection[]>(() => {
    const list: SidebarSection[] = [
      {
        id: 'projects',
        collapsible: false,
        open: true,
        onToggle: () => { },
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
    <Sidebar side={sidebarSide} collapsible={isMobile || sidebarMode === 'floating' ? 'floating' : 'none'} onContextMenu={handleContextMenu}>
      <SidebarHeader>
        <div data-tauri-drag-region className='flex  py-1.25  justify-between'>
          <div className='flex items-center   gap-2.5'>
            {sidebarSide === 'left' && trafficLightsVisible && !isMobile && <TrafficLights />}
            {sidebarSide === 'left' ? (!isMobile && <SidebarTrigger />) : (
              <>
                <NotificationPopover />
                <CreateMenu />
              </>
            )}
          </div>
          <div className='flex items-center'>
            {sidebarSide === 'left' ? (
              <>
                <CreateMenu />
                <NotificationPopover />
              </>
            ) : (!isMobile && <SidebarTrigger />)}
          </div>
        </div>

        <ServerWorkspaceSelector />

        <div
          className="bg-foreground/5 mx-2 mt-2  justify-between flex rounded-lg items-center text-sm px-1.5 py-2 text-muted-foreground cursor-pointer hover:bg-foreground/10 transition-colors"
          data-flash
          data-flash-action="click"
          data-flash-label="Search"
          onClick={toggleCommandPalette}
        >
          <div className='flex items-center gap-2'>
            <Search strokeWidth={2.5} className='size-5' />
            <span>Search</span>
          </div>
          <ShortcutHint bindingId="global:command-palette" />
        </div>
      </SidebarHeader>

      <SidebarContent>
        {pinnedPanes.length > 0 && (
          <div className="flex shrink-0 flex-col">
            <button
              type="button"
              onClick={() => setPinnedOpen(open => !open)}
              data-flash
              data-flash-action="click"
              data-flash-label="Pinned"
              className="flex w-full max-h-8 shrink-0 cursor-pointer items-center gap-1 px-3 text-sm text-muted-foreground hover:text-sidebar-foreground"
            >
              <span className="flex min-w-0 flex-1 items-center gap-1 text-left">
                <span className="truncate">Pinned</span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground/70">{pinnedPanes.length}</span>
            </button>
            <AnimatePresence initial={false}>
              {pinnedOpen && (
                <motion.div
                  className="min-h-0 flex flex-col overflow-hidden"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                >
                  <PinnedBody panes={pinnedPanes} projects={projects} />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
        <SidebarSections sections={sections} />
      </SidebarContent>

      <SidebarFooter className='flex-row justify-between items-center text-muted-foreground '>
        <SidebarMenuButton
          data-flash
          data-flash-label="Settings"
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
