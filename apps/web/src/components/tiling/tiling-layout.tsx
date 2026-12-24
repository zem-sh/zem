import { useRef, useEffect, useLayoutEffect, useCallback, useMemo, memo, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import { cn } from '@/lib/utils'
import { useLayoutStore, type DragState, type DropZone, type Pane, type PaneDragTarget, type Session, type Tab, getActivePanes, cycleFocusedPane } from '@/store/layout-store'
import { AppMode, useStatusBarStore } from '@/store/status-bar-store'
import { createPane, splitPane } from '@/lib/queries'
import { showPaneContextMenu } from '../pane-context-menu'
import { getColumnPanes, computePaneLayout, paneDropState, isFloating, isMinimized } from '@/types/tiling'
import { PaneItem } from './pane-item'
import { ColumnResizeHandle } from './column-resize-handle'
import { useSettingsStore } from '@/store/settings-store'
import { useConnectionStore } from '@/store/connection-store'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { useActiveScopes, useFocusedPaneSync } from '@zem-sh/keybinding'
import { paneRegistry, type PaneAppTheme } from '@zem-sh/pane'
import { corePaneId } from '@/lib/core-extension'
import { useTheme } from '../theme-provider'
import { useThemeStore } from '@/store/theme-store'
import { themeForMode, themeVariables } from '@/lib/theme'
import type { PaneRect, PaneTheme } from '@/types/tiling'
import { scrollElementIntoView } from '@/lib/scroll-element-into-view'
import { MobileTilingLayout } from './mobile-tiling-layout'
import { useDomPaneFocusSync } from './use-dom-pane-focus-sync'
import { useSidebar } from '@/components/sidebar'
import { ZemDotGlyph } from '@/components/zem-dot-glyph'
import { LayoutFallback } from '@/components/layout-fallback'
import { layoutRegistry } from '@zem-sh/pane'

export default function TilingLayout() {
  // Select only what this component reads: unrelated store writes (presence,
  // overview, other sessions' focus) no longer re-render the layout.
  const {
    sessions, focusedWs, focusedPaneId,
    paneResizeDrag, columnResizeDrag, resizingPaneIds,
    dragState, dragTarget,
    focusPaneById,
    setPaneResizeDrag, setColumnResizeDrag, applyPaneResize, applyColumnResize, commitResize,
  } = useLayoutStore(useShallow(s => ({
    sessions: s.sessions,
    focusedWs: s.focusedWs,
    focusedPaneId: s.focusedPaneId,
    paneResizeDrag: s.paneResizeDrag,
    columnResizeDrag: s.columnResizeDrag,
    resizingPaneIds: s.resizingPaneIds,
    dragState: s.dragState,
    dragTarget: s.dragTarget,
    focusPaneById: s.focusPaneById,
    setPaneResizeDrag: s.setPaneResizeDrag,
    setColumnResizeDrag: s.setColumnResizeDrag,
    applyPaneResize: s.applyPaneResize,
    applyColumnResize: s.applyColumnResize,
    commitResize: s.commitResize,
  })))
  const {
    activeBorderColor, inactiveBorderColor,
    activePaneOpacity, inactivePaneOpacity,
    borderSize, showPaneHeaders,
    layoutAnimations, singlePaneFullWidth,
    floatingDefaultWidth, floatingDefaultHeight,
  } = useSettingsStore()
  const { resolvedTheme } = useTheme()
  const themeId = useThemeStore(s => s.theme)
  const customThemes = useThemeStore(s => s.customThemes)
  const overrides = useThemeStore(s => s.overrides)
  const viewer = !useConnectionStore((s) => s.canEdit)
  const { isMobile } = useSidebar()
  useSyncExternalStore(layoutRegistry.subscribe, layoutRegistry.version, layoutRegistry.version)

  // The tiling layout owns the `app` scope while it's mounted: layout
  // bindings and pane-kind commands fire only when a session is actually on
  // screen (never on the welcome screen). Focused-pane id feeds the engine so
  // `pane`-scoped bindings can use it in Phase 4.
  useActiveScopes(getKeybindingEngine(), ['app'])
  useFocusedPaneSync(getKeybindingEngine(), focusedPaneId)
  useDomPaneFocusSync(focusedPaneId)

  const containerRef = useRef<HTMLDivElement>(null)

  const theme: PaneTheme = useMemo(() => ({
    activePaneOpacity,
    inactivePaneOpacity,
    borderSize,
    activeBorderColor,
    inactiveBorderColor,
  }), [activePaneOpacity, inactivePaneOpacity, borderSize, activeBorderColor, inactiveBorderColor])

  // The live app theme, handed to every pane so they can react to changes.
  // `colors` carries the fully resolved scheme — the theme's CSS variables with
  // the user's color overrides on top — so panes can match the app chrome
  // exactly without maintaining their own theme tables.
  const appTheme: PaneAppTheme = useMemo(() => ({
    mode: resolvedTheme,
    variant: themeId,
    colors: themeVariables(themeForMode(themeId, resolvedTheme, customThemes), overrides),
  }), [resolvedTheme, themeId, customThemes, overrides])

  const isResizing = paneResizeDrag !== null || columnResizeDrag !== null

  // ── Pointer resize (mouse, pen and touch) ───────────────────────────────────
  // Pointer moves are coalesced to one store write per animation frame; the
  // release flushes whatever is still pending before committing.
  useEffect(() => {
    if (!paneResizeDrag && !columnResizeDrag) return
    let frame = 0
    let pending: PointerEvent | null = null

    const flush = () => {
      frame = 0
      const e = pending
      pending = null
      if (!e) return
      if (paneResizeDrag) {
        const { wsIdx, paneId, columnId, startY, startHeights } = paneResizeDrag
        const state = useLayoutStore.getState()
        const session = state.sessions[wsIdx]
        if (!session) return
        const colPanes = getColumnPanes(getActivePanes(session), columnId)
        const pi = colPanes.findIndex(p => p.id === paneId)
        if (pi === -1 || pi >= colPanes.length - 1) return
        const containerH = containerRef.current?.clientHeight ?? 600
        const totalRatio = startHeights.reduce((a, b) => a + b, 0)
        const deltaRatio = ((e.clientY - startY) / containerH) * totalRatio
        const minRatio = totalRatio * 0.1
        const a = startHeights[pi]! + deltaRatio
        const b = startHeights[pi + 1]! - deltaRatio
        if (a > minRatio && b > minRatio) {
          applyPaneResize(wsIdx, paneId, a, colPanes[pi + 1]!.id, b)
        }
      }
      if (columnResizeDrag) {
        const { wsIdx, columnId, startX, startWidth } = columnResizeDrag
        const base = containerRef.current?.clientWidth ?? 800
        const delta = (e.clientX - startX) / base
        const width = Math.max(useSettingsStore.getState().minPaneWidth, Math.min(1, startWidth + delta))
        applyColumnResize(wsIdx, columnId, width)
      }
    }

    const onMove = (e: PointerEvent) => {
      pending = e
      if (!frame) frame = requestAnimationFrame(flush)
    }
    const onUp = () => {
      if (frame) {
        cancelAnimationFrame(frame)
        flush()
      }
      commitResize()
      setPaneResizeDrag(null)
      setColumnResizeDrag(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [paneResizeDrag, columnResizeDrag, applyPaneResize, applyColumnResize, setPaneResizeDrag, setColumnResizeDrag, commitResize])

  // ── Keep the resized column in view ─────────────────────────────────────────
  // Column widths are not normalized, so growing a column can push its right
  // edge past the tiling container. Measured after the DOM has committed the
  // new width, so the scroll tracks the drag frame by frame with no lag.
  //
  // Local scroll metrics only, never getBoundingClientRect(): the app is CSS
  // zoomed on <html>, where rects are in visual px but scrollLeft/offset* are
  // in the container's own units — mixing them under-scrolls at any zoom < 1.
  useLayoutEffect(() => {
    const drag = columnResizeDrag
    if (!drag) return
    const container = containerRef.current
    if (!container) return
    // Docked tiles only: a float is not part of the grid.
    const tile = container.querySelector<HTMLElement>(`[data-column-id="${drag.columnId}"]:not([data-float-pane-id])`)
    // Tiles are drawn in the layer above the scroller, so the scroller comes
    // from the tile's tab rather than from the tile's own ancestors.
    const scroller = tile?.closest<HTMLElement>('[data-tab-id]')?.querySelector<HTMLElement>('[data-tiling-scroll-container]')
    if (!tile || !scroller) return

    // A docked tile's offset is already in the tab's own space — its `left`
    // subtracts the grid's scroll — so the scroll position cancels out here.
    const overflowRight = tile.offsetLeft + tile.offsetWidth - scroller.clientWidth
    if (overflowRight > 0) {
      scroller.scrollLeft += overflowRight
      return
    }
    // A column wider than the viewport cannot show both edges, so only reveal
    // the left one when the whole column fits — otherwise the two corrections
    // would fight each other frame by frame.
    const overflowLeft = -tile.offsetLeft
    if (overflowLeft > 0 && tile.offsetWidth <= scroller.clientWidth) {
      scroller.scrollLeft -= overflowLeft
    }
  }, [sessions, columnResizeDrag])

  // ── Tiling-only pane creation from custom events ────────────────────────────
  useEffect(() => {
    // Create a pane in a new column immediately to the right of the focused
    // pane's column (server inserts the column beside it).
    const onNewTileRight = (e: Event) => {
      const detail = (e as CustomEvent).detail as { kind?: unknown; params?: Record<string, unknown>; name?: unknown } | undefined
      const kind = typeof detail?.kind === 'string' && detail.kind ? detail.kind : ''
      if (!kind) return
      const paneId = corePaneId(kind)
      const state = useLayoutStore.getState()
      const session = state.sessions[state.focusedWs]
      if (!session || !state.focusedPaneId) return
      const focusedPane = getActivePanes(session).find(p => p.id === state.focusedPaneId)
      if (!focusedPane) return
      const tabId = session.focusedTabId ?? session.tabs[0]?.id
      if (!tabId) return
      const params = detail?.params && typeof detail.params === 'object' ? detail.params : undefined
      const name = typeof detail?.name === 'string' ? detail.name : ''
      const newWidth = useSettingsStore.getState().defaultPaneWidth
      createPane({
        tab_id: tabId,
        kind: paneId,
        name,
        width: newWidth,
        extra: params ? JSON.stringify(params) : undefined,
        afterPaneId: focusedPane.id,
      }).then(created => {
        useLayoutStore.getState().focusNewPane(session.id, 0, 0, created.id)
      }).catch(() => { })
    }

    const onSplitDown = (e: Event) => {
      const detail = (e as CustomEvent).detail as { kind?: unknown; params?: Record<string, unknown>; name?: unknown } | undefined
      const kind = corePaneId(typeof detail?.kind === 'string' && detail.kind ? detail.kind : paneRegistry.defaultPaneId)
      const params = detail?.params && typeof detail.params === 'object' ? detail.params : undefined
      const name = typeof detail?.name === 'string' ? detail.name : ''

      const state = useLayoutStore.getState()
      const session = state.sessions[state.focusedWs]
      if (!session || !state.focusedPaneId) return
      const focusedPane = getActivePanes(session).find(p => p.id === state.focusedPaneId)
      if (!focusedPane) return

      const tabId = session.focusedTabId ?? session.tabs[0]?.id
      if (!tabId) return
      const colId = focusedPane.columnId
      const colPanes = getActivePanes(session).filter(p => p.columnId === colId)

      splitPane(tabId, focusedPane.id, kind, name, params ? JSON.stringify(params) : undefined).then(created => {
        useLayoutStore.getState().focusNewPane(session.id, colId, colPanes.length, created.id)
      }).catch(() => { })
    }

    window.addEventListener('pane:new-tile-right', onNewTileRight)
    window.addEventListener('pane:split-down', onSplitDown)
    return () => {
      window.removeEventListener('pane:new-tile-right', onNewTileRight)
      window.removeEventListener('pane:split-down', onSplitDown)
    }
  }, [])

  // ── Scroll focused pane into view within its session ──
  useEffect(() => {
    if (!focusedPaneId) return
    const selector = `[data-pane-id="${focusedPaneId}"]`
    const animate = useSettingsStore.getState().layoutAnimations
    const el = containerRef.current?.querySelector<HTMLElement>(selector)
    if (el) {
      scrollElementIntoView(el, animate)
      return
    }
    const container = containerRef.current
    if (!container) return
    let disposed = false
    const observer = new MutationObserver(() => {
      if (disposed) return
      const found = container.querySelector<HTMLElement>(selector)
      if (found) {
        observer.disconnect()
        scrollElementIntoView(found, animate)
      }
    })
    observer.observe(container, { childList: true, subtree: true })
    return () => { disposed = true; observer.disconnect() }
  }, [focusedPaneId])

  // ── Cmd+scroll: cycle through all panes ───────────────────────────────────
  // Window-level capture: pane bundles are free to swallow wheel events (scroll
  // containment, the read-only overlay), and a listener on the tiling container
  // would then never see the gesture.
  //
  // ⌘+scroll does not arrive as `metaKey` on this host: it is delivered as a
  // zoom-style wheel event (`metaKey: false`, `ctrlKey: true`) and no `keydown`
  // for the Meta key is delivered at all, so the modifier has to be read off
  // the wheel event.
  //
  // One step, one pane. Measured on this host, a step is a burst of 15–23
  // events, one per frame, carrying 11px for a gentle swipe up to 81px for a
  // hard one — so no travel threshold can tell one step from several, and a
  // fixed one (100px) was simply never reached, which is why nothing moved.
  //
  // The first event of a step moves the focus, so a scroll always registers,
  // however slow or fast it is. The rest of the burst is ignored until the
  // step ends, which is when the wheel goes quiet, flips direction, or a new
  // push lands on the tail of the last one — the last case is what keeps
  // consecutive steps working while ⌘ stays held and momentum never pauses.
  useEffect(() => {
    const QUIET_MS = 50
    const TAIL_RATIO = 0.25
    let stepDir = 0
    let stepPeak = 0
    let lastMag = 0
    let lastStamp = 0
    const onWheel = (e: WheelEvent) => {
      if (!e.metaKey && !e.ctrlKey) return
      if (!useConnectionStore.getState().canEdit) return
      e.preventDefault()
      const mag = Math.abs(e.deltaY)
      if (mag === 0) return
      const dir = e.deltaY > 0 ? 1 : -1
      // The event's own timestamp, never the time the handler ran: moving the
      // focus re-renders the layout, and with many panes that delays the next
      // event past any quiet threshold, which then read as a new step and
      // walked through several panes per scroll.
      const gap = e.timeStamp - lastStamp
      lastStamp = e.timeStamp
      // One frame apart inside a burst (13–18ms measured); 67ms or more
      // between steps.
      const quiet = gap >= QUIET_MS
      const flipped = dir !== stepDir
      // A push on the tail: the burst had decayed well below its peak and the
      // next event is back at that peak, which only a new push does.
      const pushed = mag >= stepPeak && lastMag < stepPeak * TAIL_RATIO
      lastMag = mag
      if (!quiet && !flipped && !pushed) {
        if (mag > stepPeak) stepPeak = mag
        return
      }
      stepDir = dir
      stepPeak = mag
      cycleFocusedPane(dir)
    }
    window.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => window.removeEventListener('wheel', onWheel, { capture: true })
  }, [])

  // ── Custom pane drag (Cmd+click, drag handle, move, drop) ─────────────────
  // Hit-testing reads layout, so it runs at most once per animation frame;
  // the release flushes the last move so the drop lands on the final target.
  useEffect(() => {
    const startDrag = (paneId: number) => {
      if (!useConnectionStore.getState().canEdit) return
      const s = useLayoutStore.getState()
      s.setDragState({ wsIdx: s.focusedWs, paneId })
      useStatusBarStore.getState().setAppMode(AppMode.DRAGGING)
    }

    const onDown = (e: PointerEvent) => {
      if (e.metaKey) {
        const paneEl = (e.target as HTMLElement).closest<HTMLElement>('[data-pane-id]')
        if (!paneEl) return
        e.stopPropagation()
        e.preventDefault()
        startDrag(parseInt(paneEl.dataset.paneId!))
        return
      }
      const handle = (e.target as HTMLElement).closest<HTMLElement>('[data-drag-handle]')
      if (!handle) return
      const paneEl = handle.closest<HTMLElement>('[data-pane-id]')
      if (!paneEl) return
      e.preventDefault()
      startDrag(parseInt(paneEl.dataset.paneId!))
    }

    let frame = 0
    let pending: PointerEvent | null = null

    const flush = () => {
      frame = 0
      const e = pending
      pending = null
      if (!e) return
      const s = useLayoutStore.getState()
      if (!s.dragState) return

      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null
      const paneEl = el?.closest<HTMLElement>('[data-pane-id]') ?? null

      if (!paneEl) {
        s.setDragTarget(null)
        return
      }

      const rect = paneEl.getBoundingClientRect()
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top
      const { width: w, height: h } = rect

      let zone: DropZone
      if (x < w * 0.25 && y > h * 0.15 && y < h * 0.85) {
        zone = 'left'
      } else if (x > w * 0.75 && y > h * 0.15 && y < h * 0.85) {
        zone = 'right'
      } else if (y < h * 0.5) {
        zone = 'top'
      } else {
        zone = 'bottom'
      }

      const session = s.sessions[s.focusedWs]
      const targetPaneId = parseInt(paneEl.dataset.paneId!)
      // Floating panes are not drop targets: they own no column to dock into.
      const targetPane = session
        ? getActivePanes(session).find(p => p.id === targetPaneId && !isFloating(p))
        : undefined

      if (targetPane) {
        s.setDragTarget({
          wsIdx: s.focusedWs,
          columnId: targetPane.columnId,
          rowIdx: targetPane.rowIndex,
          zone,
        })
      }
    }

    const onMove = (e: PointerEvent) => {
      if (!useLayoutStore.getState().dragState) return
      pending = e
      if (!frame) frame = requestAnimationFrame(flush)
    }

    const onUp = () => {
      if (frame) {
        cancelAnimationFrame(frame)
        flush()
      }
      const s = useLayoutStore.getState()
      if (!s.dragState) return
      s.dropPane()
      useStatusBarStore.getState().setAppMode(AppMode.NORMAL)
    }

    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [])

  // ── Resize handlers ────────────────────────────────────────────────────────

  const handlePaneResizeStart = useCallback((
    e: React.PointerEvent,
    paneId: number,
    columnId: number,
  ) => {
    if (viewer) return
    if (e.button !== 0) return
    const state = useLayoutStore.getState()
    const session = state.sessions[state.focusedWs]
    if (!session) return
    const colPanes = getColumnPanes(getActivePanes(session), columnId)
    // Pointer capture keeps the drag alive when the pointer crosses into a
    // pane's iframe (a browser page) or leaves the window. Without it those
    // moves go to the iframe's own document and the resize silently stops.
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch { /* the pointer was already released */ }
    setPaneResizeDrag({
      wsIdx: state.focusedWs,
      paneId,
      columnId,
      startY: e.clientY,
      startHeights: colPanes.map(p => p.height),
    })
  }, [setPaneResizeDrag, viewer])

  const handleColumnResizeStart = useCallback((
    e: React.PointerEvent,
    wsIdx: number,
    columnId: number,
    startWidth: number,
  ) => {
    if (viewer) return
    if (e.button !== 0) return
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch { /* the pointer was already released */ }
    setColumnResizeDrag({ wsIdx, columnId, startX: e.clientX, startWidth })
  }, [setColumnResizeDrag, viewer])

  // ── Context menu handler ──────────────────────────────────────────────────

  const handleContextMenu = useCallback((
    e: React.MouseEvent,
    pane: Pane,
    extra?: { targetPath?: string },
  ) => {
    showPaneContextMenu(e, pane, extra)
  }, [])

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="relative h-full w-full overflow-clip" ref={containerRef}>
      {sessions.length === 0 && (
        <div className="flex h-full w-full items-center justify-center">
          <ZemDotGlyph />
        </div>
      )}
      {sessions.map((w, wsIdx) => (
        w.tabs.map(tab => {
          const isActive = wsIdx === focusedWs && tab.id === (w.focusedTabId ?? w.tabs[0]?.id)
          return (
            <SessionTiling
              key={tab.id}
              session={w}
              tab={tab}
              wsIdx={wsIdx}
              isActive={isActive}
              focusedPaneId={isActive ? focusedPaneId : null}
              theme={theme}
              appTheme={appTheme}
              dragState={isActive ? dragState : null}
              dragTarget={isActive ? dragTarget : null}
              isResizing={isActive && isResizing}
              resizingPaneIds={isActive ? resizingPaneIds : EMPTY_RESIZE_IDS}
              columnResizeId={isActive ? (columnResizeDrag?.columnId ?? null) : null}
              showPaneHeaders={showPaneHeaders}
              layoutAnimations={layoutAnimations}
              singlePaneFullWidth={singlePaneFullWidth}
              floatingDefaultWidth={floatingDefaultWidth}
              floatingDefaultHeight={floatingDefaultHeight}
              isMobile={isMobile}
              viewer={viewer}
              onContextMenu={handleContextMenu}
              onPaneResizeStart={handlePaneResizeStart}
              onColumnResizeStart={handleColumnResizeStart}
              onFocus={focusPaneById}
            />
          )
        })
      ))}
      {/* While a resize is in flight, keep the pointer on this document. A
          browser pane is an iframe: without a shield over it, moving the
          pointer across its webview hands the events to the page inside and
          the resize stops mid-drag. Pointer capture usually covers this too,
          but the shield also covers the first frame before React commits the
          drag state, and gives the drag one stable cursor over every pane. */}
      {isResizing && (
        <div
          aria-hidden
          data-pane-resize-shield
          className="fixed inset-0 touch-none select-none"
          style={{ cursor: paneResizeDrag ? 'row-resize' : 'col-resize', zIndex: 200 }}
        />
      )}
    </div>
  )
}

/**
 * The grid rect handed to a floating tile. The tile ignores it — it places
 * itself from its own rectangle — but the prop is required.
 */
const FLOAT_TILE_RECT: PaneRect = { left: 0, top: 0, width: 100, height: 100, isLastInColumn: true }
const EMPTY_RESIZE_IDS = new Set<number>()

/**
 * One session's tiles. Memoized so a drag or resize in the focused session
 * leaves every other session's subtree alone, and the tile rects are computed
 * once per (columns, panes) pair instead of on every render.
 */
const SessionTiling = memo(function SessionTiling({
  session,
  tab,
  wsIdx,
  isActive,
  focusedPaneId,
  theme,
  appTheme,
  dragState,
  dragTarget,
  isResizing,
  resizingPaneIds,
  columnResizeId,
  showPaneHeaders,
  layoutAnimations,
  singlePaneFullWidth,
  floatingDefaultWidth,
  floatingDefaultHeight,
  isMobile,
  viewer,
  onContextMenu,
  onPaneResizeStart,
  onColumnResizeStart,
  onFocus,
}: {
  session: Session
  tab: Tab
  wsIdx: number
  isActive: boolean
  focusedPaneId: number | null
  theme: PaneTheme
  appTheme: PaneAppTheme
  dragState: DragState | null
  dragTarget: PaneDragTarget | null
  isResizing: boolean
  resizingPaneIds: Set<number>
  columnResizeId: number | null
  showPaneHeaders: boolean
  layoutAnimations: boolean
  singlePaneFullWidth: boolean
  floatingDefaultWidth: number
  floatingDefaultHeight: number
  isMobile: boolean
  viewer: boolean
  onContextMenu: (e: React.MouseEvent, pane: Pane, extra?: { targetPath?: string }) => void
  onPaneResizeStart: (e: React.PointerEvent, paneId: number, columnId: number) => void
  onColumnResizeStart: (e: React.PointerEvent, wsIdx: number, columnId: number, startWidth: number) => void
  onFocus: (paneId: number) => void
}) {
  const layoutType = tab.layoutType ?? 'tiling'
  const floatingEngine = layoutType === 'floating'
  const columns = tab.columns
  const allPanes = tab.panes
  // Floating panes are drawn in their own layer; minimized ones are out of the
  // layout entirely — the tab bar parks them until they are restored.
  const floatingPanes = useMemo(
    () => allPanes.filter(p => isFloating(p) && !isMinimized(p)).sort((a, b) => a.id - b.id),
    [allPanes],
  )
  const panes = useMemo(
    // DOM order must not follow layout order: React moves keyed children when
    // a drop changes their order, and moving an iframe in the DOM reloads the
    // page it is showing. Tiles are absolutely positioned (and floats carry
    // their own z), so a stable id order is safe and keeps a browser pane's
    // frame mounted through a column/row change.
    () => allPanes.filter(p => !isFloating(p) && !isMinimized(p)).sort((a, b) => a.id - b.id),
    [allPanes],
  )
  // Every tile the desktop grid draws, docked and floating alike, as one keyed
  // list. A pane that floats or docks then keeps its element — only its props
  // change — so the pane inside it is never remounted and never reloads.
  const tiles = useMemo(
    () => allPanes.filter(p => !isMinimized(p)).sort((a, b) => a.id - b.id),
    [allPanes],
  )
  const fullWidthSinglePane = singlePaneFullWidth && panes.length === 1
  const layout = useMemo(
    () => computePaneLayout(columns, panes, singlePaneFullWidth),
    [columns, panes, singlePaneFullWidth],
  )
  const defaultFloat = useMemo(
    () => ({ x: 0.08, y: 0.08, w: floatingDefaultWidth, h: floatingDefaultHeight, z: 1 }),
    [floatingDefaultWidth, floatingDefaultHeight],
  )
  // The grid's own width, in percent of the tab. The tiles are drawn above the
  // scroller, so the scroller needs a box this wide to keep its scroll range.
  const gridWidthPct = useMemo(() => {
    let max = 100
    for (const rect of layout.values()) max = Math.max(max, rect.left + rect.width)
    return max
  }, [layout])
  // Every tile portals into the layer, docked and floating alike, so a pane
  // that floats or docks keeps its element: the layout transition animates it
  // and the pane inside is never remounted. The hosts mount with the grid.
  const [scrollerEl, setScrollerEl] = useState<HTMLDivElement | null>(null)
  const [floatHost, setFloatHost] = useState<HTMLDivElement | null>(null)

  // Which panes were floating on the last commit, so a dock can be told apart
  // from a pane that was closed while floating.
  const floatingIdsRef = useRef<Set<number>>(new Set())
  // The tile a dock reveal is scrolling to, and the timer that unpins it once
  // the grid has settled.
  const revealRef = useRef<{ el: HTMLElement; timer: number } | null>(null)

  const endReveal = useCallback(() => {
    const reveal = revealRef.current
    if (!reveal) return
    revealRef.current = null
    window.clearTimeout(reveal.timer)
    reveal.el.removeAttribute('data-docking')
    reveal.el.style.removeProperty('--grid-scroll-x')
  }, [])

  // Docked tiles and the grid chrome follow the scroller's horizontal scroll
  // through `--grid-scroll-x`, written straight to the layer so a scroll never
  // re-renders React. `data-grid-scrolling` turns the layout transition off
  // while it lasts, or every docked tile would ease after the scroll.
  useEffect(() => {
    if (!scrollerEl || !floatHost) return
    floatHost.style.setProperty('--grid-scroll-x', `${scrollerEl.scrollLeft}px`)
    let idle = 0
    const onScroll = () => {
      floatHost.style.setProperty('--grid-scroll-x', `${scrollerEl.scrollLeft}px`)
      floatHost.setAttribute('data-grid-scrolling', '')
      window.clearTimeout(idle)
      idle = window.setTimeout(() => floatHost.removeAttribute('data-grid-scrolling'), 150)
      // A reveal holds its tile at the scroll position the grid is heading for;
      // the tile is unpinned once the grid stops moving.
      const reveal = revealRef.current
      if (reveal) {
        window.clearTimeout(reveal.timer)
        reveal.timer = window.setTimeout(endReveal, 150)
      }
    }
    scrollerEl.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      scrollerEl.removeEventListener('scroll', onScroll)
      window.clearTimeout(idle)
      endReveal()
    }
  }, [scrollerEl, floatHost, endReveal])

  // A pane that docks lands at its tiling position, which the grid may have
  // scrolled past. When it is the focused pane the grid scrolls there, so the
  // pane comes into view; any other dock leaves the scroll where it is.
  useLayoutEffect(() => {
    const previous = floatingIdsRef.current
    const current = new Set<number>()
    for (const pane of allPanes) if (pane.layoutState?.float) current.add(pane.id)
    floatingIdsRef.current = current
    if (!scrollerEl || !floatHost) return
    for (const id of previous) {
      if (current.has(id) || id !== focusedPaneId) continue
      const pos = layout.get(id)
      const tile = floatHost.querySelector<HTMLElement>(`[data-pane-tile-id="${id}"]`)
      if (!pos || !tile) continue
      const width = scrollerEl.clientWidth
      const left = (pos.left / 100) * width
      const right = ((pos.left + pos.width) / 100) * width
      const max = Math.max(0, scrollerEl.scrollWidth - width)
      let next = scrollerEl.scrollLeft
      if (left < next) next = left
      else if (right > next + width) next = right - width
      next = Math.min(max, Math.max(0, next))
      if (next === scrollerEl.scrollLeft) continue
      // A docked tile's `left` subtracts the grid's scroll, so the tile is
      // pinned to the position the grid is heading for: the grid scrolls
      // smoothly underneath while the tile glides to where its slot will be,
      // instead of chasing the scroll frame by frame.
      endReveal()
      tile.setAttribute('data-docking', '')
      tile.style.setProperty('--grid-scroll-x', `${next}px`)
      revealRef.current = { el: tile, timer: window.setTimeout(endReveal, 500) }
      scrollerEl.scrollTo({ left: next, behavior: layoutAnimations ? 'smooth' : 'instant' })
    }
  }, [allPanes, focusedPaneId, layout, scrollerEl, floatHost, layoutAnimations, endReveal])

  return (
    <div
      data-p-idx={wsIdx}
      data-tab-id={tab.id}
      className={cn(
        'w-full h-full relative',
        !isActive && 'pointer-events-none hidden',
      )}
    >
      {layoutType !== 'tiling' && layoutType !== 'floating' ? (
        (() => {
          const Renderer = layoutRegistry.get(layoutType)
          if (Renderer) return <Renderer tabId={tab.id} />
          return (
            <LayoutFallback
              reason={`This tab uses the “${layoutType}” layout. Install the matching layout extension to render it.`}
            />
          )
        })()
      ) : isMobile && !floatingEngine ? (
        <MobileTilingLayout
          session={session}
          tab={tab}
          isActive={isActive}
          focusedPaneId={focusedPaneId}
          theme={theme}
          appTheme={appTheme}
          dragState={dragState}
          dragTarget={dragTarget}
          isResizing={isResizing}
          onContextMenu={onContextMenu}
          onPaneResizeStart={onPaneResizeStart}
          onFocus={onFocus}
          viewer={viewer}
        />
      ) : (
        <>
        <div
          ref={setScrollerEl}
          data-tiling-scroll-container
          className="absolute inset-0 rounded-lg overflow-x-hidden overflow-y-clip"
        >
          {/* overflow-y-clip (not hidden): hidden boxes are still scrollable
              programmatically, so a pane's scrollIntoView could move the grid.
              x stays scrollable for scrollFocusedColumnIntoView. */}
          {columns.length < 1 && panes.length === 0 && floatingPanes.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
              <span>no panes in this tab.</span>
            </div>
          )}

          {/* The tiles are drawn in the layer below, so the scroller keeps its
              horizontal range through a box as wide as the grid. */}
          <div aria-hidden className="pointer-events-none h-full" style={{ width: `${gridWidthPct}%` }} />
        </div>

        {/* Every tile lives in this layer, docked and floating alike: a pane
            that floats or docks keeps its element, so the layout transition
            animates it and the pane inside is never remounted. Docked tiles
            subtract the grid's scroll; floats stay at the same screen fraction
            while the grid scrolls underneath them. */}
        <div
          ref={setFloatHost}
          data-tiling-float-layer
          className="pointer-events-none absolute inset-0 z-40 overflow-visible rounded-lg"
        >
          {/* Grid chrome: drop zones and column handles. It scrolls with the
              grid, and sits above docked tiles (z-20) but below floats. */}
          <div
            className="pointer-events-none absolute inset-0 z-20"
            style={{ transform: 'translateX(calc(-1 * var(--grid-scroll-x, 0px)))' }}
          >
            {/* Full-height left/right drop zone indicators */}
            {dragState && dragTarget && dragTarget.wsIdx === wsIdx && (dragTarget.zone === 'left' || dragTarget.zone === 'right') && (() => {
              const targetColIdx = columns.findIndex(c => c.id === dragTarget.columnId)
              const targetColPanes = panes.filter(p => p.columnId === dragTarget.columnId)
              if (targetColPanes.length === 0) return null
              const targetPos = layout.get(targetColPanes[0]!.id)
              if (!targetPos) return null
              const xStart = columns.slice(0, targetColIdx).reduce((s, c) => s + c.width, 0) * 100
              const xEnd = xStart + targetPos.width

              return (
                <div
                  key={`drop-${dragTarget.columnId}-${dragTarget.zone}`}
                  className={cn(
                    'absolute top-0 bottom-0 z-30 pointer-events-none bg-primary/5',
                    layoutAnimations && 'transition-opacity duration-100',
                    dragTarget.zone === 'left' ? 'w-1/4' : 'w-1/4',
                  )}
                  style={{
                    left: dragTarget.zone === 'left' ? `${xStart}%` : undefined,
                    right: dragTarget.zone === 'right' ? `${100 - xEnd}%` : undefined,
                  }}
                />
              )
            })()}

            {/* Column resize handles. A lone full-width pane has no width to
                drag — its stored column width is ignored while it is stretched. */}
            {!floatingEngine && !fullWidthSinglePane && columns.map((col, i) => {
              const x = columns.slice(0, i + 1).reduce((s, c) => s + c.width, 0) * 100
              return (
                <ColumnResizeHandle
                  key={`resize-${col.id}`}
                  leftPct={x}
                  wsIdx={wsIdx}
                  columnId={col.id}
                  startWidth={col.width}
                  onResizeStart={onColumnResizeStart}
                />
              )
            })}
          </div>
        </div>

        {scrollerEl && floatHost && tiles.map(pane => {
          const float = floatingEngine
            ? (pane.layoutState?.float ?? defaultFloat)
            : (pane.layoutState?.float ?? null)
          const pos = float ? FLOAT_TILE_RECT : layout.get(pane.id)
          if (!pos) return null
          // A floating pane is not a drop target: it owns no column to dock
          // into.
          const drop = float ? null : paneDropState(pane, dragState, dragTarget)
          const paneResizing = resizingPaneIds.has(pane.id) || (columnResizeId != null && pane.columnId === columnResizeId)
          return createPortal(
            <PaneItem
              pane={pane}
              pos={pos}
              float={float}
              flush={floatingEngine}
              wsId={session.id}
              isActive={isActive}
              isFocused={pane.id === focusedPaneId}
              theme={theme}
              appTheme={appTheme}
              showDropIndicators={drop?.showIndicators ?? false}
              dropZone={drop?.dropZone ?? null}
              isResizing={paneResizing}
              // A floating pane always keeps its header: it is the only way
              // to move, dock or restore it.
              showHeader={float ? true : showPaneHeaders}
              onContextMenu={onContextMenu}
              onPaneResizeStart={onPaneResizeStart}
              onFocus={onFocus}
              viewer={viewer}
            />,
            floatHost,
            String(pane.id),
          )
        })}
        </>
      )}

      {/* Floating panes sit above the mobile column pages, positioned by their
          own server-owned rectangle. The desktop grid draws them in its own
          tile list, so a pane keeps its element through a float toggle. */}
      {isMobile && !floatingEngine && floatingPanes.map(pane => (
        <PaneItem
          key={pane.id}
          pane={pane}
          pos={FLOAT_TILE_RECT}
          float={pane.layoutState?.float ?? null}
          wsId={session.id}
          isActive={isActive}
          isFocused={pane.id === focusedPaneId}
          theme={theme}
          appTheme={appTheme}
          showDropIndicators={false}
          dropZone={null}
          isResizing={false}
          showHeader
          onContextMenu={onContextMenu}
          onPaneResizeStart={onPaneResizeStart}
          onFocus={onFocus}
          viewer={viewer}
        />
      ))}
    </div>
  )
})
