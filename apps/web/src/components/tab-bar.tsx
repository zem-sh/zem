import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSensor, useSensors, PointerSensor } from '@dnd-kit/core'
import { cn } from '@/lib/utils'
import { useShallow } from 'zustand/react/shallow'
import { useLayoutStore, getActiveTab, getActivePanes, cycleFocusedPane, type Tab } from '@/store/layout-store'
import { layoutApi, tabApi } from '@/lib/api'
import { applyLayoutSnapshot } from '@/store/layout-store'
import { useCreateTab, useDeleteTab, cloneTab, savePreset } from '@/lib/queries'
import { Cancel01Icon, CheckIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, PlusIcon, SquareIcon } from '@hugeicons/core-free-icons'
import { TrafficLights } from './traffic-lights'
import { LAST_TAB_CONFIRM_KEY } from '@/lib/confirm-dialog'
import { revealInHorizontalStrip, scrollHorizontalStripOnWheel } from '@/lib/scroll-strip'
import { useDialogStore } from '@/store/dialog-store'
import { useContextMenuStore } from '@/store/context-menu-store'
import { useConnectionStore } from '@/store/connection-store'
import { useSettingsStore } from '@/store/settings-store'
import { TabbarActions } from './tabbar-actions'
import { CreateMenu } from './popover/create-menu'
import { useDesktopStore } from '@/store/desktop-store'
import { isTauri } from '@/lib/platform'
import {
  Icon,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  Sortable,
  SortableContent,
  SortableItem,
} from '@zem-sh/ui'
import { SidebarTrigger, useSidebar } from '@/components/sidebar'
import { isMinimized } from '@/types/tiling'
import { AgentPaneIcon, getPaneAgent } from '@/components/agent-icon'
import { paneRegistry, useRegisteredPanes } from '@zem-sh/pane'
import { paneAddonId, resolvePaneTitle } from '@/lib/pane-title'
import { paneDotColor } from '@/components/sidebar-session'

interface TabBarProps {
  sessionId: number
  tabs: Tab[]
  focusedTabId?: number | null
  mode: 'normal' | 'floating'
  hovered: boolean
  onHoverChange: (hovered: boolean) => void
}

function TabBarContent({ tabs, focusedTabId, sessionId }: {
  tabs: Tab[]
  focusedTabId?: number | null
  sessionId: number
}) {
  const selectTab = useLayoutStore(s => s.selectTab)
  const createTab = useCreateTab()
  const deleteTab = useDeleteTab()
  const canEdit = useConnectionStore(s => s.canEdit)
  const qc = useQueryClient()
  const [layoutEngines, setLayoutEngines] = useState<Array<{ id: string; name: string }>>([
    { id: 'tiling', name: 'Tiling' },
    { id: 'floating', name: 'Floating desktop' },
  ])
  useEffect(() => {
    layoutApi.engines().then(engines => {
      setLayoutEngines(engines.map(engine => ({ id: engine.id, name: engine.name })))
    }).catch(() => { })
  }, [])

  // Pane-cycle navigation (< >): mirror of Cmd+scroll. Track the focused
  // session's panes to disable the buttons at the ends.
  const focusedPaneId = useLayoutStore(s => s.focusedPaneId)
  // Compare by value: a new session object from an unrelated layout write must
  // not re-render the tab bar.
  const paneIds = useLayoutStore(useShallow(s => {
    const session = s.sessions[s.focusedWs]
    return session ? getActivePanes(session).filter(p => !isMinimized(p)).map(p => p.id) : []
  }))
  const curPaneIdx = paneIds.indexOf(focusedPaneId ?? -1)
  const canPrevPane = canEdit && curPaneIdx > 0
  const canNextPane = canEdit && curPaneIdx >= 0 && curPaneIdx < paneIds.length - 1

  // A minimized pane is out of the layout, so the tab bar is where it lives:
  // an icon with its status, restored by clicking it.
  const setPaneState = useLayoutStore(s => s.setPaneState)
  const focusPaneById = useLayoutStore(s => s.focusPaneById)
  useRegisteredPanes()
  const minimizedPanes = useLayoutStore(useShallow(s => {
    const tab = s.sessions[s.focusedWs] ? getActiveTab(s.sessions[s.focusedWs]!) : undefined
    return tab ? tab.panes.filter(isMinimized) : []
  }))

  const restorePane = (paneId: number) => {
    if (!canEdit) return
    // Bring the pane back, then focus it: it is the pane the user asked for.
    void setPaneState(paneId, { minimized: false }).then(() => focusPaneById(paneId))
  }
  const { sidebarSide, state, isMobile } = useSidebar()
  const trafficLightsVisible = useDesktopStore(s => s.state?.traffic_lights_visible ?? true)
  const reserveTrafficLightSpace = isMobile && isTauri() && trafficLightsVisible
  const showTrafficLights = !isMobile && trafficLightsVisible && (sidebarSide === 'right' || state === "collapsed")

  const [renamingId, setRenamingId] = useState<number | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  const showConfirm = useDialogStore(s => s.showConfirm)
  const showTextEdit = useDialogStore(s => s.showTextEdit)

  const focusedIndex = tabs.findIndex(tab => tab.id === focusedTabId)
  const focusedTab = tabs.find(tab => tab.id === focusedTabId) ?? tabs[0]

  useLayoutEffect(() => {
    const strip = stripRef.current
    revealInHorizontalStrip(strip, strip?.querySelector<HTMLElement>('[data-focused-tab]') ?? null)
  }, [sessionId, focusedTabId, tabs.length, focusedIndex])

  useEffect(() => {
    const strip = stripRef.current
    if (!strip) return

    // A vertical mouse wheel scrolls the strip sideways, like a trackpad.
    // Leave Cmd/Ctrl+wheel to the tiling layout's pane cycling.
    const onWheel = (event: WheelEvent) => {
      scrollHorizontalStripOnWheel(strip, event)
    }

    const observer = new ResizeObserver(() => {
      revealInHorizontalStrip(strip, strip.querySelector<HTMLElement>('[data-focused-tab]'))
    })
    observer.observe(strip)
    strip.addEventListener('wheel', onWheel, { passive: false })

    return () => {
      observer.disconnect()
      strip.removeEventListener('wheel', onWheel)
    }
  }, [])

  const showBarContextMenu = (e: React.MouseEvent) => {
    e.preventDefault()
    const floating = useSettingsStore.getState().tabBarMode === 'floating'
    useContextMenuStore.getState().show(e.clientX, e.clientY, [
      {
        type: 'item',
        label: floating ? 'Dock Tab Bar' : 'Float Tab Bar',
        onClick: () => useSettingsStore.getState().toggleTabBarMode(),
      },
    ])
  }

  const showTabContextMenu = (e: React.MouseEvent, tab: Tab) => {
    e.preventDefault()
    e.stopPropagation()
    if (!canEdit) return

    const items = [
      {
        type: 'item' as const,
        label: 'Rename',
        onClick: () => startRename(tab),
      },
      {
        type: 'item' as const,
        label: 'Duplicate Tab',
        onClick: () => cloneTab(tab.id).catch(() => { }),
      },
      {
        type: 'item' as const,
        label: 'Layout',
        children: layoutEngines.map(engine => {
          const current = engine.id === (tab.layoutType ?? 'tiling')
          return {
            type: 'item' as const,
            label: engine.name,
            icon: current
              ? <Icon icon={CheckIcon} size="md" className="text-primary shrink-0" />
              : <span className="size-3.5 shrink-0" />,
            onClick: () => {
              if (current) return
              tabApi.update(tab.id, undefined, undefined, undefined, undefined, engine.id)
                .then(() => layoutApi.get(tab.id))
                .then(applyLayoutSnapshot)
                .catch(() => { })
            },
          }
        }),
      },
      {
        type: 'item' as const,
        label: 'Save Tab as Preset…',
        onClick: async () => {
          const name = await showTextEdit({ title: 'Save tab as preset', defaultValue: tab.name })
          if (name) savePreset('tab', tab.id, name).catch(() => { })
        },
      },
      {
        type: 'item' as const,
        label: 'New Tab',
        binding: 'layout:new-tab',
        onClick: () => createTab.mutate({ sessionId, name: 'New Tab' }),
      },
      { type: 'separator' as const },
      {
        type: 'item' as const,
        label: 'Close Tab',
        binding: 'layout:close-tab',
        danger: true,
        onClick: async () => {
          const session = useLayoutStore.getState().sessions.find(w => w.id === sessionId)
          if (session && session.tabs.length === 1) {
            const confirmed = await showConfirm({
              title: 'Delete Session',
              message: `This will delete the session "${session.name}" and all its contents. Continue?`,
              confirmLabel: 'Delete',
              dontShowAgainKey: LAST_TAB_CONFIRM_KEY,
            })
            if (confirmed) deleteTab.mutate(tab.id)
          } else {
            deleteTab.mutate(tab.id)
          }
        },
      },
    ]

    useContextMenuStore.getState().show(e.clientX, e.clientY, items)
  }

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    })
  )

  const startRename = (tab: Tab) => {
    setRenamingId(tab.id)
    setRenameValue(tab.name)
    setTimeout(() => inputRef.current?.select(), 0)
  }

  const commitRename = () => {
    if (renamingId != null && renameValue.trim()) {
      tabApi.update(renamingId, renameValue.trim()).then(() => {
        qc.invalidateQueries({ queryKey: ['tabs', sessionId] })
      })
    }
    setRenamingId(null)
  }

  return (
    <div
      onContextMenu={showBarContextMenu}
      className={cn(
        'flex select-none items-center px-2.5 pt-2.5',
        // Mobile bar controls sit in one even row: every gap comes from one
        // gap step, no per-control margins.
        isMobile ? 'gap-2' : 'gap-1',
        // Reserve the native macOS traffic light area horizontally so the
        // sidebar button and tabs stay together on one row below it.
        isMobile && reserveTrafficLightSpace && 'pl-24',
      )}>
      {isMobile && <SidebarTrigger className="shrink-0" />}
      {showTrafficLights && (
        <TrafficLights />
      )}
      <div
        data-zem-drag-region
        className={cn(
          'flex min-w-0 flex-1 items-center justify-between',
          isMobile ? 'gap-2' : 'gap-1',
        )}>
        <div className={cn(
          'flex min-w-0 flex-1 items-center',
          isMobile ? 'gap-2' : 'gap-1',
        )}>
          {isMobile ? (
            // Mobile has no room for a tab strip next to the other controls:
            // one dropdown selects among the tabs and restores minimized panes.
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="outline"
                    aria-label="Tabs"
                    data-tab-item=""
                    className="h-9 min-w-0 flex-1 justify-between gap-2 rounded-lg border bg-pane px-2.5 text-sm font-normal"
                  />
                }
              >
                <span className="min-w-0 flex-1 truncate text-left">{focusedTab?.name ?? 'Tabs'}</span>
                <Icon icon={ChevronDownIcon} size="sm" className="shrink-0 text-muted-foreground" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" sideOffset={8} className="max-h-[60vh]">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Tabs</DropdownMenuLabel>
                  {tabs.map(tab => (
                    <DropdownMenuItem
                      key={tab.id}
                      onClick={() => { if (canEdit) selectTab(tab.id) }}
                    >
                      <span className="min-w-0 flex-1 truncate">{tab.name}</span>
                      {tab.id === focusedTabId && <Icon icon={CheckIcon} size="md" className="shrink-0" />}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            /* Desktop tabs scroll horizontally instead of forcing the bar wider
               than the viewport; the strip is the drag region. */
            <div
              ref={stripRef}
              className='min-w-0 overflow-x-auto overscroll-x-contain scrollbar-none'
            >
              <Sortable
                value={tabs}
                getItemValue={(t) => t.id}
                orientation="horizontal"
                sensors={sensors}
                onValueChange={(newTabs) => {
                  if (!canEdit) return
                  useLayoutStore.setState(s => ({
                    sessions: s.sessions.map(session =>
                      session.id === sessionId
                        ? { ...session, tabs: newTabs }
                        : session
                    ),
                  }))
                  Promise.all(
                    newTabs.map((tab, idx) => tabApi.update(tab.id, undefined, undefined, idx))
                  ).then(() => {
                    qc.invalidateQueries({ queryKey: ['tabs', sessionId] })
                  })
                }}
              >
                <SortableContent className="flex w-max items-center gap-2">
                  {tabs.map(tab => (
                    <SortableItem
                      key={tab.id}
                      value={tab.id}
                      asHandle
                      data-focused-tab={tab.id === focusedTabId ? '' : undefined}
                      className="relative group/tab data-dragging:z-50 data-dragging:opacity-100"
                    >
                      {renamingId === tab.id ? (
                        <div
                          data-tab-item=""
                          className={cn(
                            'h-8.5 px-2.5 text-start text-sm transition-colors bg-pane border rounded-lg',
                            isMobile ? 'w-40 max-w-[calc(65vw/var(--app-zoom))] pr-7' : 'w-52',
                          )}
                        >
                          <input
                            ref={inputRef}
                            value={renameValue}
                            aria-label={`Rename ${tab.name}`}
                            onChange={e => setRenameValue(e.target.value)}
                            onBlur={commitRename}
                            onKeyDown={e => {
                              if (e.key === 'Enter') commitRename()
                              if (e.key === 'Escape') setRenamingId(null)
                            }}
                            className="w-full bg-transparent outline-none"
                          />
                        </div>
                      ) : (
                        <button
                          onClick={(e) => { e.stopPropagation(); if (canEdit) selectTab(tab.id) }}
                          onContextMenu={(e) => showTabContextMenu(e, tab)}
                          data-flash
                          data-flash-action="click"
                          data-flash-label={tab.name}
                          data-tab-item=""
                          className={cn(
                            'h-9 px-2.5 text-start text-sm transition-colors bg-pane border rounded-lg',
                            isMobile ? 'w-40 max-w-[calc(65vw/var(--app-zoom))] pr-7' : 'w-52',
                            tab.id === focusedTabId
                              ? `text-foreground`
                              : 'text-muted-foreground hover:text-foreground opacity-75',
                          )}
                        >
                          <span
                            className="block truncate"
                            onDoubleClick={(e) => { e.stopPropagation(); if (canEdit) startRename(tab) }}
                          >
                            {tab.name}
                          </span>
                        </button>
                      )}
                      <button
                        onClick={async (e) => {
                          e.stopPropagation()
                          if (!canEdit) return
                          const session = useLayoutStore.getState().sessions.find(w => w.id === sessionId)
                          if (session && session.tabs.length === 1) {
                            const confirmed = await showConfirm({
                              title: 'Delete Session',
                              message: `This will delete the session "${session.name}" and all its contents. Continue?`,
                              confirmLabel: 'Delete',
                              dontShowAgainKey: LAST_TAB_CONFIRM_KEY,
                            })
                            if (confirmed) deleteTab.mutate(tab.id)
                          } else {
                            deleteTab.mutate(tab.id)
                          }
                        }}
                        data-flash
                        data-flash-action="click"
                        data-flash-label={`Close ${tab.name}`}
                        aria-label={`Close ${tab.name}`}
                        className={cn(
                          'absolute right-2 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-opacity hover:bg-accent/20 hover:text-destructive',
                          isMobile
                            ? 'opacity-100'
                            : 'opacity-0 group-hover/tab:opacity-100 pointer-coarse:opacity-100',
                        )}
                      >
                        <Icon icon={Cancel01Icon} size="md" />
                      </button>
                    </SortableItem>
                  ))}
                </SortableContent>
              </Sortable>
            </div>
          )}
          {/* Mobile has no room for the sidebar's create menu, so the tab
              bar's plus becomes it and the plain new-tab action moves into
              that menu. */}
          {isMobile ? (
            canEdit && (
              <CreateMenu
                size="icon-sm"
                variant="outline"
                tabItem
                className="shrink-0 rounded-full border bg-pane"
                icon={<Icon icon={PlusIcon} />}
              />
            )
          ) : (
            <Button
              onClick={(e) => {
                e.stopPropagation()
                if (!canEdit) return
                createTab.mutate({ sessionId, name: 'New Tab' })
              }}
              variant="ghost"
              size={"icon-sm"}
              aria-label="New tab"
              title="New tab"
              data-tab-item=""
              className="ml-1 text-muted-foreground shrink-0 rounded-full border-border bg-pane"
            >
              <Icon icon={PlusIcon} />
            </Button>
          )}
        </div>
        <div className={cn('flex shrink-0 items-center', isMobile && 'gap-2')}>
          {!isMobile && <TabbarActions />}
          {isMobile && minimizedPanes.length > 0 && (() => {
            const first = minimizedPanes[0]!
            const firstTitle = resolvePaneTitle(first)
            return (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="outline"
                      aria-label={`Minimized panes (${minimizedPanes.length})`}
                      data-tab-item=""
                      className='h-9 min-w-0 shrink gap-1.5 rounded-full border bg-pane px-2.5 text-xs font-normal text-muted-foreground'
                    />
                  }
                >
                  <span className='relative flex size-4 shrink-0 items-center justify-center'>
                    <span className='flex size-full items-center justify-center overflow-hidden text-sm leading-none'>
                      <AgentPaneIcon
                        icon={first.icon}
                        agent={getPaneAgent(first.extra)}
                        addonId={paneAddonId(first.kind)}
                        fallback={paneRegistry.getIcon(first.kind) ?? SquareIcon}
                        className='size-full'
                      />
                    </span>
                    {first.status && first.status !== 'idle' && (
                      <span className={cn('absolute -right-0.5 -bottom-0.5 size-1.5 rounded-full', paneDotColor(first.status))} />
                    )}
                  </span>
                  <span className='max-w-24 truncate'>{firstTitle}</span>
                  {minimizedPanes.length > 1 && (
                    <span className='text-[10px]'>+{minimizedPanes.length - 1}</span>
                  )}
                  <Icon icon={ChevronDownIcon} size="xs" className='shrink-0' />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" sideOffset={8} className="max-h-[60vh]">
                  {minimizedPanes.map(pane => {
                    const title = resolvePaneTitle(pane)
                    return (
                      <DropdownMenuItem
                        key={pane.id}
                        disabled={!canEdit}
                        onClick={() => restorePane(pane.id)}
                      >
                        <span className='relative flex size-4 shrink-0 items-center justify-center'>
                          <span className='flex size-full items-center justify-center overflow-hidden text-sm leading-none'>
                            <AgentPaneIcon
                              icon={pane.icon}
                              agent={getPaneAgent(pane.extra)}
                              addonId={paneAddonId(pane.kind)}
                              fallback={paneRegistry.getIcon(pane.kind) ?? SquareIcon}
                              className='size-full'
                            />
                          </span>
                          {pane.status && pane.status !== 'idle' && (
                            <span className={cn('absolute -right-0.5 -bottom-0.5 size-1.5 rounded-full', paneDotColor(pane.status))} />
                          )}
                        </span>
                        <span className='min-w-0 flex-1 truncate'>{title}</span>
                      </DropdownMenuItem>
                    )
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            )
          })()}
          {!isMobile && minimizedPanes.length > 0 && (
            <div className='ml-2 flex items-center gap-2' aria-label="Minimized panes">
              {minimizedPanes.map(pane => {
                const title = resolvePaneTitle(pane)
                return (
                  <button
                    key={pane.id}
                    type="button"
                    onClick={(e) => { e.stopPropagation(); restorePane(pane.id) }}
                    disabled={!canEdit}
                    title={`Restore ${title}`}
                    aria-label={`Restore ${title}`}
                    data-flash
                    data-flash-action="click"
                    data-flash-label={`Restore ${title}`}
                    data-tab-item=""
                    className='relative flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-pane border px-3 text-xs text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50'
                  >
                    {/* Every icon type lands in the same box at the same glyph
                        size: a nerd-font glyph takes the inherited font size,
                        an emoji pins its own, and an SVG sizes by its box. */}
                    <span className='relative flex size-4 shrink-0 items-center justify-center'>
                      <span className='flex size-full items-center justify-center overflow-hidden text-sm leading-none'>
                        <AgentPaneIcon
                          icon={pane.icon}
                          agent={getPaneAgent(pane.extra)}
                          addonId={paneAddonId(pane.kind)}
                          fallback={paneRegistry.getIcon(pane.kind) ?? SquareIcon}
                          className='size-full'
                        />
                      </span>
                      {pane.status && pane.status !== 'idle' && (
                        <span className={cn('absolute -right-0.5 -bottom-0.5 size-1.5 rounded-full', paneDotColor(pane.status))} />
                      )}
                    </span>
                    <span className='max-w-32 truncate'>{title}</span>
                  </button>
                )
              })}
            </div>
          )}

          <div data-tab-item="" className={cn('h-9 px-px flex items-center gap-2 rounded-full bg-pane border', !isMobile && 'ml-2')}>
            <Button
              onClick={(e) => { e.stopPropagation(); cycleFocusedPane(-1) }}
              title="Previous pane"
              disabled={!canPrevPane}
              variant="ghost"
              size="icon"
              className="rounded-full"
            >
              <Icon icon={ChevronLeftIcon} />
            </Button>
            <Button
              onClick={(e) => { e.stopPropagation(); cycleFocusedPane(1) }}
              title="Next pane"
              disabled={!canNextPane}
              variant="ghost"
              size="icon"
              className="rounded-full"
            >
              <Icon icon={ChevronRightIcon} />
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

// The tab bar renders names/icons and layout type per tab; pane geometry and
// focus changes rebuild the session's tab array without changing any of that,
// so compare the rendered fields instead of the array identity.
function sameTabHeaders(a: Tab[], b: Tab[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!
    const y = b[i]!
    if (x.id !== y.id || x.name !== y.name || x.layoutType !== y.layoutType) return false
  }
  return true
}

export const TabBar = memo(function TabBar({ sessionId, tabs, focusedTabId, mode, hovered, onHoverChange }: TabBarProps) {
  const { isMobile } = useSidebar()

  // Floating (hover-revealed) bars are a pointer-only affordance; phones and
  // touch tablets always get the docked bar.
  if (mode === 'normal' || isMobile) {
    return (
      <TabBarContent
        tabs={tabs}
        focusedTabId={focusedTabId}
        sessionId={sessionId}
      />
    )
  }

  return (
    <div
      className="absolute top-0 left-2.5 right-0 z-20"
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
    >
      <div
        className="transition-transform duration-200 ease-out pb-2.5"
        style={{ transform: hovered ? 'translateY(0)' : 'translateY(-100%)' }}
      >
        <TabBarContent
          tabs={tabs}
          focusedTabId={focusedTabId}
          sessionId={sessionId}
        />
      </div>
    </div>
  )
}, (a, b) => (
  a.sessionId === b.sessionId &&
  a.focusedTabId === b.focusedTabId &&
  a.mode === b.mode &&
  a.hovered === b.hovered &&
  sameTabHeaders(a.tabs, b.tabs)
))
