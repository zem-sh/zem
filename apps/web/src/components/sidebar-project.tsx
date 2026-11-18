import { useState, useEffect, useMemo, useRef } from 'react'
import { motion } from 'motion/react'
import { LoaderCircle } from 'lucide-react'
import { useSensor, useSensors, PointerSensor } from '@dnd-kit/core'
import {
  SidebarGroup,
  SidebarGroupLabel,
  useSidebar,
} from "@/components/ui/sidebar"
import { Accordion } from "./accordion"
import { paneRegistry, useRegisteredPanes } from "@zem-sh/pane"
import { useLayoutStore } from "@/store/layout-store"
import type { TreeProject } from "@/lib/queries"
import { cn } from '@/lib/utils'
import { ScrollFade } from "./scroll-fade"
import { Button } from '@/components/ui/button'
import { FolderOne, X, FolderOneSolid, Square, DotsSolid, ChevronRight, PinSolid, Plus } from '@mynaui/icons-react'
import { useProjectsTree, createProject, deleteProject, deletePane, updateProject, updateTab, updatePane, clonePane, cloneProject, savePreset, togglePanePinned, movePaneToTab } from '@/lib/queries'
import { renderIconOrEmoji } from '@/lib/pane-icons'
import { resolvePaneTitle } from '@/lib/pane-title'
import { AgentPaneIcon, getPaneAgent, type AgentInfo } from './agent-icon'
import { IconPicker } from '@/components/ui/icon-picker'
import { ProjectSettingsDialog } from '@/components/dialog'
import { CreateProjectDialog } from '@/components/dialog/create-project-dialog'
import { useDialogStore } from '@/store/dialog-store'
import { useContextMenuStore, type ContextMenuEntry } from '@/store/context-menu-store'
import { createCollectionsMenuEntry } from './pane-collections-menu'
import { Sortable, SortableContent, SortableItem } from './ui/sortable'

function paneStatusColor(status: string) {
  switch (status) {
    case 'running': return 'text-green-500'
    // Agent waiting for user input (permission prompt, etc.).
    case 'blocked': return 'text-amber-500'
    // Completed work that has not been checked yet.
    case 'done': return 'text-violet-500'
    case 'success': return 'text-blue-500'
    case 'error': return 'text-red-500'
    default: return 'text-muted-foreground/40'
  }
}

/**
 * Compact subtext for panes running a coding agent: the agent's last
 * error/question text only. The agent name is not repeated here — the pane's
 * own title already carries it (the terminal addon drives the temp name) and
 * the status text (right side of the row) is the single status display. Empty
 * when there is no message to surface. Rendered inside the sidebar pane items
 * (project list + collection groups).
 */
export function AgentStatusLine({ agent }: { agent: AgentInfo }) {
  if (!agent.message) return null
  return (
    <div className="mt-0.5 flex min-w-0 items-center pl-6 text-[10px] leading-none">
      <span className="truncate text-muted-foreground/50" title={agent.message}>
        {agent.message}
      </span>
    </div>
  )
}

function paneDotColor(status: string) {
  switch (status) {
    case 'running': return 'bg-green-500'
    case 'working': return 'bg-yellow-400'
    case 'blocked': return 'bg-amber-500'
    case 'done': return 'bg-violet-500'
    case 'success': return 'bg-blue-500'
    case 'error': return 'bg-red-500'
    default: return 'bg-muted-foreground/40'
  }
}

export function PaneItem({
  pane,
  isFocused,
  isHovered,
  onHover,
  showProjectName,
  projectName,
  onFocusPane,
  onContextMenu,
  onClose,
}: {
  pane: { id: number; title: string; kind: string; icon: string | null; cwd: string | null; status: string; collections: string[]; pinned?: boolean; extra?: Record<string, unknown> }
  isFocused: boolean
  isHovered: boolean
  onHover: (hovered: boolean) => void
  showProjectName?: boolean
  projectName?: string
  onFocusPane: () => void
  onContextMenu?: (e: React.MouseEvent) => void
  /** Close (delete) this pane. Absent when the pane has no close affordance. */
  onClose?: () => void
}) {
  // The title comes fully resolved from the server (resolved_name); the pane
  // kind is the only fallback. Live changes arrive via `pane_updated` refetch.
  // Subscribe so a pane registered after boot resolves its fallback title.
  useRegisteredPanes()
  const title = resolvePaneTitle(pane)
  const agent = getPaneAgent(pane.extra)
  return (
    <div
      data-pane-id={pane.id}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      className="relative  mb-2"
    >
      {isHovered && (
        <motion.div
          layoutId="pane-hover-indicator"
          className="absolute inset-0 my-px rounded-lg bg-secondary/15"
          transition={{ type: "spring", stiffness: 500, damping: 35 }}
        />
      )}
      <div
        onClick={onFocusPane}
        onContextMenu={onContextMenu}
        data-flash
        data-flash-action="click"
        data-flash-label={title}
        className={cn(
          'group/pane relative z-10 p-3 flex rounded-lg items-center justify-between gap-2 cursor-pointer transition-all duration-200',
          isFocused ? 'text-foreground bg-secondary/30' : 'text-muted-foreground'
        )}
      >
        <div className='relative z-10 flex min-w-0 flex-1 flex-col'>
          <div className='flex items-center gap-2 min-w-0'>
            <IconPicker
              value={pane.icon}
              onSelect={(iconValue) => updatePane(pane.id, { icon: iconValue ?? undefined }).catch(() => { })}
            >
              <div className='size-4 shrink-0 hover:bg-secondary rounded cursor-pointer'>
                <AgentPaneIcon icon={pane.icon} agent={agent} fallback={Square} className='size-4' />
              </div>
            </IconPicker>
            <span className="truncate">{title}</span>
            {pane.pinned && (
              <PinSolid className="size-3 shrink-0 text-muted-foreground/50" />
            )}
            {showProjectName && projectName && (
              <span className='text-muted-foreground text-xs shrink-0'>({projectName})</span>
            )}
          </div>
          {agent && <AgentStatusLine agent={agent} />}
        </div>
        <div className='relative z-10 flex items-center gap-1.5 px-1 h-full shrink-0 group-hover/pane:opacity-0'>
          {pane.status === 'working' ? (
            <LoaderCircle className="size-3 shrink-0 animate-spin text-yellow-400" />
          ) : (
            <span className={cn('size-1.5 rounded-full shrink-0 relative top-px', paneDotColor(pane.status))} />
          )}
          {(pane.status === 'blocked' || pane.status === 'done') &&
            <span className={cn(
              'text-xs leading-none',
              paneStatusColor(pane.status)
            )}>{pane.status}</span>
          }
        </div>
        {onClose && (
          <button
            onClick={e => {
              e.stopPropagation()
              onClose()
            }}
            title="Close pane"
            aria-label="Close pane"
            className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 scale-95 group-hover/pane:opacity-100 group-hover/pane:scale-100 group-hover/pane:animate-in group-hover/pane:fade-in group-hover/pane:zoom-in-95 pointer-coarse:opacity-100 pointer-coarse:scale-100 p-0.5 rounded hover:text-foreground text-muted-foreground transition-none"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
    </div>
  )
}

function showProjectContextMenu(
  e: React.MouseEvent,
  wsIdx: number,
) {
  e.preventDefault()
  e.stopPropagation()

  const s = useLayoutStore.getState()
  const project = s.projects[wsIdx]
  if (!project) return

  const items = [
    { type: 'item' as const, label: 'New Project', onClick: () => createProject(`untitled ${s.projects.length + 1}`).catch(() => { }) },
    { type: 'separator' as const },
    {
      type: 'item' as const, label: 'Rename Project', onClick: () => {
        const event = new CustomEvent('project:start-rename', { detail: { wsIdx, wsId: project.id, wsName: project.name } })
        window.dispatchEvent(event)
      }
    },
    { type: 'item' as const, label: 'Focus', onClick: () => s.selectProject(wsIdx) },
    {
      type: 'item' as const, label: 'Duplicate', onClick: () => cloneProject(project.id).catch(() => { }),
    },
    {
      type: 'item' as const, label: 'Save as Preset…', onClick: async () => {
        const name = await useDialogStore.getState().showTextEdit({ title: 'Save project as preset', defaultValue: project.name })
        if (name) savePreset('project', project.id, name).catch(() => { })
      },
    },
    {
      type: 'item' as const, label: 'Settings', onClick: () => {
        const event = new CustomEvent('project:open-settings', { detail: { wsId: project.id, wsName: project.name } })
        window.dispatchEvent(event)
      }
    },
    { type: 'separator' as const },
    { type: 'item' as const, label: 'Close Project', danger: true, onClick: () => deleteProject(project.id).catch(() => { }) },
  ]

  useContextMenuStore.getState().show(e.clientX, e.clientY, items)
}

function showPaneContextMenu(
  e: React.MouseEvent,
  wsIdx: number,
  paneId: number,
  paneKind: string,
  treeWs: TreeProject | undefined,
  _tileId: number,
) {
  e.preventDefault()
  e.stopPropagation()

  const s = useLayoutStore.getState()
  const project = s.projects[wsIdx]
  if (!project) return

  const allPanes = paneRegistry.getAll()

  const newPaneChildren = allPanes.map(p => ({
    type: 'item' as const,
    label: p.title,
    description: p.description,
    onClick: () => {
      window.dispatchEvent(new CustomEvent('pane:new-tile', { detail: { kind: p.id } }))
    },
  }))

  const splitDownChildren = allPanes.map(p => ({
    type: 'item' as const,
    label: p.title,
    description: p.description,
    onClick: () => {
      useLayoutStore.getState().focusPaneById(paneId)
      window.dispatchEvent(new CustomEvent('pane:split-down', { detail: { kind: p.id } }))
    },
  }))

  const newPaneRightChildren = allPanes.map(p => ({
    type: 'item' as const,
    label: p.title,
    description: p.description,
    onClick: () => {
      useLayoutStore.getState().focusPaneById(paneId)
      window.dispatchEvent(new CustomEvent('pane:new-tile-right', { detail: { kind: p.id } }))
    },
  }))

  const paneDescriptor = paneRegistry.get(paneKind)
  const paneActions = paneDescriptor?.contextMenuActions?.(paneId) ?? []

  const collectionsEntry = createCollectionsMenuEntry(paneId)

  const currentTab = treeWs?.tabs.find(t =>
    t.tiles.some(tile => tile.panes.some(p => p.id === paneId))
  )
  const otherTabs = (treeWs?.tabs ?? []).filter(t => t.id !== currentTab?.id)

  const items: ContextMenuEntry[] = [
    ...(paneActions.length > 0
      ? [
        ...paneActions.map(a => ({
          type: 'item' as const,
          label: a.label,
          onClick: a.action,
        })),
        { type: 'separator' as const },
      ]
      : []),
    {
      type: 'item' as const, label: 'Rename', onClick: () => {
        const focusedTab = treeWs?.tabs.find(t => t.id === treeWs.focusedTabId) ?? treeWs?.tabs[0]
        const pane = focusedTab?.tiles.flatMap(t => t.panes).find(p => p.id === paneId)
        if (pane) {
          const event = new CustomEvent('pane:start-rename', { detail: { paneId, paneTitle: resolvePaneTitle(pane) } })
          window.dispatchEvent(event)
        }
      }
    },
    ...(collectionsEntry ? [collectionsEntry] : []),
    {
      type: 'item' as const, label: 'Duplicate', onClick: () => clonePane(paneId).catch(() => { }),
    },
    {
      type: 'item' as const, label: 'Pin to Sidebar', onClick: () => togglePanePinned(paneId, true).catch(() => { }),
    },
    {
      type: 'item' as const, label: 'Save as Preset…', onClick: async () => {
        const focusedTab = treeWs?.tabs.find(t => t.id === treeWs.focusedTabId) ?? treeWs?.tabs[0]
        const pane = focusedTab?.tiles.flatMap(t => t.panes).find(p => p.id === paneId)
        const currentName = pane ? resolvePaneTitle(pane) : 'pane'
        const name = await useDialogStore.getState().showTextEdit({ title: 'Save pane as preset', defaultValue: currentName })
        if (name) savePreset('pane', paneId, name).catch(() => { })
      },
    },
    { type: 'item' as const, label: 'New Pane', children: newPaneChildren },
    { type: 'item' as const, label: 'New Pane to the Right', children: newPaneRightChildren },
    { type: 'item' as const, label: 'Split Down', children: splitDownChildren },
    ...(otherTabs.length > 0
      ? [{
        type: 'item' as const,
        label: 'Move to Tab',
        children: otherTabs.map(t => ({
          type: 'item' as const,
          label: t.name,
          onClick: () => movePaneToTab(paneId, t.id).catch(() => { }),
        })),
      }]
      : []),
    { type: 'separator' as const },
    { type: 'item' as const, label: 'Close Pane', danger: true, onClick: () => deletePane(paneId).catch(() => { }) },
  ]

  useContextMenuStore.getState().show(e.clientX, e.clientY, items)
}

function ProjectItem({
  project,
  origIdx,
  isFocused,
  forcedOpen,
  focusedPaneId,
  hoveredPaneId,
  onHoverPane,
  onSelectProject,
  onFocusPane,
  onProjectContextMenu,
  onPaneContextMenu,
  onOpenSettings,
}: {
  project: TreeProject
  origIdx: number
  isFocused: boolean
  /** The project holds the active pane, so it stays expanded. */
  forcedOpen: boolean
  focusedPaneId: number | null
  hoveredPaneId: number | null
  onHoverPane: (paneId: number | null) => void
  onSelectProject: (i: number) => void
  onFocusPane: (paneId: number) => void
  onProjectContextMenu: (e: React.MouseEvent, wsIdx: number) => void
  onPaneContextMenu: (e: React.MouseEvent, wsIdx: number, paneId: number, paneKind: string, tileId: number) => void
  onOpenSettings: (wsId: number, wsName: string) => void
}) {
  const [collapseOpen, setCollapseOpen] = useState(isFocused)
  const [sectionHeight, setSectionHeight] = useState(() => {
    const value = localStorage.getItem(`zem:sidebar-project-height:${project.id}`)
    const stored = value === null ? NaN : Number(value)
    return Number.isFinite(stored) && stored >= 0 ? stored : 280
  })
  const resizeStart = useRef<{ y: number; height: number; pointerId: number } | null>(null)
  const paneListRef = useRef<HTMLDivElement>(null)
  // The project containing the active pane is always expanded, so the sidebar
  // never hides where the user is currently working. Collapsing it is ignored
  // while it stays active.
  const open = forcedOpen || collapseOpen

  useEffect(() => {
    if (!open || focusedPaneId == null) return
    const list = paneListRef.current?.querySelector<HTMLElement>('[data-project-pane-list]')
    if (!list) return
    let frame = 0
    let cleanupObserver = () => {}
    const scrollFocusedPane = () => {
      const pane = list.querySelector<HTMLElement>(`[data-pane-id="${focusedPaneId}"]`)
      if (!pane) return false
      const listRect = list.getBoundingClientRect()
      const paneRect = pane.getBoundingClientRect()
      const fadeInset = 36
      if (paneRect.top < listRect.top + fadeInset) {
        list.scrollTop += paneRect.top - listRect.top - fadeInset
      } else if (paneRect.bottom > listRect.bottom - fadeInset) {
        list.scrollTop += paneRect.bottom - listRect.bottom + fadeInset
      }
      return true
    }
    frame = requestAnimationFrame(() => {
      if (scrollFocusedPane()) return
      const observer = new MutationObserver(() => {
        if (scrollFocusedPane()) observer.disconnect()
      })
      observer.observe(list, { childList: true, subtree: true })
      if (scrollFocusedPane()) observer.disconnect()
      cleanupObserver = () => observer.disconnect()
    })
    return () => {
      cancelAnimationFrame(frame)
      cleanupObserver()
    }
  }, [focusedPaneId, open])

  return (
    <SortableItem value={project.id} asHandle className="data-dragging:z-50 data-dragging:opacity-100">
      <div
        className={cn(
          "relative group/project rounded-lg m-2 px-2 ",
          isFocused && 'text-sidebar-accent-foreground',
          !project.color && 'bg-foreground/5'
        )}
        style={
          project.color && project.color !== 'transparent'
            ? { backgroundColor: project.color }
            : undefined
        }
        onContextMenu={e => onProjectContextMenu(e, origIdx)}
      >
        <Accordion
          title={
            <div className='relative  justify-between w-full flex items-center text-foreground  min-w-0'>
              <div className='flex items-center gap-2 '>
                <IconPicker
                  value={project.icon}
                  onSelect={(iconValue) => updateProject(project.id, undefined, undefined, iconValue ?? undefined).catch(() => { })}
                >
                  <span
                    className='text-muted-foreground hover:bg-secondary rounded size-4 shrink-0 cursor-pointer flex items-center justify-center'
                  >
                    {renderIconOrEmoji(project.icon, open ? FolderOne : FolderOneSolid)}
                  </span>
                </IconPicker>
                <span
                  className="truncate min-w-0 flex-1 cursor-pointer"
                  data-flash
                  data-flash-action="click"
                  data-flash-label={project.name}
                  onClick={(e) => {
                    e.stopPropagation()
                    onSelectProject(origIdx)
                  }}
                >{project.name}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    setCollapseOpen(!collapseOpen)
                  }}
                  data-flash
                  data-flash-action="click"
                  data-flash-label={open ? `Collapse ${project.name}` : `Expand ${project.name}`}
                  className='text-muted-foreground hover:bg-secondary rounded p-0.5 cursor-pointer shrink-0'
                >
                  <ChevronRight
                    className={cn('size-4 transition-transform duration-200', open && 'rotate-90')}
                  />
                </button>
              </div>
              <div>
                <button
                  onClick={e => {
                    e.stopPropagation()
                    onOpenSettings(project.id, project.name)
                  }}
                  data-flash
                  data-flash-action="click"
                  data-flash-label={`Settings: ${project.name}`}
                  className="opacity-0 mt-px scale-95 group-hover/project:opacity-100 group-hover/project:scale-100 group-hover/project:animate-in group-hover/project:fade-in group-hover/project:zoom-in-95 pointer-coarse:opacity-100 pointer-coarse:scale-100 p-1 rounded hover:text-foreground text-muted-foreground"
                >
                  <DotsSolid className="size-7" />
                </button>
              </div>
            </div>
          }
          open={open}
          onOpenChange={setCollapseOpen}
        >
          {(() => {
            const focusedTab = project.tabs.find(t => t.id === project.focusedTabId) ?? project.tabs[0]
            if (!focusedTab) return null
            return (
              <div ref={paneListRef} className="relative">
                <ScrollFade
                  data-project-pane-list
                  className="overscroll-contain"
                  style={{ maxHeight: `min(${sectionHeight}px, calc(70vh / var(--app-zoom)))` }}
                >
                  {focusedTab.tiles.length < 1 && <div className='text-center text-muted-foreground p-2 mb-4'> no panes</div>}
                  {focusedTab.tiles.flatMap((tile) =>
                    tile.panes.map((pane) => (
                      <PaneItem
                        key={pane.id}
                        pane={pane}
                        isFocused={focusedPaneId === pane.id}
                        isHovered={hoveredPaneId === pane.id}
                        onHover={(hovered) => onHoverPane(hovered ? pane.id : null)}
                        onFocusPane={() => onFocusPane(pane.id)}
                        onContextMenu={e => onPaneContextMenu(e, origIdx, pane.id, pane.kind, tile.id)}
                        onClose={() => deletePane(pane.id).catch(() => { })}
                      />
                    ))
                  )}
                </ScrollFade>
              </div>
            )
          })()}
        </Accordion>
        {open && <div
          role="separator"
          aria-label={`Resize ${project.name} section`}
          aria-orientation="horizontal"
          title="Drag to resize project section"
          className="flex h-2 cursor-row-resize touch-none items-center justify-center opacity-0 transition-opacity group-hover/project:opacity-100"
          onPointerDown={e => {
            e.preventDefault()
            e.stopPropagation()
            const paneList = e.currentTarget.parentElement?.querySelector<HTMLElement>('[data-project-pane-list]')
            resizeStart.current = {
              y: e.clientY,
              height: paneList?.clientHeight ?? sectionHeight,
              pointerId: e.pointerId,
            }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={e => {
            const start = resizeStart.current
            if (!start || start.pointerId !== e.pointerId) return
            const next = Math.max(0, Math.min(window.innerHeight * 0.7, start.height + e.clientY - start.y))
            setSectionHeight(next)
            localStorage.setItem(`zem:sidebar-project-height:${project.id}`, String(next))
          }}
          onPointerUp={e => {
            if (!resizeStart.current || resizeStart.current.pointerId !== e.pointerId) return
            resizeStart.current = null
            e.currentTarget.releasePointerCapture(e.pointerId)
          }}
          onPointerCancel={() => { resizeStart.current = null }}
        >
          <span className="h-0.5 w-8 rounded-full bg-border/60 transition-colors group-hover/project:bg-sidebar-foreground/50" />
        </div>}
      </div>
    </SortableItem>
  )
}

export function SidebarProject({
  className,
  style,
}: {
  className?: string
  style?: React.CSSProperties
}) {
  const { tree: projects } = useProjectsTree()
  const { focusedWs, focusedPaneId, selectProject, focusPaneById, projects: tilingProjects } = useLayoutStore()
  const { isMobile, setOpen } = useSidebar()

  const [wsOrder, setWsOrder] = useState<number[]>([])
  const [hoveredPaneId, setHoveredPaneId] = useState<number | null>(null)

  const [settingsDialog, setSettingsDialog] = useState<{
    open: boolean
    wsId: number
    wsName: string
  }>({ open: false, wsId: 0, wsName: '' })

  const [createDialogOpen, setCreateDialogOpen] = useState(false)

  const showTextEdit = useDialogStore(s => s.showTextEdit)

  useEffect(() => {
    if (projects.length > 0) {
      setWsOrder(prev => {
        const currentIds = projects.map((project: TreeProject) => project.id)
        if (prev.length === 0) return currentIds
        const filtered = prev.filter(id => currentIds.includes(id))
        const newOnes = currentIds.filter((id: number) => !filtered.includes(id))
        if (newOnes.length === 0 && filtered.length === currentIds.length) return prev
        return [...filtered, ...newOnes]
      })
    }
  }, [projects])

  const orderedProjects = wsOrder.length > 0
    ? wsOrder
      .map((id: number) => projects.find((project: TreeProject) => project.id === id))
      .filter(Boolean) as typeof projects
    : projects

  // The project that owns the active pane stays expanded in the sidebar.
  const activeProjectId = useMemo(() => {
    if (focusedPaneId != null) {
      const holder = tilingProjects.find(p =>
        p.tabs.some(t => t.panes.some(pane => pane.id === focusedPaneId))
      )
      if (holder) return holder.id
    }
    return tilingProjects[focusedWs]?.id ?? null
  }, [tilingProjects, focusedPaneId, focusedWs])


  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail?.wsId != null) {
        setSettingsDialog({ open: true, wsId: detail.wsId, wsName: detail.wsName })
      }
    }
    window.addEventListener('project:open-settings', handler)
    return () => window.removeEventListener('project:open-settings', handler)
  }, [])

  useEffect(() => {
    const handler = async (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail?.wsId != null && detail?.wsName != null) {
        const newName = await showTextEdit({ defaultValue: detail.wsName, confirmLabel: 'Rename' })
        if (newName && newName !== detail.wsName) {
          updateProject(detail.wsId, newName).catch(() => { })
        }
      }
    }
    window.addEventListener('project:start-rename', handler)
    return () => window.removeEventListener('project:start-rename', handler)
  }, [showTextEdit])

  useEffect(() => {
    const handler = async (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail?.tabId != null && detail?.tabName != null) {
        const newName = await showTextEdit({ defaultValue: detail.tabName, confirmLabel: 'Rename' })
        if (newName && newName !== detail.tabName) {
          updateTab(detail.tabId, newName).catch(() => { })
        }
      }
    }
    window.addEventListener('tab:start-rename', handler)
    return () => window.removeEventListener('tab:start-rename', handler)
  }, [showTextEdit])

  useEffect(() => {
    const handler = async (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail?.paneId != null && detail?.paneTitle != null) {
        const newName = await showTextEdit({ defaultValue: detail.paneTitle, confirmLabel: 'Rename' })
        if (newName && newName !== detail.paneTitle) {
          updatePane(detail.paneId, { name: newName }).catch(() => { })
        }
      }
    }
    window.addEventListener('pane:start-rename', handler)
    return () => window.removeEventListener('pane:start-rename', handler)
  }, [showTextEdit])

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    })
  )

  return (
    <>
      <SidebarGroup className={cn("min-h-0 p-0 overflow-hidden text-sm t-resize", className)} style={style}>
        <SidebarGroupLabel className='-mb-2' items={projects.length || undefined}>projects</SidebarGroupLabel>
        {projects.length === 0 ? (
          <div className="flex flex-col items-center gap-4 px-4 py-10 text-center">
            <p className="text-xs text-muted-foreground">No projects yet</p>
            <Button variant="outline" size="sm" onClick={() => setCreateDialogOpen(true)}>
              <Plus className="size-3.5" />
              New Project
            </Button>
          </div>
        ) : (
          <ScrollFade>
            <Sortable
              value={wsOrder}
              orientation="vertical"
              sensors={sensors}
              onValueChange={setWsOrder}
            >
              <SortableContent>
                {orderedProjects.map((treeProject: TreeProject) => {
                  const origIdx = projects.findIndex((p: TreeProject) => p.id === treeProject.id)
                  const tilingProject = tilingProjects.find(tw => tw.id === treeProject.id)
                  const focusedTabId = tilingProject?.focusedTabId ?? treeProject.focusedTabId
                  return (
                    <ProjectItem
                      key={treeProject.id}
                      project={{ ...treeProject, focusedTabId }}
                      origIdx={origIdx}
                      isFocused={origIdx === focusedWs}
                      forcedOpen={treeProject.id === activeProjectId}
                      focusedPaneId={focusedPaneId}
                      hoveredPaneId={hoveredPaneId}
                      onHoverPane={setHoveredPaneId}
                      onSelectProject={(i) => {
                        selectProject(i)
                        if (isMobile) setOpen(false)
                      }}
                      onFocusPane={(paneId) => {
                        focusPaneById(paneId)
                        if (isMobile) setOpen(false)
                      }}
                      onProjectContextMenu={(e, wsIdx) => {
                        showProjectContextMenu(e, wsIdx)
                      }}
                      onPaneContextMenu={(e, wsIdx, paneId, paneKind, tileId) => {
                        const treeWs = projects[wsIdx]
                        showPaneContextMenu(e, wsIdx, paneId, paneKind, treeWs, tileId)
                      }}
                      onOpenSettings={(wsId, wsName) => {
                        setSettingsDialog({ open: true, wsId, wsName })
                      }}
                    />
                  )
                })}
              </SortableContent>
            </Sortable>
          </ScrollFade>
        )}
      </SidebarGroup>
      <CreateProjectDialog
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        defaultName={`Untitled ${projects.length + 1}`}
      />
      <ProjectSettingsDialog
        open={settingsDialog.open}
        onOpenChange={open => setSettingsDialog(prev => ({ ...prev, open }))}
        projectId={settingsDialog.wsId}
        projectName={settingsDialog.wsName}
      />
    </>
  )
}
