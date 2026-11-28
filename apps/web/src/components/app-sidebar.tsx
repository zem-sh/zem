import { useState, useCallback, useMemo, useEffect } from 'react'
import { Icon } from '@zem-sh/pane'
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
import { HugeiconsIcon } from '@hugeicons/react'
import { Search01Icon, Settings01Icon } from '@hugeicons/core-free-icons'
import { useSessionsTree, type TreeSession } from '@/lib/queries'
import { SessionsBody } from './sidebar-session'
import { SidebarSections, type SidebarSection } from './sidebar-sections'
import { CollectionBody, type CollectionPane } from './sidebar-collection'
import { PinnedBody } from './sidebar-pinned'
import { useDesktopStore } from '@/store/desktop-store'
import { ScrollFade } from './scroll-fade'
import { useLayoutStore } from '@/store/layout-store'
import { useContextMenuStore } from '@/store/context-menu-store'
import { addonApi } from '@/lib/api'
import { useQuery } from '@tanstack/react-query'
import { useCollectionStore } from '@/store/collection-store'
import { useConnectionStore } from '@/store/connection-store'
import { CreateMenu, NotificationPopover, ServersMenu } from './popover'
import { SidebarServers } from './sidebar-servers'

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

export function AppSidebar() {
  const { sidebarMode, sidebarSide, setSidebarSide, isMobile } = useSidebar()
  const trafficLightsVisible = useDesktopStore(s => s.state?.traffic_lights_visible ?? true)
  const setSettingsOpen = useSettingsStore(s => s.setSettingsOpen)
  const setSettingsTab = useSettingsStore(s => s.setSettingsTab)
  const toggleCommandPalette = useCommandPaletteStore(s => s.toggleOpen)

  const { tree: sessions } = useSessionsTree()

  const collections = useCollectionStore(s => s.collections)
  const loadCollections = useCollectionStore(s => s.load)

  useEffect(() => {
    loadCollections()
  }, [loadCollections])

  useEffect(() => {
    const handler = () => {
      loadCollections()
    }
    window.addEventListener('collections_changed', handler)
    return () => window.removeEventListener('collections_changed', handler)
  }, [loadCollections])

  const collectionGroups = useMemo(() => {
    return collections
      .filter(c => c.enabled)
      .map(c => ({ id: c.id, name: c.name }))
  }, [collections])

  const { collectionPanes, groupsWithItems } = useMemo(() => {
    const panesMap = new Map<string, Array<CollectionPane>>()
    const hasItems = new Set<string>()
    for (const session of sessions) {
      for (const tab of session.tabs) {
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
  }, [sessions])

  const readStoredIds = (key: string): Set<string> => {
    try {
      const raw = localStorage.getItem(key)
      return raw ? new Set(JSON.parse(raw) as string[]) : new Set()
    } catch {
      return new Set()
    }
  }
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => readStoredIds('zem:sidebar-collapsed-collections'))
  const [userExpandedEmpty, setUserExpandedEmpty] = useState<Set<string>>(() => readStoredIds('zem:sidebar-expanded-empty-collections'))

  useEffect(() => {
    localStorage.setItem('zem:sidebar-collapsed-collections', JSON.stringify([...collapsedIds]))
  }, [collapsedIds])
  useEffect(() => {
    localStorage.setItem('zem:sidebar-expanded-empty-collections', JSON.stringify([...userExpandedEmpty]))
  }, [userExpandedEmpty])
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
    const col = collectionGroups[groupIdx]
    if (col && collapsedIds.has(col.id)) return true
    if (col && !groupsWithItems.has(col.id) && !userExpandedEmpty.has(col.id)) return true
    return false
  }

  const toggleCollection = (groupIdx: number, open: boolean) => {
    const col = collectionGroups[groupIdx]
    if (!col) return
    const key = col.id
    if (!groupsWithItems.has(key)) {
      setUserExpandedEmpty(prev => {
        const next = new Set(prev)
        open ? next.add(key) : next.delete(key)
        return next
      })
    }
    setCollapsedIds(prev => {
      const next = new Set(prev)
      open ? next.delete(key) : next.add(key)
      return next
    })
  }

  const pinnedPanes = useMemo(() => {
    const panes: Array<{ id: number; title: string; kind: string; icon: string | null; cwd: string | null; status: string; collections: string[]; sessionId: number; sessionName: string }> = []
    for (const session of sessions) {
      for (const tab of session.tabs) {
        for (const tile of tab.tiles) {
          for (const pane of tile.panes) {
            if (pane.pinned) {
              panes.push({ ...pane, sessionId: session.id, sessionName: session.name })
            }
          }
        }
      }
    }
    return panes
  }, [sessions])

  const sections = useMemo<SidebarSection[]>(() => {
    const list: SidebarSection[] = []

    collectionGroups.forEach((col, idx) => {
      const groupIdx = idx
      const panes = collectionPanes.get(col.id) ?? []
      const open = !isCollectionCollapsed(groupIdx)
      list.push({
        id: col.id,
        collapsible: true,
        open,
        onToggle: () => toggleCollection(groupIdx, !open),
        label: <span className="truncate">{col.name}</span>,
        trailing: (
          <span className="shrink-0 text-xs text-muted-foreground/70">{panes.length}</span>
        ),
        body: (
          <CollectionBody
            collection={col}
            panes={panes as CollectionPane[]}
            sessions={sessions}
            isEmpty={!groupsWithItems.has(col.id)}
          />
        ),
      })
    })
    return list
  }, [sessions, collectionGroups, collectionPanes, groupsWithItems, collapsedIds, userExpandedEmpty])

  return (
    <Sidebar side={sidebarSide} collapsible={isMobile || sidebarMode === 'floating' ? 'floating' : 'none'} onContextMenu={handleContextMenu}>
      <SidebarHeader>
        <div data-tauri-drag-region className='flex  p-1.25  justify-between'>
          <div className='flex items-center  gap-2.5'>
            {sidebarSide === 'left' && trafficLightsVisible && !isMobile && <TrafficLights />}
            {sidebarSide === 'left' ? (!isMobile && <SidebarTrigger />) : (
              <>
                <NotificationPopover />
                {!isMobile && <CreateMenu />}
              </>
            )}
          </div>
          <div className='flex items-center'>
            {sidebarSide === 'left' ? (
              <>
                {!isMobile && <CreateMenu />}
                <NotificationPopover />
              </>
            ) : (!isMobile && <SidebarTrigger />)}
          </div>
        </div>


        <div
          className="bg-foreground/5 mx-2  justify-between flex rounded-lg items-center text-sm p-2.5 text-muted-foreground cursor-pointer hover:bg-foreground/10 transition-colors"
          data-flash
          data-flash-action="click"
          data-flash-label="Search"
          onClick={toggleCommandPalette}
        >
          <div className='flex items-center gap-2'>
            <Icon icon={Search01Icon} strokeWidth={2.5} />
            <span>Search</span>
          </div>
          <ShortcutHint bindingId="global:command-palette" />
        </div>
      </SidebarHeader>

      <SidebarContent>
        <PinnedBody panes={pinnedPanes} sessions={sessions} />
        <SidebarServers />
        <SidebarSections sections={sections} />
      </SidebarContent>

      <SidebarFooter className='flex-row justify-between items-center text-muted-foreground '>
        <SidebarMenuButton
          data-flash
          data-flash-label="Settings"
          onClick={() => { setSettingsOpen(true); setSettingsTab('general') }}
        >
          <HugeiconsIcon icon={Settings01Icon} strokeWidth={2.5} className='size-4' />
          <span>Settings</span>
        </SidebarMenuButton>
        <ServersMenu />
      </SidebarFooter>
    </Sidebar>
  )
}
