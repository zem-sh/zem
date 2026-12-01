import { useRef, useEffect, useCallback, useMemo } from 'react'
import { cn } from '@/lib/utils'
import { useLayoutStore, type DropZone, type Pane, getActivePanes, getActiveColumns, cycleFocusedPane } from '@/store/layout-store'
import { AppMode, useStatusBarStore } from '@/store/status-bar-store'
import { createPane, splitPane } from '@/lib/queries'
import { showPaneContextMenu } from '../pane-context-menu'
import { getColumnPanes, computePaneLayout } from '@/types/tiling'
import { PaneItem } from './pane-item'
import { ColumnResizeHandle } from './column-resize-handle'
import { useSettingsStore } from '@/store/settings-store'
import { useConnectionStore } from '@/store/connection-store'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { useActiveScopes, useFocusedPaneSync } from '@zem-sh/keybinding'
import { paneRegistry, type PaneAppTheme } from '@zem-sh/pane'
import { corePaneId } from '@/lib/core-extension'
import { useTheme } from '../theme-provider'
import { useThemeVariantStore } from '@/store/theme-store'
import { getThemeColors, terminalPaletteToVars, themeVariantToTerminalPalette } from '@/lib/theme'
import type { PaneTheme, DragInfo } from '@/types/tiling'
import { scrollElementIntoView } from '@/lib/scroll-element-into-view'
import { useSidebar } from '../ui/sidebar'
import { MobileTilingLayout } from './mobile-tiling-layout'

export default function TilingLayout() {
  const {
    sessions, focusedWs, focusedPaneId,
    paneResizeDrag, columnResizeDrag,
    focusPaneById,
    setPaneResizeDrag, setColumnResizeDrag, applyPaneResize, applyColumnResize, commitResize,
    dragState, dragTarget,
  } = useLayoutStore()
  const {
    activeBorderColor, inactiveBorderColor,
    activePaneOpacity, inactivePaneOpacity,
    borderSize, showPaneHeaders,
    layoutAnimations,
  } = useSettingsStore()
  const { resolvedTheme } = useTheme()
  const themeVariant = useThemeVariantStore(s => s.variant)
  const customColors = useThemeVariantStore(s => s.customColors)
  const viewer = !useConnectionStore((s) => s.canEdit)
  const { isMobile } = useSidebar()

  // The tiling layout owns the `workspace` scope while it's mounted: layout
  // bindings and pane-kind commands fire only when a session is actually on
  // screen (never on the welcome screen). Focused-pane id feeds the engine so
  // `pane`-scoped bindings can use it in Phase 4.
  useActiveScopes(getKeybindingEngine(), ['workspace'])
  useFocusedPaneSync(getKeybindingEngine(), focusedPaneId)

  const containerRef = useRef<HTMLDivElement>(null)
  const pendingPaneKindsRef = useRef(new Set<string>())

  const theme: PaneTheme = useMemo(() => ({
    activePaneOpacity,
    inactivePaneOpacity,
    borderSize,
    activeBorderColor,
    inactiveBorderColor,
  }), [activePaneOpacity, inactivePaneOpacity, borderSize, activeBorderColor, inactiveBorderColor])

  // The live app theme, handed to every pane so they can react to changes.
  // `colors` carries the fully resolved scheme — active variant variables with
  // the user's custom color overrides on top — so panes can match the app
  // chrome exactly without maintaining their own theme tables.
  const appTheme: PaneAppTheme = useMemo(() => ({
    mode: resolvedTheme,
    variant: themeVariant,
    colors: {
      ...getThemeColors(themeVariant, resolvedTheme),
      ...customColors,
      ...(terminalPaletteToVars(themeVariantToTerminalPalette[themeVariant]?.[resolvedTheme]
        ?? themeVariantToTerminalPalette.default[resolvedTheme])),
    },
  }), [resolvedTheme, themeVariant, customColors])

  const drag: DragInfo = useMemo(() => ({
    dragState,
    dragTarget,
    paneResizeDrag,
    columnResizeDrag,
  }), [dragState, dragTarget, paneResizeDrag, columnResizeDrag])

  // ── Pointer resize (mouse, pen and touch) ───────────────────────────────────
  useEffect(() => {
    if (!paneResizeDrag && !columnResizeDrag) return
    const onMove = (e: PointerEvent) => {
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
          applyPaneResize(wsIdx, paneId, a)
          applyPaneResize(wsIdx, colPanes[pi + 1]!.id, b)
        }
      }
      if (columnResizeDrag) {
        const { wsIdx, columnId, startX, startWidth } = columnResizeDrag
        const base = containerRef.current?.clientWidth ?? 800
        const delta = (e.clientX - startX) / base
        const width = Math.max(0.05, Math.min(1, startWidth + delta))
        applyColumnResize(wsIdx, columnId, width)
      }
    }
    const onUp = () => {
      commitResize()
      setPaneResizeDrag(null)
      setColumnResizeDrag(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [paneResizeDrag, columnResizeDrag, applyPaneResize, applyColumnResize, setPaneResizeDrag, setColumnResizeDrag, commitResize])

  // ── Pane creation from custom events ────────────────────────────────────────
  useEffect(() => {
    const onNewTile = (e: Event) => {
      const detail = (e as CustomEvent).detail as { kind?: unknown; params?: Record<string, unknown>; name?: unknown; wsId?: unknown } | undefined
      const kind = detail?.kind
      if (typeof kind !== 'string' || !kind) return
      const isPlainOpen = !detail?.params && !detail?.name
      if (isPlainOpen && pendingPaneKindsRef.current.has(kind)) return
      const paneId = corePaneId(kind)
      const params = detail?.params && typeof detail.params === 'object' ? detail.params : undefined
      const name = typeof detail?.name === 'string' ? detail.name : ''

      const state = useLayoutStore.getState()
      // An optional wsId targets a specific session (e.g. the sidebar's
      // per-session new-pane button); otherwise the focused one.
      const session = typeof detail?.wsId === 'number'
        ? state.sessions.find(s => s.id === detail.wsId)
        : state.sessions[state.focusedWs]
      if (!session) return

      const tabId = session.focusedTabId ?? session.tabs[0]?.id
      if (!tabId) return
      if (isPlainOpen) pendingPaneKindsRef.current.add(kind)
      const newWidth = useSettingsStore.getState().defaultPaneWidth
      createPane({
        tab_id: tabId,
        kind: paneId,
        name,
        width: newWidth,
        extra: params ? JSON.stringify(params) : undefined,
      }).then(created => {
        useLayoutStore.getState().focusNewPane(session.id, 0, 0, created.id)
      }).catch(() => { }).finally(() => {
        if (isPlainOpen) pendingPaneKindsRef.current.delete(kind)
      })
    }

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
      const detail = (e as CustomEvent).detail as { kind?: unknown } | undefined
      const kind = corePaneId(typeof detail?.kind === 'string' && detail.kind ? detail.kind : paneRegistry.defaultPaneId)

      const state = useLayoutStore.getState()
      const session = state.sessions[state.focusedWs]
      if (!session || !state.focusedPaneId) return
      const focusedPane = getActivePanes(session).find(p => p.id === state.focusedPaneId)
      if (!focusedPane) return

      const tabId = session.focusedTabId ?? session.tabs[0]?.id
      if (!tabId) return
      const colId = focusedPane.columnId
      const colPanes = getActivePanes(session).filter(p => p.columnId === colId)

      splitPane(tabId, focusedPane.id, kind).then(created => {
        useLayoutStore.getState().focusNewPane(session.id, colId, colPanes.length, created.id)
      }).catch(() => { })
    }

    const onClosePane = (e: Event) => {
      const paneId = (e as CustomEvent).detail?.paneId
      if (typeof paneId !== 'number') return
      import('@/lib/queries').then(({ deletePane }) => deletePane(paneId).catch(() => { }))
    }

    window.addEventListener('pane:new-tile', onNewTile)
    window.addEventListener('pane:new-tile-right', onNewTileRight)
    window.addEventListener('pane:split-down', onSplitDown)
    window.addEventListener('pane:close', onClosePane)
    return () => {
      window.removeEventListener('pane:new-tile', onNewTile)
      window.removeEventListener('pane:new-tile-right', onNewTileRight)
      window.removeEventListener('pane:split-down', onSplitDown)
      window.removeEventListener('pane:close', onClosePane)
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
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (!e.metaKey) return
      if (!useConnectionStore.getState().canEdit) return
      e.preventDefault()
      cycleFocusedPane(e.deltaY > 0 ? 1 : -1)
    }
    const container = containerRef.current
    if (!container) return
    container.addEventListener('wheel', onWheel, { passive: false })
    return () => container.removeEventListener('wheel', onWheel)
  }, [])

  // ── Custom pane drag (Cmd+click, drag handle, move, drop) ─────────────────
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

    const onMove = (e: PointerEvent) => {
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
      const targetPane = session ? getActivePanes(session).find(p => p.id === targetPaneId) : undefined

      if (targetPane) {
        s.setDragTarget({
          wsIdx: s.focusedWs,
          columnId: targetPane.columnId,
          rowIdx: targetPane.rowIndex,
          zone,
        })
      }
    }

    const onUp = () => {
      const s = useLayoutStore.getState()
      if (!s.dragState) return
      s.dropPane()
      useStatusBarStore.getState().setAppMode(AppMode.NORMAL)
    }

    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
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
    const state = useLayoutStore.getState()
    const session = state.sessions[state.focusedWs]
    if (!session) return
    const colPanes = getColumnPanes(getActivePanes(session), columnId)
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
      {sessions.map((w, wsIdx) => {
        const isActive = wsIdx === focusedWs
        const layout = computePaneLayout(getActiveColumns(w), getActivePanes(w))

        return (
          <div
            key={w.id}
            data-p-idx={wsIdx}
            className={cn(
              'w-full h-full relative',
              layoutAnimations && 'transition-all duration-200',
              !isActive && 'pointer-events-none hidden',
            )}
          >
            {isMobile ? (
              <MobileTilingLayout
                session={w}
                focusedPaneId={focusedPaneId}
                theme={theme}
                appTheme={appTheme}
                drag={drag}
                onContextMenu={handleContextMenu}
                onPaneResizeStart={handlePaneResizeStart}
                onFocus={focusPaneById}
                viewer={viewer}
              />
            ) : (
            <div data-tiling-scroll-container className="absolute inset-0 rounded-lg overflow-x-hidden overflow-y-clip">
              {/* overflow-y-clip (not hidden): hidden boxes are still scrollable
                  programmatically, so a pane's scrollIntoView could move the grid.
                  x stays scrollable for scrollFocusedColumnIntoView. */}
              {getActiveColumns(w).length < 1 && getActivePanes(w).length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
                  <span>no panes in this tab.</span>
                </div>
              )}

              {getActivePanes(w).map(pane => {
                const pos = layout.get(pane.id)
                if (!pos) return null

                return (
                  <PaneItem
                    key={pane.id}
                    pane={pane}
                    pos={pos}
                    wsId={w.id}
                    isActive={isActive}
                    isFocused={pane.id === focusedPaneId}
                    theme={theme}
                    appTheme={appTheme}
                    drag={drag}
                    showHeader={showPaneHeaders}
                    onContextMenu={handleContextMenu}
                    onPaneResizeStart={handlePaneResizeStart}
                    onFocus={focusPaneById}
                    viewer={viewer}
                  />
                )
              })}

              {/* Full-height left/right drop zone indicators */}
              {dragState && dragTarget && dragTarget.wsIdx === wsIdx && (dragTarget.zone === 'left' || dragTarget.zone === 'right') && (() => {
                const cols = getActiveColumns(w)
                const targetColIdx = cols.findIndex(c => c.id === dragTarget.columnId)
                const targetColPanes = getActivePanes(w).filter(p => p.columnId === dragTarget.columnId)
                if (targetColPanes.length === 0) return null
                const targetPos = layout.get(targetColPanes[0]!.id)
                if (!targetPos) return null
                const xStart = cols.slice(0, targetColIdx).reduce((s, c) => s + c.width, 0) * 100
                const xEnd = xStart + targetPos.width

                return (
                  <div
                    key={`drop-${dragTarget.columnId}-${dragTarget.zone}`}
                    className={cn(
                      cn(
                        'absolute top-0 bottom-0 z-30 pointer-events-none bg-primary/5',
                        layoutAnimations && 'transition-all duration-100',
                      ),
                      dragTarget.zone === 'left' ? 'w-1/4' : 'w-1/4',
                    )}
                    style={{
                      left: dragTarget.zone === 'left' ? `${xStart}%` : undefined,
                      right: dragTarget.zone === 'right' ? `${100 - xEnd}%` : undefined,
                    }}
                  />
                )
              })()}

              {/* Column resize handles */}
              {getActiveColumns(w).map((col, i) => {
                const x = getActiveColumns(w).slice(0, i + 1).reduce((s, c) => s + c.width, 0) * 100
                return (
                  <ColumnResizeHandle
                    key={`resize-${col.id}`}
                    leftPct={x}
                    wsIdx={wsIdx}
                    columnId={col.id}
                    startWidth={col.width}
                    onResizeStart={handleColumnResizeStart}
                  />
                )
              })}
            </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
