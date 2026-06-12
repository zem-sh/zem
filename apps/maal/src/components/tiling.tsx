import { useRef, useEffect, useLayoutEffect, useState, useCallback } from 'react'
import { Reorder, motion, AnimatePresence, useDragControls } from 'motion/react'
import { cn } from '@/lib/utils'
import { useTilingStore, type DropZone } from '@/store/tiling-store'
import { layoutShortcuts, getPaneShortcuts } from '@/lib/shortcuts'
import { createPane } from '@/lib/queries'
import { PaneViewRenderer } from './pane-views'
import { PaneContextMenu } from './pane-context-menu'

// ─── PaneItem ────────────────────────────────────────────────────────────────

function PaneItem({
  pane,
  paneIdx,
  tileIdx,
  wsIdx,
  wsId,
  isActive,
  isFocusedPane,
  ratio,
  isLastPane,
  isLastTile,
  pad,
  dragState,
  dragTarget,
  paneResizeDrag,
  activePaneOpacity,
  inactivePaneOpacity,
  borderSize,
  activeBorderColor,
  inactiveBorderColor,
  paneBackgroundColor,
  onContextMenu,
  onResizeStart,
}: {
  pane: { id: number; kind: string; title: string }
  paneIdx: number
  tileIdx: number
  wsIdx: number
  wsId: number
  isActive: boolean
  isFocusedTile: boolean
  isFocusedPane: boolean
  ratio: number
  totalPaneRatio: number
  isLastPane: boolean
  isLastTile: boolean
  pad: number
  dragState: ReturnType<typeof useTilingStore.getState>['dragState']
  dragTarget: ReturnType<typeof useTilingStore.getState>['dragTarget']
  paneResizeDrag: ReturnType<typeof useTilingStore.getState>['paneResizeDrag']
  activePaneOpacity: number
  inactivePaneOpacity: number
  borderSize: number
  activeBorderColor: string
  inactiveBorderColor: string
  paneBackgroundColor: string
  onContextMenu: (e: React.MouseEvent, pane: { id: number; kind: string }, paneIdx: number, extra?: { targetPath?: string }) => void
  onResizeStart: (e: React.MouseEvent, wsIdx: number, tileIdx: number, paneIdx: number, startHeights: number[]) => void
}) {
  const controls = useDragControls()
  const heightPct = `${(ratio * 100).toFixed(2)}%`
  const isResizing = paneResizeDrag !== null

  return (
    <Reorder.Item
      value={pane.id}
      dragListener={false}
      dragControls={controls}
      as="div"
      className="flex flex-col shrink-0 relative"
      style={{ height: heightPct }}
      transition={isResizing ? { duration: 0 } : { type: 'spring', bounce: 0, duration: 0.25 }}
    >
      {/* Drag grip handle */}
      <div
        className="absolute top-0 left-0 right-0 h-5 z-30 cursor-grab active:cursor-grabbing opacity-0 hover:opacity-100 transition-opacity flex items-center justify-center group/grip"
        onPointerDown={(e) => {
          e.stopPropagation()
          controls.start(e)
        }}
      >
        <div className="flex gap-1 items-center">
          <div className="w-0.5 h-3 rounded-full bg-muted-foreground/30 group-hover/grip:bg-muted-foreground/50 transition-colors" />
          <div className="w-0.5 h-3 rounded-full bg-muted-foreground/30 group-hover/grip:bg-muted-foreground/50 transition-colors" />
          <div className="w-0.5 h-3 rounded-full bg-muted-foreground/30 group-hover/grip:bg-muted-foreground/50 transition-colors" />
        </div>
      </div>

      {/* Pane content */}
      <div
        data-tile-idx={tileIdx}
        data-pane-idx={paneIdx}
        className="relative flex-1 min-h-0"
        style={{
          paddingRight: isLastTile ? 0 : `${pad}px`,
          paddingBottom: isLastPane ? 0 : pad,
        }}
        onContextMenu={e => {
          if (!isActive) return
          e.preventDefault()
          e.stopPropagation()
          const row = (e.target as HTMLElement).closest<HTMLElement>('[data-path]')
          onContextMenu(e, pane, paneIdx, row ? { targetPath: row.dataset.path } : undefined)
        }}
      >
        {/* Drop zone indicators for Cmd+drag */}
        {dragState && (
          <div className="absolute inset-0 z-30 pointer-events-none rounded-[var(--radius-lg)] overflow-hidden">
            <div className={cn(
              'absolute top-0 inset-x-0 h-1/4 transition-all duration-100',
              dragTarget?.tileIdx === tileIdx && dragTarget?.paneIdx === paneIdx && dragTarget?.zone === 'top'
                ? 'bg-blue-500/20 border-b-2 border-blue-500' : '',
            )} />
            <div className={cn(
              'absolute bottom-0 inset-x-0 h-1/4 transition-all duration-100',
              dragTarget?.tileIdx === tileIdx && dragTarget?.paneIdx === paneIdx && dragTarget?.zone === 'bottom'
                ? 'bg-blue-500/20 border-t-2 border-blue-500' : '',
            )} />
          </div>
        )}

        <div
          className={cn(
            'w-full h-full bg-card overflow-hidden relative rounded-[var(--radius-lg)]',
            isFocusedPane ? 'shadow-2xl' : 'shadow-none',
          )}
          style={{
            opacity: isFocusedPane ? activePaneOpacity / 100 : inactivePaneOpacity / 100,
            borderWidth: borderSize > 0 ? `${borderSize}px` : '0px',
            borderStyle: 'solid',
            borderColor: isFocusedPane ? activeBorderColor : inactiveBorderColor,
            ...(paneBackgroundColor ? { backgroundColor: paneBackgroundColor } : {}),
          }}
        >
          <PaneViewRenderer
            kind={pane.kind}
            paneId={pane.id}
            isFocused={isFocusedPane}
            sessionId={String(wsId)}
          />
        </div>
      </div>

      {/* Pane resize handle */}
      {!isLastPane && (
        <div
          className="absolute bottom-0 left-0 right-0 h-2 z-20 cursor-row-resize hover:bg-white/10 transition-colors rounded"
          onMouseDown={e => {
            e.preventDefault()
            e.stopPropagation()
            const state = useTilingStore.getState()
            const ws = state.workspaces[wsIdx]
            const tile = ws?.tiles[tileIdx]
            if (tile) onResizeStart(e, wsIdx, tileIdx, paneIdx, [...tile.paneHeights])
          }}
        />
      )}
    </Reorder.Item>
  )
}

// ─── TileView ────────────────────────────────────────────────────────────────

function TileView({
  tile,
  tileIdx,
  wsIdx,
  wsId,
  isActive,
  isFocusedTile,
  isLastTile,
  pad,
  dragState,
  dragTarget,
  paneResizeDrag,
  activePaneOpacity,
  inactivePaneOpacity,
  borderSize,
  activeBorderColor,
  inactiveBorderColor,
  paneBackgroundColor,
  onContextMenu,
  onResizeStart,
  onReorder,
}: {
  tile: ReturnType<typeof useTilingStore.getState>['workspaces'][number]['tiles'][number]
  tileIdx: number
  wsIdx: number
  wsId: number
  isActive: boolean
  isFocusedTile: boolean
  isLastTile: boolean
  pad: number
  dragState: ReturnType<typeof useTilingStore.getState>['dragState']
  dragTarget: ReturnType<typeof useTilingStore.getState>['dragTarget']
  paneResizeDrag: ReturnType<typeof useTilingStore.getState>['paneResizeDrag']
  activePaneOpacity: number
  inactivePaneOpacity: number
  borderSize: number
  activeBorderColor: string
  inactiveBorderColor: string
  paneBackgroundColor: string
  onContextMenu: (e: React.MouseEvent, pane: { id: number; kind: string }, paneIdx: number, extra?: { targetPath?: string }) => void
  onResizeStart: (e: React.MouseEvent, wsIdx: number, tileIdx: number, paneIdx: number, startHeights: number[]) => void
  onTileResizeStart: (e: React.MouseEvent, wsIdx: number, tileIdx: number, startWidth: number) => void
  onReorder: (newOrder: number[]) => void
}) {
  const focusedPaneId = useTilingStore(s => s.focusedPaneId)
  const totalPaneRatio = tile.paneHeights.reduce((a, b) => a + b, 0) || 1
  const paneIds = tile.panes.map(p => p.id)

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <Reorder.Group
        axis="y"
        values={paneIds}
        onReorder={onReorder}
        as="div"
        className="flex flex-col flex-1 min-h-0"
      >
        <AnimatePresence mode="popLayout">
          {tile.panes.map((pane, paneIdx) => {
            const isFocusedPane = isActive && isFocusedTile && pane.id === focusedPaneId
            const ratio = tile.paneHeights[paneIdx] / totalPaneRatio
            const isLastPane = paneIdx === tile.panes.length - 1

            return (
              <PaneItem
                key={pane.id}
                pane={pane}
                paneIdx={paneIdx}
                tileIdx={tileIdx}
                wsIdx={wsIdx}
                wsId={wsId}
                isActive={isActive}
                isFocusedTile={isFocusedTile}
                isFocusedPane={isFocusedPane}
                ratio={ratio}
                totalPaneRatio={totalPaneRatio}
                isLastPane={isLastPane}
                isLastTile={isLastTile}
                pad={pad}
                dragState={dragState}
                dragTarget={dragTarget}
                paneResizeDrag={paneResizeDrag}
                activePaneOpacity={activePaneOpacity}
                inactivePaneOpacity={inactivePaneOpacity}
                borderSize={borderSize}
                activeBorderColor={activeBorderColor}
                inactiveBorderColor={inactiveBorderColor}
                paneBackgroundColor={paneBackgroundColor}
                onContextMenu={(e, pane, pIdx, extra) => onContextMenu(e, pane, pIdx, extra)}
                onResizeStart={onResizeStart}
              />
            )
          })}
        </AnimatePresence>
      </Reorder.Group>
    </div>
  )
}

// ─── TilingLayout ─────────────────────────────────────────────────────────────

export default function TilingLayout() {
  const {
    workspaces, focusedWs, focusedPaneId,
    padding,
    borderSize, activeBorderColor, inactiveBorderColor,
    activePaneOpacity, inactivePaneOpacity, paneBackgroundColor,
    paneResizeDrag, tileResizeDrag,
    focusPane,
    setPaneResizeDrag, setTileResizeDrag, applyPaneResize, applyTileResize,
    dragState, dragTarget,
    reorderPanes,
  } = useTilingStore()

  const containerRef = useRef<HTMLDivElement>(null)

  const [ctxMenu, setCtxMenu] = useState<{
    x: number; y: number;
    wsIdx: number; tileIdx: number; paneIdx: number; paneId: number; paneKind: string;
    targetPath?: string;
  } | null>(null)

  // ── Mouse resize ─────────────────────────────────────────────────────────────
  useEffect(() => {
    const container = containerRef.current
    const onMove = (e: MouseEvent) => {
      if (paneResizeDrag) {
        const { wsIdx, tileIdx, paneIdx, startY, startHeights } = paneResizeDrag
        const containerH = containerRef.current?.clientHeight ?? 600
        const totalRatio = startHeights.reduce((a, b) => a + b, 0)
        const deltaRatio = ((e.clientY - startY) / containerH) * totalRatio
        const minRatio = totalRatio * 0.1
        const a = startHeights[paneIdx] + deltaRatio
        const b = startHeights[paneIdx + 1] - deltaRatio
        if (a > minRatio && b > minRatio) applyPaneResize(wsIdx, tileIdx, paneIdx, a, b)
      }
      if (tileResizeDrag) {
        const { wsIdx, tileIdx, startX, startWidth } = tileResizeDrag
        const base = containerRef.current?.clientWidth ?? 800
        const delta = (e.clientX - startX) / base
        const width = Math.max(0.1, Math.min(1, startWidth + delta))
        applyTileResize(wsIdx, tileIdx, width)
      }
    }
    const onUp = () => {
      setPaneResizeDrag(null)
      setTileResizeDrag(null)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [paneResizeDrag, tileResizeDrag, applyPaneResize, applyTileResize, setPaneResizeDrag, setTileResizeDrag])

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
      createPane({
        workspace_id: ws.id,
        kind,
        name: "",
        width: 0.5,
        height: 1,
        position: ws.tiles.length,
        tile_index: ws.tiles.length,
        pane_index: 0,
      }).then(created => {
        useTilingStore.getState().focusNewPane(ws.id, ws.tiles.length, 0, created.id)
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

  // ── Scroll focused tile into view within its workspace ──
  const focusedTileIdx = workspaces[focusedWs]?.focusedTile ?? 0
  const focusedWsTileCount = workspaces[focusedWs]?.tiles.length ?? 0
  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) return
    const wsDiv = container.querySelector<HTMLElement>(`[data-ws-idx="${focusedWs}"]`)
    if (!wsDiv) return
    const tilesScroller = wsDiv.querySelector<HTMLElement>('.overflow-x-auto')
    if (!tilesScroller) return
    const tileEl = tilesScroller.querySelector<HTMLElement>(`[data-tile-idx="${focusedTileIdx}"]`)
    if (!tileEl) return
    const scrollerRect = tilesScroller.getBoundingClientRect()
    const tileRect = tileEl.getBoundingClientRect()
    if (tileRect.left >= scrollerRect.left && tileRect.right <= scrollerRect.right) return
    tileEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
  }, [focusedWs, focusedTileIdx, focusedWsTileCount])

  // ── Cmd+scroll: cycle through all panes across all tiles ─────────────────
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (!e.metaKey) return
      e.preventDefault()
      const direction = e.deltaY > 0 ? 1 : -1
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      if (!w) return
      const ids = w.tiles.flatMap(t => t.panes.map(p => p.id))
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

  // ── Custom pane drag (Cmd+click, capture-phase pointerdown) ──────────────
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!e.metaKey) return
      const paneEl = (e.target as HTMLElement).closest<HTMLElement>('[data-pane-idx]')
      if (!paneEl) return
      e.stopPropagation()
      e.preventDefault()
      const s = useTilingStore.getState()
      s.setDragState({
        wsIdx: s.focusedWs,
        tileIdx: parseInt(paneEl.dataset.tileIdx!),
        paneIdx: parseInt(paneEl.dataset.paneIdx!),
      })
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [])

  // ── Custom pane drag tracking (pointermove / pointerup) ───────────────────
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const s = useTilingStore.getState()
      if (!s.dragState) return

      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null
      const paneEl = el?.closest<HTMLElement>('[data-pane-idx]') ?? null

      if (paneEl) {
        const rect = paneEl.getBoundingClientRect()
        const x = e.clientX - rect.left
        const y = e.clientY - rect.top
        const w = rect.width
        const h = rect.height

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

        s.setDragTarget({
          wsIdx: s.focusedWs,
          tileIdx: parseInt(paneEl.dataset.tileIdx!),
          paneIdx: parseInt(paneEl.dataset.paneIdx!),
          zone,
        })
      } else {
        s.setDragTarget(null)
      }
    }

    const onUp = () => {
      const s = useTilingStore.getState()
      if (!s.dragState) return
      s.dropPane()
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [])

  // ── Reorder handlers ────────────────────────────────────────────────────────

  const handlePaneReorder = useCallback((wsIdx: number, tileIdx: number, newOrder: number[]) => {
    const state = useTilingStore.getState()
    const ws = state.workspaces[wsIdx]
    const tile = ws?.tiles[tileIdx]
    if (!tile) return
    const oldOrder = tile.panes.map(p => p.id)
    for (let i = 0; i < newOrder.length; i++) {
      if (newOrder[i] !== oldOrder[i]) {
        const movedId = newOrder[i]!
        const fromIndex = oldOrder.indexOf(movedId)
        if (fromIndex !== -1 && fromIndex !== i) {
          reorderPanes(wsIdx, tileIdx, fromIndex, i)
        }
        break
      }
    }
  }, [reorderPanes])

  const handleContextMenu = useCallback((
    e: React.MouseEvent,
    pane: { id: number; kind: string },
    wsIdx: number,
    tileIdx: number,
    paneIdx: number,
    extra?: { targetPath?: string },
  ) => {
    setCtxMenu({
      x: e.clientX, y: e.clientY,
      wsIdx, tileIdx, paneIdx,
      paneId: pane.id, paneKind: pane.kind,
      targetPath: extra?.targetPath,
    })
  }, [])

  const handleResizeStart = useCallback((
    e: React.MouseEvent,
    wsIdx: number,
    tileIdx: number,
    paneIdx: number,
    startHeights: number[],
  ) => {
    setPaneResizeDrag({ wsIdx, tileIdx, paneIdx, startY: e.clientY, startHeights })
  }, [setPaneResizeDrag])

  const handleTileResizeStart = useCallback((
    e: React.MouseEvent,
    wsIdx: number,
    tileIdx: number,
    startWidth: number,
  ) => {
    setTileResizeDrag({ wsIdx, tileIdx, startX: e.clientX, startWidth })
  }, [setTileResizeDrag])

  // ── Render ──────────────────────────────────────────────────────────────────

  const pad = padding * 2

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-y-auto overflow-x-hidden snap-y snap-mandatory scrollbar-none"
    >
      <AnimatePresence mode="wait">
        {workspaces.map((w, wsIdx) => {
          const isActive = wsIdx === focusedWs

          return (
            <motion.div
              key={w.id}
              data-ws-idx={wsIdx}
              layout
              className={cn(
                "w-full h-full snap-start",
                !isActive && "pointer-events-none",
              )}
            >
              <div className="bg-playground p-2 flex rounded-lg overflow-hidden flex-row h-full w-full shrink-0 snap-center overflow-x-auto overflow-y-hidden scrollbar-none min-h-0">
                {w.tiles.length < 1 && (
                  <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                    <span>no panes in this workspace.</span>
                  </div>
                )}

                {w.tiles.map((tile, tileIdx) => {
                  const isFocusedTile = tileIdx === w.focusedTile && isActive
                  const isSingle = w.tiles.length === 1
                  const isLastTile = tileIdx === w.tiles.length - 1

                  return (
                    <motion.div
                      key={tile.id}
                      data-tile-idx={tileIdx}
                      layout
                      className={cn(
                        "flex flex-col relative h-full t-resize snap-start min-w-0",
                        isSingle ? "flex-1" : "shrink-0"
                      )}
                      style={isSingle ? undefined : { flex: `0 0 ${(w.tileWidths[tileIdx] * 100).toFixed(2)}%` }}
                      onMouseDown={(e) => {
                        if (!e.metaKey) focusPane(wsIdx, tileIdx, tile.focusedPane)
                      }}
                    >
                      {/* Drop indicators for left/right tile drops */}
                      {dragState && dragTarget?.tileIdx === tileIdx && (dragTarget.zone === 'left' || dragTarget.zone === 'right') && (
                        <div className="absolute inset-0 z-30 pointer-events-none rounded-[var(--radius-lg)] overflow-hidden">
                          <div className={cn(
                            'absolute inset-y-0 w-1/4 transition-all duration-100',
                            dragTarget.zone === 'left'
                              ? 'bg-blue-500/20 left-0 border-r-2 border-blue-500'
                              : 'bg-blue-500/20 right-0 border-l-2 border-blue-500',
                          )} />
                        </div>
                      )}

                      <TileView
                        tile={tile}
                        tileIdx={tileIdx}
                        wsIdx={wsIdx}
                        wsId={w.id}
                        isActive={isActive}
                        isFocusedTile={isFocusedTile}
                        isLastTile={isLastTile}
                        pad={pad}
                        dragState={dragState}
                        dragTarget={dragTarget}
                        paneResizeDrag={paneResizeDrag}
                        activePaneOpacity={activePaneOpacity}
                        inactivePaneOpacity={inactivePaneOpacity}
                        borderSize={borderSize}
                        activeBorderColor={activeBorderColor}
                        inactiveBorderColor={inactiveBorderColor}
                        paneBackgroundColor={paneBackgroundColor}
                        onContextMenu={(e, pane, paneIdx, extra) => handleContextMenu(e, pane, wsIdx, tileIdx, paneIdx, extra)}
                        onResizeStart={handleResizeStart}
                        onTileResizeStart={handleTileResizeStart}
                        onReorder={(newOrder) => handlePaneReorder(wsIdx, tileIdx, newOrder)}
                      />

                      {/* Tile column resize handle */}
                      {tileIdx < w.tiles.length - 1 && (
                        <div
                          className="absolute top-0 right-0 w-2 h-full cursor-col-resize z-20 hover:bg-white/10 transition-colors rounded"
                          onMouseDown={e => {
                            e.preventDefault()
                            handleTileResizeStart(e, wsIdx, tileIdx, w.tileWidths[tileIdx])
                          }}
                        />
                      )}
                    </motion.div>
                  )
                })}
              </div>
            </motion.div>
          )
        })}
      </AnimatePresence>

      <PaneContextMenu
        open={ctxMenu !== null}
        x={ctxMenu?.x ?? 0}
        y={ctxMenu?.y ?? 0}
        wsIdx={ctxMenu?.wsIdx ?? 0}
        tileIdx={ctxMenu?.tileIdx ?? 0}
        paneIdx={ctxMenu?.paneIdx ?? 0}
        paneId={ctxMenu?.paneId ?? 0}
        paneKind={(ctxMenu?.paneKind ?? 'terminal') as any}
        targetPath={ctxMenu?.targetPath}
        onClose={() => setCtxMenu(null)}
      />
    </div>
  )
}
