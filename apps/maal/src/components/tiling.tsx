import React, { useRef, useEffect, useCallback, useMemo } from 'react'
import { cn } from '@/lib/utils'
import { useTilingStore, type DropZone, type Pane, getActivePanes, getActiveColumns } from '@/store/tiling-store'
import { layoutShortcuts, getPaneShortcuts } from '@/lib/shortcuts'
import { createPane, deletePane } from '@/lib/queries'
import { PaneViewRenderer, paneRegistry } from './pane-views'
import { showPaneContextMenu } from './pane-context-menu'
import { GripVertical, X, ChevronDown, Plus } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'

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
  columnResizeDrag: ReturnType<typeof useTilingStore.getState>['columnResizeDrag']
}

// ─── PaneHeader ─────────────────────────────────────────────────────────────

function PaneHeader({
  pane,
  isFocused,
  wsId,
  onFocus,
}: {
  pane: Pane
  isFocused: boolean
  wsId: number
  onFocus: (paneId: number) => void
}) {
  const Icon = paneRegistry.getIcon(pane.kind)
  const title = pane.title || paneRegistry.getTitle(pane.kind)
  const allPanes = paneRegistry.getAll()

  const handleNewPane = (kind: string) => {
    const s = useTilingStore.getState()
    const ws = s.workspaces[s.focusedWs]
    if (!ws) return
    const tab = ws.tabs.find(t => t.id === ws.focusedTabId) ?? ws.tabs[0]
    if (!tab) return
    const newColId = Math.random().toString(36).slice(2, 10)
    createPane({
      tab_id: tab.id,
      kind,
      name: '',
      width: 0.5,
      height: 1,
      position: getActiveColumns(ws).length,
      column_idx: getActiveColumns(ws).length,
      row_idx: 0,
    }).then(created => {
      useTilingStore.getState().focusNewPane(ws.id, newColId, 0, created.id)
    }).catch(() => {})
  }

  const handleSplitDown = (kind: string) => {
    const s = useTilingStore.getState()
    const ws = s.workspaces[s.focusedWs]
    if (!ws) return
    const tab = ws.tabs.find(t => t.id === ws.focusedTabId) ?? ws.tabs[0]
    if (!tab) return
    const colId = pane.columnId
    const colPanes = tab.panes.filter(p => p.columnId === colId)
    const totalPanesInColumn = colPanes.length
    const colIdx = tab.columns.findIndex(c => c.id === colId)
    createPane({
      tab_id: tab.id,
      kind,
      name: '',
      width: 1,
      height: 1,
      position: totalPanesInColumn,
      column_idx: colIdx,
      row_idx: totalPanesInColumn,
    }).then(created => {
      useTilingStore.getState().focusNewPane(ws.id, colId, totalPanesInColumn, created.id)
    }).catch(() => {})
  }

  return (
    <div
      className={cn(
        'flex items-center gap-1 px-1.5 h-7 shrink-0 select-none',
        isFocused ? 'text-foreground' : 'text-muted-foreground',
      )}
      onClick={() => onFocus(pane.id)}
    >
      {/* Drag handle */}
      <div
        data-drag-handle
        className="flex items-center justify-center w-5 h-5 rounded cursor-grab hover:bg-muted/50 shrink-0"
      >
        <GripVertical className="size-3" />
      </div>

      {/* Icon */}
      {Icon && <Icon className="size-3.5 shrink-0" />}

      {/* Title */}
      <span className="text-xs truncate flex-1 min-w-0">{title}</span>

      {/* New Pane button + dropdown */}
      <div className="flex items-center shrink-0">
        <button
          className="flex items-center justify-center w-5 h-5 rounded hover:bg-muted/50"
          onClick={(e) => {
            e.stopPropagation()
            handleNewPane('terminal')
          }}
          title="New Pane"
        >
          <Plus className="size-3" />
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="flex items-center justify-center w-3 h-5 rounded hover:bg-muted/50"
              onClick={(e) => e.stopPropagation()}
            >
              <ChevronDown className="size-2.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={2}>
            {allPanes.map(p => (
              <DropdownMenuItem
                key={p.kind}
                onClick={(e) => {
                  e.stopPropagation()
                  handleNewPane(p.kind)
                }}
              >
                <p.icon className="size-3.5" />
                <span>{p.title}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Split Down button + dropdown */}
      <div className="flex items-center shrink-0">
        <button
          className="flex items-center justify-center w-5 h-5 rounded hover:bg-muted/50"
          onClick={(e) => {
            e.stopPropagation()
            handleSplitDown('terminal')
          }}
          title="Split Down"
        >
          <svg className="size-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="3" width="18" height="8" rx="1" />
            <rect x="3" y="13" width="18" height="8" rx="1" />
          </svg>
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="flex items-center justify-center w-3 h-5 rounded hover:bg-muted/50"
              onClick={(e) => e.stopPropagation()}
            >
              <ChevronDown className="size-2.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={2}>
            {allPanes.map(p => (
              <DropdownMenuItem
                key={p.kind}
                onClick={(e) => {
                  e.stopPropagation()
                  handleSplitDown(p.kind)
                }}
              >
                <p.icon className="size-3.5" />
                <span>{p.title}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Close button */}
      <button
        className="flex items-center justify-center w-5 h-5 rounded hover:bg-muted/50 shrink-0"
        onClick={(e) => {
          e.stopPropagation()
          deletePane(pane.id).catch(() => {})
        }}
        title="Close Pane"
      >
        <X className="size-3" />
      </button>
    </div>
  )
}

// ─── PaneItem ────────────────────────────────────────────────────────────────

function PaneItem({
  pane,
  pos,
  wsId,
  isActive,
  isFocused,
  theme,
  drag,
  showHeader,
  onContextMenu,
  onPaneResizeStart,
  onFocus,
}: {
  pane: Pane
  pos: PaneRect
  wsId: number
  isActive: boolean
  isFocused: boolean
  theme: PaneTheme
  drag: DragInfo
  showHeader: boolean
  onContextMenu: (e: React.MouseEvent, pane: Pane, extra?: { targetPath?: string }) => void
  onPaneResizeStart: (e: React.MouseEvent, paneId: number, columnId: string) => void
  onFocus: (paneId: number) => void
}) {
  const { dragState, dragTarget, paneResizeDrag, columnResizeDrag } = drag
  const isResizing = paneResizeDrag !== null || columnResizeDrag !== null
  const isDropTarget = dragTarget?.columnId === pane.columnId && dragTarget?.rowIdx === pane.rowIndex
  const isSameColumn = dragState && dragTarget?.columnId === pane.columnId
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
        transition: isResizing ? 'none' : 'all 0.2s cubic-bezier(0.25, 1, 0.5, 1)',
      }}
    >

      {/* Drop zone indicators - only show top/bottom when dragging within same column */}
      {dragState && isSameColumn && (
        <div className="absolute inset-0 z-30 pointer-events-none rounded-lg overflow-hidden">
          <div
            className={cn(
              'absolute transition-all duration-100 top-0 left-0 right-0 h-1/4',
              isDropTarget && dragTarget?.zone === 'top' ? 'bg-primary/5' : '',
            )}
          />
          <div
            className={cn(
              'absolute transition-all duration-100 bottom-0 left-0 right-0 h-1/4',
              isDropTarget && dragTarget?.zone === 'bottom' ? 'bg-primary/5' : '',
            )}
          />
        </div>
      )}

      <div
        className={cn(
          'w-full h-full pr-3 pb-3 overflow-hidden  relative',
          isFocused ? 'shadow-xl' : 'shadow-none',
        )}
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
          className='w-full h-full rounded-lg flex flex-col overflow-hidden'
          style={{
            opacity: isFocused ? theme.activePaneOpacity / 100 : theme.inactivePaneOpacity / 100,
            borderWidth: theme.borderSize > 0 ? `${theme.borderSize}px` : '0px',
            borderStyle: 'solid',
            borderColor: isFocused ? theme.activeBorderColor : theme.inactiveBorderColor,
            ...(theme.paneBackgroundColor ? { backgroundColor: theme.paneBackgroundColor } : {}),
          }}

        >
          {showHeader && (
            <PaneHeader
              pane={pane}
              isFocused={isFocused}
              wsId={wsId}
              onFocus={onFocus}
            />
          )}
          <div className='flex-1 min-h-0 overflow-hidden'>
            <PaneViewRenderer
              kind={pane.kind}
              paneId={pane.id}
              isFocused={isFocused}
              sessionId={String(wsId)}
            />
          </div>
        </div>
      </div>

      {/* Pane resize handle (bottom) */}
      {!pos.isLastInColumn && (
        <div
          className="absolute bottom-0 left-2 right-4 h-2 z-20 cursor-row-resize hover:bg-white/5 transition-colors rounded"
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
      className="absolute top-2 bottom-4 w-2 cursor-col-resize z-20 hover:bg-white/5 transition-colors rounded"
      style={{ left: `calc(${leftPct}% - 8px)` }}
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
    borderSize, activeBorderColor, inactiveBorderColor,
    activePaneOpacity, inactivePaneOpacity, paneBackgroundColor,
    paneResizeDrag, columnResizeDrag,
    showPaneHeaders,
    focusPaneById,
    setPaneResizeDrag, setColumnResizeDrag, applyPaneResize, applyColumnResize,
    dragState, dragTarget,
  } = useTilingStore()

  const containerRef = useRef<HTMLDivElement>(null)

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
    columnResizeDrag,
  }), [dragState, dragTarget, paneResizeDrag, columnResizeDrag])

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
      const tabId = ws.focusedTabId ?? ws.tabs[0]?.id
      if (!tabId) return
      createPane({
        tab_id: tabId,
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
    showPaneContextMenu(e, pane, extra)
  }, [])

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="relative h-full w-full overflow-hidden" ref={containerRef}>
      {workspaces.map((w, wsIdx) => {
        const isActive = wsIdx === focusedWs
        const layout = computePaneLayout(getActiveColumns(w), getActivePanes(w))

        return (
          <div
            key={w.id}
            data-ws-idx={wsIdx}
            className={cn(
              'w-full h-full transition-all duration-200 relative',
              !isActive && 'pointer-events-none hidden',
            )}
          >
            {/* Panes */}
            <div className="absolute inset-0 rounded-lg overflow-hidden">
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
                    theme={theme}
                    drag={drag}
                    showHeader={showPaneHeaders}
                    onContextMenu={handleContextMenu}
                    onPaneResizeStart={handlePaneResizeStart}
                    onFocus={focusPaneById}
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
                      'absolute top-0 bottom-0 z-30 pointer-events-none transition-all duration-100 bg-primary/5',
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
          </div>
        )
      })
      }
    </div>
  )
}
