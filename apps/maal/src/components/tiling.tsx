import React, { useRef, useEffect, useState, useCallback, useMemo } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { cn } from '@/lib/utils'
import { useTilingStore, type DropZone, type Pane, getActivePanes, getActiveColumns } from '@/store/tiling-store'
import { layoutShortcuts, getPaneShortcuts } from '@/lib/shortcuts'
import { createPane } from '@/lib/queries'
import { PaneViewRenderer } from './pane-views'
import { PaneContextMenu } from './pane-context-menu'
import { TabBar } from './tab-bar'
import { StatusBar } from './status-bar'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getColumnPanes(panes: Pane[], columnId: string): Pane[] {
  return panes
    .filter(p => p.columnId === columnId)
    .sort((a, b) => a.rowIndex - b.rowIndex)
}

type PaneRect = { left: number; top: number; width: number; height: number; isLastInColumn: boolean }

function computePaneLayout(
  columns: { id: string; width: number }[],
  panes: Pane[],
): Map<number, PaneRect> {
  const layout = new Map<number, PaneRect>()

  let xOffset = 0
  for (const col of columns) {
    const colPanes = getColumnPanes(panes, col.id)
    const totalH = colPanes.reduce((s, p) => s + p.height, 0) || 1
    let yOffset = 0

    colPanes.forEach((pane, ri) => {
      const hPct = (pane.height / totalH) * 100
      layout.set(pane.id, {
        left: xOffset,
        top: yOffset,
        width: col.width * 100,
        height: hPct,
        isLastInColumn: ri === colPanes.length - 1,
      })
      yOffset += hPct
    })
    xOffset += col.width * 100
  }
  return layout
}

// ─── Shared types ─────────────────────────────────────────────────────────────

type PaneTheme = {
  activePaneOpacity: number
  inactivePaneOpacity: number
  borderSize: number
  activeBorderColor: string
  inactiveBorderColor: string
  paneBackgroundColor: string
}

type DragInfo = {
  dragState: ReturnType<typeof useTilingStore.getState>['dragState']
  dragTarget: ReturnType<typeof useTilingStore.getState>['dragTarget']
  paneResizeDrag: ReturnType<typeof useTilingStore.getState>['paneResizeDrag']
}

// ─── PaneItem ────────────────────────────────────────────────────────────────

function PaneItem({
  pane,
  pos,
  wsId,
  isActive,
  isFocused,
  pad,
  theme,
  drag,
  onContextMenu,
  onPaneResizeStart,
  onFocus,
}: {
  pane: Pane
  pos: PaneRect
  wsId: number
  isActive: boolean
  isFocused: boolean
  pad: number
  theme: PaneTheme
  drag: DragInfo
  onContextMenu: (e: React.MouseEvent, pane: Pane, extra?: { targetPath?: string }) => void
  onPaneResizeStart: (e: React.MouseEvent, paneId: number, columnId: string) => void
  onFocus: (paneId: number) => void
}) {
  const { dragState, dragTarget, paneResizeDrag } = drag
  const isResizing = paneResizeDrag !== null
  const isDropTarget = dragTarget?.columnId === pane.columnId && dragTarget?.rowIdx === pane.rowIndex
  console.log({ pos })
  return (
    <div
      data-pane-id={pane.id}
      data-column-id={pane.columnId}
      className="absolute overflow-hidden rounded-lg"
      style={{
        left: `${pos.left}%`,
        top: `${pos.top}%`,
        width: `${pos.width}%`,
        height: `${pos.height}%`,
        transition: isResizing ? 'none' : 'all 0.25s cubic-bezier(0.25, 1, 0.5, 1)',
      }}
    >

      {/* Drop zone indicators */}
      {dragState && (
        <div className="absolute inset-0 z-30 pointer-events-none rounded-lg overflow-hidden">
          {(['top', 'bottom'] as const).map(zone => (
            <div
              key={zone}
              className={cn(
                'absolute inset-x-0 h-1/4 transition-all duration-100',
                zone === 'top' ? 'top-0' : 'bottom-0',
                isDropTarget && dragTarget?.zone === zone
                  ? `bg-blue-500/20 ${zone === 'top' ? 'border-b-2' : 'border-t-2'} border-blue-500`
                  : '',
              )}
            />
          ))}
        </div>
      )}

      <div
        className={cn(
          'w-full h-full overflow-hidden  relative',
          isFocused ? 'shadow-xl' : 'shadow-none',
        )}
        style={{
          padding: pad
        }}
        onClick={() => onFocus(pane.id)}
        onContextMenu={e => {
          if (!isActive) return
          e.preventDefault()
          e.stopPropagation()
          const row = (e.target as HTMLElement).closest<HTMLElement>('[data-path]')
          onContextMenu(e, pane, row ? { targetPath: row.dataset.path } : undefined)
        }}
      >
        <div
          className='w-full h-full rounded-lg'
          style={{
            opacity: isFocused ? theme.activePaneOpacity / 100 : theme.inactivePaneOpacity / 100,
            borderWidth: theme.borderSize > 0 ? `${theme.borderSize}px` : '0px',
            borderStyle: 'solid',
            borderColor: isFocused ? theme.activeBorderColor : theme.inactiveBorderColor,
            ...(theme.paneBackgroundColor ? { backgroundColor: theme.paneBackgroundColor } : {}),
          }}

        >
          <PaneViewRenderer
            kind={pane.kind}
            paneId={pane.id}
            isFocused={isFocused}
            sessionId={String(wsId)}
          />
        </div>
      </div>

      {/* Drag handle (top-left corner) */}
      <div
        data-drag-handle
        className="absolute top-1 left-1 z-20 w-5 h-5 flex items-center justify-center rounded opacity-0 hover:opacity-100 transition-opacity cursor-grab active:cursor-grabbing hover:bg-white/10"
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
          <circle cx="3" cy="3" r="1.2" />
          <circle cx="9" cy="3" r="1.2" />
          <circle cx="3" cy="6" r="1.2" />
          <circle cx="9" cy="6" r="1.2" />
          <circle cx="3" cy="9" r="1.2" />
          <circle cx="9" cy="9" r="1.2" />
        </svg>
      </div>

      {/* Pane resize handle (bottom) */}
      {!pos.isLastInColumn && (
        <div
          className="absolute bottom-0 left-0 right-0 h-2 z-20 cursor-row-resize hover:bg-white/10 transition-colors rounded"
          onMouseDown={e => {
            e.preventDefault()
            e.stopPropagation()
            onPaneResizeStart(e, pane.id, pane.columnId)
          }}
        />
      )}
    </div>
  )
}

// ─── Column resize handles ────────────────────────────────────────────────────

function ColumnResizeHandle({
  leftPct,
  wsIdx,
  columnId,
  startWidth,
  onResizeStart,
}: {
  leftPct: number
  wsIdx: number
  columnId: string
  startWidth: number
  onResizeStart: (e: React.MouseEvent, wsIdx: number, columnId: string, startWidth: number) => void
}) {
  return (
    <div
      className="absolute top-0 bottom-0 w-2 cursor-col-resize z-20 hover:bg-white/10 transition-colors rounded"
      style={{ left: `calc(${leftPct}% - 1px)` }}
      onMouseDown={e => {
        e.preventDefault()
        onResizeStart(e, wsIdx, columnId, startWidth)
      }}
    />
  )
}

// ─── TilingLayout ─────────────────────────────────────────────────────────────

export default function TilingLayout() {
  const {
    workspaces, focusedWs, focusedPaneId,
    padding,
    borderSize, activeBorderColor, inactiveBorderColor,
    activePaneOpacity, inactivePaneOpacity, paneBackgroundColor,
    paneResizeDrag, columnResizeDrag,
    focusPaneById,
    tabBarMode, statusBarMode,
    setPaneResizeDrag, setColumnResizeDrag, applyPaneResize, applyColumnResize,
    dragState, dragTarget,
  } = useTilingStore()

  const containerRef = useRef<HTMLDivElement>(null)
  const [hoveredWs, setHoveredWs] = useState<number | null>(null)
  const [hoveredStatusBar, setHoveredStatusBar] = useState<boolean>(false)

  const [ctxMenu, setCtxMenu] = useState<{
    x: number; y: number;
    wsIdx: number; columnId: string; rowIdx: number; paneId: number; paneKind: string;
    targetPath?: string;
  } | null>(null)

  const theme: PaneTheme = useMemo(() => ({
    activePaneOpacity,
    inactivePaneOpacity,
    borderSize,
    activeBorderColor,
    inactiveBorderColor,
    paneBackgroundColor,
  }), [activePaneOpacity, inactivePaneOpacity, borderSize, activeBorderColor, inactiveBorderColor, paneBackgroundColor])

  const drag: DragInfo = useMemo(() => ({
    dragState,
    dragTarget,
    paneResizeDrag,
  }), [dragState, dragTarget, paneResizeDrag])

  // ── Mouse resize ─────────────────────────────────────────────────────────────
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (paneResizeDrag) {
        const { wsIdx, paneId, columnId, startY, startHeights } = paneResizeDrag
        const state = useTilingStore.getState()
        const ws = state.workspaces[wsIdx]
        if (!ws) return
        const colPanes = getColumnPanes(getActivePanes(ws), columnId)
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
      useTilingStore.getState().flushResizePersists()
      setPaneResizeDrag(null)
      setColumnResizeDrag(null)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [paneResizeDrag, columnResizeDrag, applyPaneResize, applyColumnResize, setPaneResizeDrag, setColumnResizeDrag])

  // ── Keyboard shortcuts ────────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey) return
      if (e.defaultPrevented) return

      const allShortcuts = [...getPaneShortcuts(), ...layoutShortcuts]
      for (const s of allShortcuts) {
        if (!s.match(e)) continue
        e.preventDefault()
        s.action(e)
        return
      }
    }

    const onNewTile = (e: Event) => {
      const kind = (e as CustomEvent).detail?.kind ?? 'terminal'
      const state = useTilingStore.getState()
      const ws = state.workspaces[state.focusedWs]
      if (!ws) return
      const newColId = Math.random().toString(36).slice(2, 10)
      createPane({
        tab_id: ws.id,
        kind,
        name: "",
        width: 0.5,
        height: 1,
        position: getActiveColumns(ws).length,
        column_idx: getActiveColumns(ws).length,
        row_idx: 0,
      }).then(created => {
        useTilingStore.getState().focusNewPane(ws.id, newColId, 0, created.id)
      }).catch(() => { })
    }

    window.addEventListener('keydown', onKey)
    window.addEventListener('pane:new-tile', onNewTile)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pane:new-tile', onNewTile)
    }
  }, [])

  // ── Scroll carousel to focused workspace ──
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const target = focusedWs * container.clientHeight
    container.scrollTo({ top: target, behavior: 'smooth' })
  }, [focusedWs])

  // ── Scroll focused pane into view within its workspace ──
  useEffect(() => {
    if (!focusedPaneId) return
    const selector = `[data-pane-id="${focusedPaneId}"]`
    const el = document.querySelector<HTMLElement>(selector)
    if (el) {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
      return
    }
    // New pane may not be in DOM yet — wait for it
    const container = containerRef.current
    if (!container) return
    let disposed = false
    const observer = new MutationObserver(() => {
      if (disposed) return
      const found = container.querySelector<HTMLElement>(selector)
      if (found) {
        observer.disconnect()
        found.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
      }
    })
    observer.observe(container, { childList: true, subtree: true })
    return () => { disposed = true; observer.disconnect() }
  }, [focusedPaneId])

  // ── Cmd+scroll: cycle through all panes ───────────────────────────────────
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (!e.metaKey) return
      e.preventDefault()
      const direction = e.deltaY > 0 ? 1 : -1
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      if (!w) return
      const ids = getActivePanes(w).map(p => p.id)
      if (!ids.length) return
      const cur = ids.indexOf(s.focusedPaneId ?? -1)
      if (cur === -1) return
      const next = cur + direction
      if (next < 0 || next >= ids.length) return
      s.focusPaneById(ids[next]!)
    }
    const container = containerRef.current
    if (!container) return
    container.addEventListener('wheel', onWheel, { passive: false })
    return () => container.removeEventListener('wheel', onWheel)
  }, [])

  // ── Custom pane drag (Cmd+click, drag handle, move, drop) ─────────────────
  useEffect(() => {
    const startDrag = (paneId: number) => {
      const s = useTilingStore.getState()
      s.setDragState({ wsIdx: s.focusedWs, paneId })
    }

    const onDown = (e: PointerEvent) => {
      // Cmd+click on any pane
      if (e.metaKey) {
        const paneEl = (e.target as HTMLElement).closest<HTMLElement>('[data-pane-id]')
        if (!paneEl) return
        e.stopPropagation()
        e.preventDefault()
        startDrag(parseInt(paneEl.dataset.paneId!))
        return
      }
      // Drag handle click
      const handle = (e.target as HTMLElement).closest<HTMLElement>('[data-drag-handle]')
      if (!handle) return
      const paneEl = handle.closest<HTMLElement>('[data-pane-id]')
      if (!paneEl) return
      e.preventDefault()
      startDrag(parseInt(paneEl.dataset.paneId!))
    }

    const onMove = (e: PointerEvent) => {
      const s = useTilingStore.getState()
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

      const ws = s.workspaces[s.focusedWs]
      const targetPaneId = parseInt(paneEl.dataset.paneId!)
      const targetPane = ws ? getActivePanes(ws).find(p => p.id === targetPaneId) : undefined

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
      const s = useTilingStore.getState()
      if (!s.dragState) return
      s.dropPane()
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
    e: React.MouseEvent,
    paneId: number,
    columnId: string,
  ) => {
    const state = useTilingStore.getState()
    const ws = state.workspaces[state.focusedWs]
    if (!ws) return
    const colPanes = getColumnPanes(getActivePanes(ws), columnId)
    setPaneResizeDrag({
      wsIdx: state.focusedWs,
      paneId,
      columnId,
      startY: e.clientY,
      startHeights: colPanes.map(p => p.height),
    })
  }, [setPaneResizeDrag])

  const handleColumnResizeStart = useCallback((
    e: React.MouseEvent,
    wsIdx: number,
    columnId: string,
    startWidth: number,
  ) => {
    setColumnResizeDrag({ wsIdx, columnId, startX: e.clientX, startWidth })
  }, [setColumnResizeDrag])

  // ── Context menu handler ──────────────────────────────────────────────────

  const handleContextMenu = useCallback((
    e: React.MouseEvent,
    pane: Pane,
    extra?: { targetPath?: string },
  ) => {
    const state = useTilingStore.getState()
    setCtxMenu({
      x: e.clientX, y: e.clientY,
      wsIdx: state.focusedWs,
      columnId: pane.columnId,
      rowIdx: pane.rowIndex,
      paneId: pane.id,
      paneKind: pane.kind,
      targetPath: extra?.targetPath,
    })
  }, [])

  // ── Render ──────────────────────────────────────────────────────────────────

  const pad = padding * 2

  return (
    <div className="relative p-1 bg-playground h-full w-full overflow-y-auto overflow-x-hidden snap-y snap-mandatory scrollbar-none" ref={containerRef}>
      <AnimatePresence mode="sync">
        {workspaces.map((w, wsIdx) => {
          const isActive = wsIdx === focusedWs
          const layout = computePaneLayout(getActiveColumns(w), getActivePanes(w))

          return (
            <motion.div
              key={w.id}
              data-ws-idx={wsIdx}
              layout
              className={cn(
                'w-full h-full snap-start',
                tabBarMode === 'normal' ? 'flex flex-col' : 'relative',
                !isActive && 'pointer-events-none',
              )}
            >
              {/* Tab bar */}
              <TabBar
                workspaceId={w.id}
                tabs={w.tabs}
                focusedTabId={w.focusedTabId}
                mode={tabBarMode}
                hovered={hoveredWs === w.id}
                onHoverChange={(h) => setHoveredWs(h ? w.id : null)}
              />

              {/* Panes */}
              <div className={cn(
                'relative rounded-lg overflow-hidden',
                tabBarMode === 'normal' ? 'flex-1 min-h-0' : 'absolute inset-0',
              )}>
                {getActiveColumns(w).length < 1 && getActivePanes(w).length === 0 && (
                  <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
                    <span>no panes in this workspace.</span>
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
                      pad={pad}
                      theme={theme}
                      drag={drag}
                      onContextMenu={handleContextMenu}
                      onPaneResizeStart={handlePaneResizeStart}
                      onFocus={focusPaneById}
                    />
                  )
                })}

                {/* Column resize handles */}
                {getActiveColumns(w).slice(0, -1).map((col, i) => {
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

              {/* Status bar */}
              <StatusBar
                mode={statusBarMode}
                hovered={hoveredStatusBar}
                onHoverChange={setHoveredStatusBar}
              />
            </motion.div>
          )
        })}
      </AnimatePresence>

      <PaneContextMenu
        open={ctxMenu !== null}
        x={ctxMenu?.x ?? 0}
        y={ctxMenu?.y ?? 0}
        wsIdx={ctxMenu?.wsIdx ?? 0}
        columnId={ctxMenu?.columnId ?? ''}
        rowIdx={ctxMenu?.rowIdx ?? 0}
        paneId={ctxMenu?.paneId ?? 0}
        paneKind={(ctxMenu?.paneKind ?? 'terminal') as any}
        targetPath={ctxMenu?.targetPath}
        onClose={() => setCtxMenu(null)}
      />
    </div>
  )
}
