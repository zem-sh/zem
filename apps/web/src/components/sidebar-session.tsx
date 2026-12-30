import { useState, useEffect, useMemo, useRef } from 'react'
import { useSensor, useSensors, PointerSensor } from '@dnd-kit/core'
import { Accordion } from "./accordion"
import { paneRegistry, useRegisteredPanes } from "@zem-sh/pane"
import { useShallow } from 'zustand/react/shallow'
import { useLayoutStore } from "@/store/layout-store"
import type { TreeSession } from "@/lib/queries"
import { cn } from '@/lib/utils'
import { ScrollFade } from "./scroll-fade"
import { Cancel01Icon, ChevronRightIcon, Folder01Icon, FolderOpenIcon, MoreHorizontalIcon, PinIcon, PlusIcon, SquareIcon } from '@hugeicons/core-free-icons'
import { useSessionsTree, createSession, deleteSession, deletePane, updateSession, updateTab, updatePane, clonePane, cloneSession, savePreset, togglePanePinned, movePaneToTab } from '@/lib/queries'
import { renderIconOrEmoji } from '@/lib/pane-icons'
import { paneAddonId, resolvePaneTitle } from '@/lib/pane-title'
import { AgentPaneIcon, getPaneAgent, type AgentInfo } from './agent-icon'
import { SessionSettingsDialog } from '@/components/dialog'
import { CreateSessionDialog } from '@/components/dialog/create-session-dialog'
import { useDialogStore } from '@/store/dialog-store'
import { useContextMenuStore, type ContextMenuEntry } from '@/store/context-menu-store'
import { createCollectionsMenuEntry } from './pane-collections-menu'
import { Classic } from '@/components/loading-ui/classic'
import {
  Icon,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  Button,
  Sortable,
  SortableContent,
  SortableItem,
  menuRowHoverClass,
} from '@zem-sh/ui'
import { useSidebar } from '@/components/sidebar'
import { PaneMenuItem } from '@/components/pane-menu-item'
import { IconPicker } from '@/components/icon-picker'
import { getPaneVariants, openPane, openPaneVariant, usePaneVariants } from '@/lib/pane-variants'

function paneStatusColor(status: string) {
  switch (status) {
    case 'running': return 'text-green-800 dark:text-green-400'
    // Agent waiting for user input (permission prompt, etc.).
    case 'blocked': return 'text-amber-800 dark:text-amber-400'
    // Completed work that has not been checked yet.
    case 'done': return 'text-violet-700 dark:text-violet-400'
    case 'working': return 'text-yellow-800 dark:text-yellow-400'
    case 'success': return 'text-blue-700 dark:text-blue-400'
    case 'error': return 'text-red-700 dark:text-red-400'
    default: return 'text-muted-foreground'
  }
}

/** Screen-reader text for the status dot, which has no visible label. */
export const PANE_STATUS_LABEL: Partial<Record<string, string>> = {
  running: 'Running',
  working: 'Working',
  success: 'Success',
  error: 'Error',
}

/**
 * Compact subtext for panes running a coding agent: the agent's last
 * error/question text only. The agent name is not repeated here — the pane's
 * own title already carries it (the terminal addon drives the temp name) and
 * the status text (right side of the row) is the single status display. Empty
 * when there is no message to surface. Rendered inside the sidebar pane items
 * (session list + collection groups).
 */
export function AgentStatusLine({ agent }: { agent: AgentInfo }) {
  if (!agent.message) return null
  return (
    <div className="mt-0.5 flex min-w-0 items-center pl-6 text-[10px] leading-none">
      <span className="truncate text-muted-foreground" title={agent.message}>
        {agent.message}
      </span>
    </div>
  )
}

export function paneDotColor(status: string) {
  switch (status) {
    case 'running': return 'bg-green-600 dark:bg-green-400'
    case 'working': return 'bg-yellow-700 dark:bg-yellow-400'
    case 'blocked': return 'bg-amber-600 dark:bg-amber-400'
    case 'done': return 'bg-violet-600 dark:bg-violet-400'
    case 'success': return 'bg-blue-600 dark:bg-blue-400'
    case 'error': return 'bg-red-600 dark:bg-red-400'
    default: return 'bg-muted-foreground/40'
  }
}

export function PaneItem({
  pane,
  isFocused,
  showSessionName,
  sessionName,
  className,
  onFocusPane,
  onContextMenu,
  onClose,
}: {
  pane: {
    id: number
    title: string
    kind: string
    icon: string | null
    cwd: string | null
    status: string
    collections: string[]
    pinned?: boolean
    extra?: Record<string, unknown>
    description?: string | null
  }
  isFocused: boolean
  showSessionName?: boolean
  sessionName?: string
  className?: string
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
  const description = agent?.message || pane.description
  return (
    <div
      data-pane-id={pane.id}
      className="relative"
    >
      <div
        onClick={onFocusPane}
        onContextMenu={onContextMenu}
        data-sidebar-row=""
        data-flash
        data-flash-action="click"
        data-flash-label={title}
        aria-current={isFocused ? 'page' : undefined}
        className={cn(
          'group/pane relative z-10 p-2.5 flex flex-col justify-center rounded-lg cursor-pointer transition-all duration-200',
          menuRowHoverClass,
          isFocused ? 'text-foreground bg-muted-foreground/15' : 'text-muted-foreground'
          , className
        )}
      >
        <div className="relative z-10 flex items-center justify-between gap-2 min-w-0 w-full">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <IconPicker
              value={pane.icon}
              onSelect={(iconValue) => updatePane(pane.id, { icon: iconValue ?? undefined }).catch(() => { })}
            >
              <div className="size-4 shrink-0 hover:bg-secondary rounded cursor-pointer">
                <AgentPaneIcon icon={pane.icon} agent={agent} addonId={paneAddonId(pane.kind)} fallback={paneRegistry.getIcon(pane.kind) ?? SquareIcon} className="size-4" />
              </div>
            </IconPicker>
            <div className="flex flex-col justify-center min-w-0 flex-1">
              <div className="flex items-center gap-2 min-w-0">
                <span className="truncate">{title}</span>
                {pane.pinned && (
                  <Icon icon={PinIcon} size="sm" className="shrink-0 text-muted-foreground" />
                )}
                {showSessionName && sessionName && (
                  <span className="text-muted-foreground text-xs shrink-0">({sessionName})</span>
                )}
              </div>
              {description && (
                <div className="mt-0.5 flex min-w-0 items-center text-[10px] leading-none">
                  <span className="truncate text-muted-foreground" title={description}>
                    {description}
                  </span>
                </div>
              )}
            </div>
          </div>
          <div className="relative z-10 flex items-center gap-1.5 shrink-0 self-stretch">
            {(pane.status === 'blocked' || pane.status === 'done') && (
              <span className={cn(
                'text-xs leading-none group-hover/pane:opacity-0 transition-opacity',
                paneStatusColor(pane.status)
              )}>{pane.status}</span>
            )}
            <div className="relative flex size-4 items-center justify-center shrink-0">
              <div className={cn(
                'flex size-full items-center justify-center transition-opacity',
                onClose && 'group-hover/pane:opacity-0'
              )}>
                {pane.status === 'working' ? (
                  <Classic className="size-4 text-yellow-800 dark:text-yellow-400" />
                ) : pane.status !== 'idle' && (
                  <span className={cn('size-1.5 rounded-full', paneDotColor(pane.status))}>
                    {PANE_STATUS_LABEL[pane.status] && (
                      <span className="sr-only">{PANE_STATUS_LABEL[pane.status]}</span>
                    )}
                  </span>
                )}
              </div>
              {onClose && (
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation()
                    onClose()
                  }}
                  title="Close pane"
                  aria-label="Close pane"
                  className="absolute inset-0 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-secondary opacity-0 group-hover/pane:opacity-100 pointer-coarse:opacity-100 transition-opacity"
                >
                  <Icon icon={Cancel01Icon} size="lg" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Tinted background presets for sessions. The stored value is translucent so
 *  sidebar text stays readable in both themes; the swatch shows the solid hue. */
const SESSION_COLOR_PRESETS = [
  { label: 'Default', value: null },
  { label: 'Blue', value: '#3b82f633', swatch: '#3b82f6' },
  { label: 'Violet', value: '#8b5cf633', swatch: '#8b5cf6' },
  { label: 'Pink', value: '#ec489933', swatch: '#ec4899' },
  { label: 'Red', value: '#ef444433', swatch: '#ef4444' },
  { label: 'Orange', value: '#f9731633', swatch: '#f97316' },
  { label: 'Green', value: '#22c55e33', swatch: '#22c55e' },
  { label: 'Teal', value: '#14b8a633', swatch: '#14b8a6' },
  { label: 'Slate', value: '#64748b33', swatch: '#64748b' },
]

function showSessionContextMenu(
  e: React.MouseEvent,
  wsIdx: number,
  treeSession?: TreeSession,
) {
  e.preventDefault()
  e.stopPropagation()

  const s = useLayoutStore.getState()
  const session = s.sessions[wsIdx]
  if (!session) return

  const items: ContextMenuEntry[] = [
    {
      type: 'item', label: 'Rename Session', onClick: () => {
        const event = new CustomEvent('session:start-rename', { detail: { wsIdx, wsId: session.id, wsName: session.name } })
        window.dispatchEvent(event)
      }
    },
    { type: 'item', label: 'Focus', onClick: () => s.selectSession(wsIdx) },
    {
      type: 'item' as const, label: 'Duplicate', onClick: () => cloneSession(session.id).catch(() => { }),
    },
    {
      type: 'item' as const, label: 'Save as Preset…', onClick: async () => {
        const name = await useDialogStore.getState().showTextEdit({ title: 'Save session as preset', defaultValue: session.name })
        if (name) savePreset('session', session.id, name).catch(() => { })
      },
    },
    {
      type: 'item' as const, label: 'Settings', onClick: () => {
        const event = new CustomEvent('session:open-settings', { detail: { wsId: session.id, wsName: session.name } })
        window.dispatchEvent(event)
      }
    },
    {
      type: 'colors',
      presets: SESSION_COLOR_PRESETS,
      current: treeSession?.color ?? null,
      onSelect: (color) => {
        updateSession(session.id, undefined, undefined, undefined, undefined, undefined, color ?? '').catch(() => { })
      },
    },
    { type: 'separator' as const },
    { type: 'item' as const, label: 'Delete Session', binding: 'layout:close-session', danger: true, onClick: () => deleteSession(session.id).catch(() => { }) },
  ]

  useContextMenuStore.getState().show(e.clientX, e.clientY, items)
}

export function showPaneContextMenu(
  e: React.MouseEvent,
  sessionId: number,
  paneId: number,
  paneKind: string,
  treeWs: TreeSession | undefined,
  _tileId: number,
) {
  e.preventDefault()
  e.stopPropagation()

  const s = useLayoutStore.getState()
  const session = s.sessions.find(sess => sess.id === sessionId)
  if (!session) return

  const allPanes = paneRegistry.getAll()

  const paneEntries = (placement: 'tile' | 'right' | 'split-down', focusFirst: boolean) => allPanes.map(p => {
    const variants = getPaneVariants(p.id)
    return {
      type: 'item' as const,
      label: p.title,
      description: p.description,
      onClick: () => {
        if (focusFirst) useLayoutStore.getState().focusPaneById(paneId)
        openPane(p.id, { placement })
      },
      chevronChildren: variants.length > 0
        ? variants.map(v => ({
          type: 'item' as const,
          label: v.title,
          description: v.description,
          icon: v.icon ? renderIconOrEmoji(v.icon, p.icon) : undefined,
          onClick: () => {
            if (focusFirst) useLayoutStore.getState().focusPaneById(paneId)
            openPaneVariant(p.id, v, { placement })
          },
        }))
        : undefined,
    }
  })

  const newPaneChildren = paneEntries('tile', false)
  const splitDownChildren = paneEntries('split-down', true)
  const newPaneRightChildren = paneEntries('right', true)

  const paneDescriptor = paneRegistry.get(paneKind)
  const paneActions = paneDescriptor?.contextMenuActions?.(paneId) ?? []

  const collectionsEntry = createCollectionsMenuEntry(paneId)

  const currentTab = treeWs?.tabs.find(t =>
    t.tiles.some(tile => tile.panes.some(p => p.id === paneId))
  )
  const tiling = (currentTab?.layoutType ?? 'tiling') === 'tiling'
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
    (() => {
      const treePane = treeWs?.tabs.flatMap(t => t.tiles.flatMap(tile => tile.panes)).find(p => p.id === paneId)
      const isPinned = treePane?.pinned ?? false
      return {
        type: 'item' as const,
        label: isPinned ? 'Unpin from Sidebar' : 'Pin to Sidebar',
        onClick: () => togglePanePinned(paneId, !isPinned).catch(() => { }),
      }
    })(),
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
    ...(tiling
      ? [
        { type: 'item' as const, label: 'New Pane to the Right', children: newPaneRightChildren },
        { type: 'item' as const, label: 'Split Down', children: splitDownChildren },
      ]
      : []),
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
    { type: 'item' as const, label: 'Close Pane', binding: 'layout:close-pane', danger: true, onClick: () => deletePane(paneId).catch(() => { }) },
  ]

  useContextMenuStore.getState().show(e.clientX, e.clientY, items)
}

/**
 * Hover-revealed "+" button on a sidebar session row. Opens a popover listing
 * every registered pane kind and creates the chosen one in that session's
 * focused tab (same pattern as the CreateMenu popover).
 */
function SessionNewPaneButton({ wsId, sessionName }: { wsId: number; sessionName: string }) {
  const allPanes = useRegisteredPanes()
  const variantsByPane = usePaneVariants()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            size="icon"
            variant="ghost"
            data-flash
            data-flash-action="click"
            data-flash-label={`New pane in ${sessionName}`}
            aria-label={`New pane in ${sessionName}`}
            className="opacity-0 scale-95 group-hover/session:opacity-100 group-hover/session:scale-100 group-hover/session:animate-in group-hover/session:fade-in group-hover/session:zoom-in-95 pointer-coarse:opacity-100 pointer-coarse:scale-100"
          />
        }
      >
        <Icon icon={PlusIcon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent sideOffset={10} align="end" className="w-72">
        {allPanes.map(p => {
          const paneId = p.id ?? p.kind
          return (
            <PaneMenuItem
              key={paneId}
              pane={p}
              variants={variantsByPane[paneId]}
              onSelect={(variant) => {
                if (variant) openPaneVariant(paneId, variant, { wsId })
                else openPane(paneId, { wsId })
              }}
            />
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function SessionItem({
  session,
  origIdx,
  isFocused,
  focusedPaneId,
  onSelectSession,
  onFocusPane,
  onSessionContextMenu,
  onPaneContextMenu,
  onOpenSettings,
}: {
  session: TreeSession
  origIdx: number
  isFocused: boolean
  focusedPaneId: number | null
  onSelectSession: (i: number) => void
  onFocusPane: (paneId: number) => void
  onSessionContextMenu: (e: React.MouseEvent, wsIdx: number) => void
  onPaneContextMenu: (e: React.MouseEvent, wsIdx: number, paneId: number, paneKind: string, tileId: number) => void
  onOpenSettings: (wsId: number, wsName: string) => void
}) {
  const [collapseOpen, setCollapseOpen] = useState(() => {
    const stored = localStorage.getItem(`zem:sidebar-session-open:${session.id}`)
    return stored === null ? isFocused : stored === '1'
  })
  const [sectionHeight, setSectionHeight] = useState(() => {
    const value = localStorage.getItem(`zem:sidebar-session-height:${session.id}`)
    const stored = value === null ? NaN : Number(value)
    return Number.isFinite(stored) && stored >= 0 ? stored : 280
  })
  const resizeStart = useRef<{ y: number; height: number; pointerId: number } | null>(null)
  const paneListRef = useRef<HTMLDivElement>(null)
  // Expanding a session when it becomes active keeps the working session
  // visible, but losing focus must never collapse it: a session the user has
  // open stays open until they close it themselves.
  useEffect(() => {
    if (isFocused) setCollapseOpen(true)
  }, [isFocused])
  const open = collapseOpen

  useEffect(() => {
    localStorage.setItem(`zem:sidebar-session-open:${session.id}`, collapseOpen ? '1' : '0')
  }, [session.id, collapseOpen])

  useEffect(() => {
    if (!open || focusedPaneId == null) return
    const list = paneListRef.current?.querySelector<HTMLElement>('[data-session-pane-list]')
    if (!list) return
    let frame = 0
    let cleanupObserver = () => { }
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
    <SortableItem value={session.id} asHandle className="data-dragging:z-50 data-dragging:opacity-100">
      <div
        className={cn(
          "relative group/session rounded-lg px-1.75",
          isFocused && 'text-accent-foreground',
          !session.color && 'bg-foreground/5'
        )}
        style={
          session.color && session.color !== 'transparent'
            ? { backgroundColor: session.color }
            : undefined
        }
        onContextMenu={e => onSessionContextMenu(e, origIdx)}
        onClick={e => {
          // The header only collapses/expands the session; the body focuses
          // it. Panes focus their own pane (which focuses the session), and
          // buttons (icon picker, chevron, menus) act on their own control.
          const target = e.target as HTMLElement
          if (target.closest('.t-acc-head')) return
          if (target.closest('[data-pane-id]')) return
          if (target.closest('button, [data-slot="popover-trigger"], [role="separator"]')) return
          onSelectSession(origIdx)
        }}
      >
        {isFocused && (
          <span
            aria-label="Active session"
            className="pointer-events-none absolute top-4.5 right-4.5 size-1.5 rounded-full bg-muted-foreground/30 transition-opacity group-hover/session:opacity-0"
          />
        )}
        <Accordion
          title={
            <div className='relative justify-between w-full flex items-center text-foreground  min-w-0'>
              <div className='flex items-center gap-2 px-1 py-2.5'>
                <IconPicker
                  value={session.icon}
                  onSelect={(iconValue) => updateSession(session.id, undefined, undefined, iconValue ?? undefined).catch(() => { })}
                >
                  <span
                    className='text-muted-foreground hover:bg-secondary rounded size-4 shrink-0 cursor-pointer flex items-center justify-center'
                  >
                    {renderIconOrEmoji(session.icon, open ? Folder01Icon : FolderOpenIcon)}
                  </span>
                </IconPicker>
                <span
                  className="truncate min-w-0 flex-1 cursor-pointer"
                  data-flash
                  data-flash-action="click"
                  data-flash-label={session.name}
                >{session.name}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    setCollapseOpen(!collapseOpen)
                  }}
                  data-flash
                  data-flash-action="click"
                  data-flash-label={open ? `Collapse ${session.name}` : `Expand ${session.name}`}
                  aria-label={open ? `Collapse ${session.name}` : `Expand ${session.name}`}
                  aria-expanded={open}
                  className='text-muted-foreground hover:bg-secondary rounded p-0.5 cursor-pointer shrink-0'
                >
                  <Icon icon={ChevronRightIcon} className={cn('size-4 transition-transform duration-200', open && 'rotate-90')} />
                </button>
              </div>
              <div className='flex items-center'>
                <SessionNewPaneButton wsId={session.id} sessionName={session.name} />
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={e => {
                    e.stopPropagation()
                    e.preventDefault()
                    onSessionContextMenu(e, origIdx)
                  }}
                  data-flash
                  data-flash-action="click"
                  data-flash-label={`Session menu: ${session.name}`}
                  aria-label={`Session menu: ${session.name}`}
                  className="opacity-0 scale-95 group-hover/session:opacity-100 group-hover/session:scale-100 group-hover/session:animate-in group-hover/session:fade-in group-hover/session:zoom-in-95 pointer-coarse:opacity-100 pointer-coarse:scale-100 -mr-1"
                >
                  <Icon icon={MoreHorizontalIcon} size="xl" />
                </Button>
              </div>
            </div>
          }
          open={open}
          onOpenChange={setCollapseOpen}
        >
          {(() => {
            const focusedTab = session.tabs.find(t => t.id === session.focusedTabId) ?? session.tabs[0]
            if (!focusedTab) return null
            return (
              <div ref={paneListRef} className="relative">
                <ScrollFade
                  data-session-pane-list
                  className="overscroll-contain space-y-2"
                  style={{ maxHeight: `min(${sectionHeight}px, calc(70vh / var(--app-zoom)))` }}
                >
                  {(() => {
                    // A minimized pane is out of the layout and parked in the
                    // tab bar, so it is not listed here.
                    const tiles = focusedTab.tiles
                      .map(tile => ({ tile, panes: tile.panes.filter(p => !p.layout_state?.minimized) }))
                      .filter(({ panes }) => panes.length > 0)
                    if (tiles.length === 0) {
                      return <div className='text-center text-muted-foreground pb-6'>no panes</div>
                    }
                    return tiles.flatMap(({ tile, panes }) =>
                      panes.map((pane) => (
                        <PaneItem
                          key={pane.id}
                          pane={pane}
                          isFocused={focusedPaneId === pane.id}
                          onFocusPane={() => onFocusPane(pane.id)}
                          onContextMenu={e => onPaneContextMenu(e, origIdx, pane.id, pane.kind, tile.id)}
                          onClose={() => deletePane(pane.id).catch(() => { })}
                        />
                      ))
                    )
                  })()}
                </ScrollFade>
              </div>
            )
          })()}
        </Accordion>
        {open && <div
          role="separator"
          aria-label={`Resize ${session.name} section`}
          aria-orientation="horizontal"
          title="Drag to resize session section"
          className="flex h-2 cursor-row-resize touch-none items-center justify-center opacity-0 transition-opacity group-hover/session:opacity-100"
          onPointerDown={e => {
            e.preventDefault()
            e.stopPropagation()
            const paneList = e.currentTarget.parentElement?.querySelector<HTMLElement>('[data-session-pane-list]')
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
            localStorage.setItem(`zem:sidebar-session-height:${session.id}`, String(next))
          }}
          onPointerUp={e => {
            if (!resizeStart.current || resizeStart.current.pointerId !== e.pointerId) return
            resizeStart.current = null
            e.currentTarget.releasePointerCapture(e.pointerId)
          }}
          onPointerCancel={() => { resizeStart.current = null }}
        >
          <span className="h-0.5 w-8 rounded-full bg-border/60 transition-colors group-hover/session:bg-foreground/50" />
        </div>}
      </div>
    </SortableItem>
  )
}

/**
 * The session list body (sortable sessions with their panes). Rendered inside
 * the active server's sidebar section by `SidebarServers`.
 */
export function SessionsBody({
  className,
}: {
  className?: string
}) {
  const { tree: sessions } = useSessionsTree()
  // Narrow selection: drag/resize/preview writes must not re-render the
  // sidebar's session list. Only the active tab id per session is read from
  // the tiling tree; pane/column geometry is not.
  const { focusedWs, focusedPaneId, selectSession, focusPaneById } = useLayoutStore(
    useShallow(s => ({
      focusedWs: s.focusedWs,
      focusedPaneId: s.focusedPaneId,
      selectSession: s.selectSession,
      focusPaneById: s.focusPaneById,
    })),
  )
  const tilingSessionIds = useLayoutStore(useShallow(s => s.sessions.map(w => w.id)))
  const tilingFocusedTabIds = useLayoutStore(useShallow(s => s.sessions.map(w => w.focusedTabId ?? null)))
  const { isMobile, setOpen } = useSidebar()

  const [wsOrder, setWsOrder] = useState<number[]>([])

  const [settingsDialog, setSettingsDialog] = useState<{
    open: boolean
    wsId: number
    wsName: string
  }>({ open: false, wsId: 0, wsName: '' })

  const [createDialogOpen, setCreateDialogOpen] = useState(false)

  const showTextEdit = useDialogStore(s => s.showTextEdit)

  useEffect(() => {
    if (sessions.length > 0) {
      setWsOrder(prev => {
        const currentIds = sessions.map((session: TreeSession) => session.id)
        if (prev.length === 0) return currentIds
        const filtered = prev.filter(id => currentIds.includes(id))
        const newOnes = currentIds.filter((id: number) => !filtered.includes(id))
        if (newOnes.length === 0 && filtered.length === currentIds.length) return prev
        return [...filtered, ...newOnes]
      })
    }
  }, [sessions])

  const orderedSessions = wsOrder.length > 0
    ? wsOrder
      .map((id: number) => sessions.find((session: TreeSession) => session.id === id))
      .filter(Boolean) as typeof sessions
    : sessions

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail?.wsId != null) {
        setSettingsDialog({ open: true, wsId: detail.wsId, wsName: detail.wsName })
      }
    }
    window.addEventListener('session:open-settings', handler)
    return () => window.removeEventListener('session:open-settings', handler)
  }, [])

  useEffect(() => {
    const handler = async (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail?.wsId != null && detail?.wsName != null) {
        const newName = await showTextEdit({ defaultValue: detail.wsName, confirmLabel: 'Rename' })
        if (newName && newName !== detail.wsName) {
          updateSession(detail.wsId, newName).catch(() => { })
        }
      }
    }
    window.addEventListener('session:start-rename', handler)
    return () => window.removeEventListener('session:start-rename', handler)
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
      <div className={cn("min-h-0 flex flex-col overflow-hidden text-sm t-resize", className)}>
        {sessions.length === 0 ? (
          <div className="flex flex-col items-center gap-4 px-4 py-10 text-center">
            <p className="text-xs text-muted-foreground">No sessions yet</p>
            <Button variant="secondary" onClick={() => setCreateDialogOpen(true)}>
              <Icon icon={PlusIcon} size="md" />
              New Session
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
              <SortableContent className="flex flex-col gap-2">
                {orderedSessions.map((treeSession: TreeSession) => {
                  const origIdx = sessions.findIndex((p: TreeSession) => p.id === treeSession.id)
                  const tilingIdx = tilingSessionIds.indexOf(treeSession.id)
                  const focusedTabId = (tilingIdx >= 0 ? tilingFocusedTabIds[tilingIdx] : null) ?? treeSession.focusedTabId
                  return (
                    <SessionItem
                      key={treeSession.id}
                      session={{ ...treeSession, focusedTabId }}
                      origIdx={origIdx}
                      isFocused={origIdx === focusedWs}
                      focusedPaneId={focusedPaneId}
                      onSelectSession={(i) => {
                        selectSession(i)
                        if (isMobile) setOpen(false)
                      }}
                      onFocusPane={(paneId) => {
                        focusPaneById(paneId)
                        if (isMobile) setOpen(false)
                      }}
                      onSessionContextMenu={(e, wsIdx) => {
                        showSessionContextMenu(e, wsIdx, sessions[wsIdx])
                      }}
                      onPaneContextMenu={(e, wsIdx, paneId, paneKind, tileId) => {
                        const treeWs = sessions[wsIdx]
                        showPaneContextMenu(e, treeWs?.id ?? treeSession.id, paneId, paneKind, treeWs, tileId)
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
      </div>
      <CreateSessionDialog
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        defaultName={`Untitled ${sessions.length + 1}`}
      />
      <SessionSettingsDialog
        open={settingsDialog.open}
        onOpenChange={open => setSettingsDialog(prev => ({ ...prev, open }))}
        sessionId={settingsDialog.wsId}
        sessionName={settingsDialog.wsName}
      />
    </>
  )
}
