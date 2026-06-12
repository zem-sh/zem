import { useRef, useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import { useTilingStore, type DropZone } from '@/store/tiling-store'
import { layoutShortcuts, getPaneShortcuts } from '@/lib/shortcuts'
import { createPane } from '@/lib/queries'
import { PaneViewRenderer } from './pane-views'
import { PaneContextMenu } from './pane-context-menu'

// ─── TilingLayout ─────────────────────────────────────────────────────────────

export default function TilingLayout() {
  const {
    workspaces, focusedWs, focusedPaneUuid,
    padding,
    borderSize, activeBorderColor, inactiveBorderColor,
    activePaneOpacity, inactivePaneOpacity, paneBackgroundColor,
    paneResizeDrag, tileResizeDrag,
    focusPane,
    setPaneResizeDrag, setTileResizeDrag, applyPaneResize, applyTileResize,
    dragState, dragTarget,
  } = useTilingStore()

  const containerRef = useRef<HTMLDivElement>(null)

  const [ctxMenu, setCtxMenu] = useState<{
    x: number; y: number;
    wsIdx: number; tileIdx: number; paneIdx: number; paneUuid: string; paneKind: string;
    targetPath?: string;
  } | null>(null)

  // ── Mouse resize ─────────────────────────────────────────────────────────────
  useEffect(() => {
    const container = containerRef.current

    if (paneResizeDrag || tileResizeDrag) {
      container?.querySelectorAll('.t-resize').forEach(el => (el as HTMLElement).style.setProperty('transition', 'none'))
    }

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
      container?.querySelectorAll('.t-resize').forEach(el => (el as HTMLElement).style.removeProperty('transition'))
      setPaneResizeDrag(null)
      setTileResizeDrag(null)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      container?.querySelectorAll('.t-resize').forEach(el => (el as HTMLElement).style.removeProperty('transition'))
    }
  }, [paneResizeDrag, tileResizeDrag, applyPaneResize, applyTileResize, setPaneResizeDrag, setTileResizeDrag])

  // ── Keyboard shortcuts ────────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey) return
      if (e.defaultPrevented) return

      // Check pane-registered shortcuts first, then layout shortcuts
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
      const tileCount = ws.tiles.length
      createPane({
        workspace_uuid: ws.uuid,
        kind,
        name: "",
        width: 0.5,
        height: 1,
        position: tileCount,
        tile_index: tileCount,
        pane_index: 0,
      }).then(created => {
        useTilingStore.getState().focusPaneByUuid(created.uuid)
      }).catch(() => {})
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
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const wsDiv = container.querySelector<HTMLElement>(`[data-ws-idx="${focusedWs}"]`)
    if (!wsDiv) return
    const tilesScroller = wsDiv.querySelector<HTMLElement>('.overflow-x-auto')
    if (!tilesScroller) return
    const tileEl = tilesScroller.children[focusedTileIdx] as HTMLElement | undefined
    if (!tileEl) return
    // Use getBoundingClientRect for reliable viewport-relative check
    const scrollerRect = tilesScroller.getBoundingClientRect()
    const tileRect = tileEl.getBoundingClientRect()
    if (tileRect.left >= scrollerRect.left && tileRect.right <= scrollerRect.right) return
    tileEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
  }, [focusedWs, focusedTileIdx])

  // ── Cmd+scroll: cycle through all panes across all tiles ─────────────────
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (!e.metaKey) return
      e.preventDefault()
      const direction = e.deltaY > 0 ? 1 : -1
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      if (!w) return
      const ids = w.tiles.flatMap(t => t.panes.map(p => p.uuid))
      if (!ids.length) return
      const cur = ids.indexOf(s.focusedPaneUuid ?? '')
      if (cur === -1) return
      const next = cur + direction
      if (next < 0 || next >= ids.length) return
      s.focusPaneByUuid(ids[next])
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

  const pad = padding * 2

  const renderWorkspace = (w: typeof workspaces[number], wsIdx: number) => {

    const isActive = wsIdx === focusedWs

    return (
      <div
        key={w.uuid}
        data-ws-idx={wsIdx}
        className={cn(
          "p-2 w-full h-full snap-start",
          !isActive && "pointer-events-none",
        )}
      >
        <div className='bg-playground p-1 flex rounded-lg overflow-hidden flex-row h-full w-full shrink-0 snap-center overflow-x-auto overflow-y-hidden scrollbar-none min-h-0'>
          {w.tiles.length < 1 && <div className='w-full h-full flex items-center justify-center text-muted-foreground'> <span>no panes in this workspace.</span></div>}
          {w.tiles.map((tile, tileIdx) => {
            const isFocusedTile = tileIdx === w.focusedTile && isActive
            const totalPaneRatio = tile.paneHeights.reduce((a, b) => a + b, 0) || 1
            const isSingle = w.tiles.length === 1
            const containerW = containerRef.current?.clientWidth ?? 800

            const isLastTile = tileIdx === w.tiles.length - 1

            return (
              <div
                key={tile.uuid}
                className={cn("flex flex-col relative h-full t-resize snap-start min-w-0", isSingle ? "flex-1" : "shrink-0")}
                style={isSingle ? undefined : { flexBasis: w.tileWidths[tileIdx] * containerW }}
                onMouseDown={(e) => {
                  if (!e.metaKey) focusPane(wsIdx, tileIdx, tile.focusedPane)
                }}
              >
                <div className="flex flex-col flex-1 min-h-0">
                  {tile.panes.map((pane, paneIdx) => {
                    const isFocused = isActive && isFocusedTile && pane.uuid === focusedPaneUuid
                    const ratio = tile.paneHeights[paneIdx] / totalPaneRatio
                    const heightPct = `${(ratio * 100).toFixed(2)}%`
                    const isLast = paneIdx === tile.panes.length - 1

                    return (
                      <div
                        key={pane.uuid}
                        data-tile-idx={tileIdx}
                        data-pane-idx={paneIdx}
                        className="flex flex-col shrink-0 t-resize relative animate-in fade-in zoom-in-95 duration-200"
                        style={{ height: heightPct, paddingRight: isLastTile ? 0 : `${pad}px`, paddingBottom: isLast ? 0 : pad }}
                        onContextMenu={e => {
                          e.preventDefault()
                          e.stopPropagation()
                          if (isActive) {
                            const target = e.target as HTMLElement
                            const row = target.closest<HTMLElement>('[data-path]')
                            const targetPath = row?.dataset.path
                            setCtxMenu({ x: e.clientX, y: e.clientY, wsIdx, tileIdx, paneIdx, paneUuid: pane.uuid, paneKind: pane.kind, targetPath })
                          }
                        }}
                      >
                        <div className="relative flex-1 min-h-0">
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
                          <div className={cn(
                            'w-full h-full  bg-card overflow-hidden transition-all duration-150 relative rounded-[var(--radius-lg)]',
                            isFocused ? 'shadow-2xl' : 'shadow-none',
                          )}
                            style={{
                              opacity: isFocused ? activePaneOpacity / 100 : inactivePaneOpacity / 100,
                              borderWidth: borderSize > 0 ? `${borderSize}px` : '0px',
                              borderStyle: 'solid',
                              borderColor: isFocused ? activeBorderColor : inactiveBorderColor,
                              ...(paneBackgroundColor ? { backgroundColor: paneBackgroundColor } : {}),
                            }}
                          >
                            <PaneViewRenderer
                              kind={pane.kind}
                              paneUuid={pane.uuid}
                              isFocused={isFocused}
                              sessionId={w.uuid}
                            />
                          </div>
                        </div>

                        {!isLast && (
                          <div
                            className="absolute bottom-0 left-0 right-0 h-2 z-20 cursor-row-resize hover:bg-white/10 transition-colors rounded"
                            onMouseDown={e => {
                              e.preventDefault()
                              setPaneResizeDrag({ wsIdx, tileIdx, paneIdx, startY: e.clientY, startHeights: [...tile.paneHeights] })
                            }}
                          />
                        )}
                      </div>
                    )
                  })}
                </div>

                {/* Tile-level drop indicator for left/right zones */}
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

                {/* Tile column resize handle */}
                {tileIdx < w.tiles.length - 1 && (
                  <div
                    className="absolute top-0 right-0 w-2 h-full cursor-col-resize z-20 hover:bg-white/10 transition-colors rounded"
                    onMouseDown={e => {
                      e.preventDefault()
                      setTileResizeDrag({ wsIdx, tileIdx, startX: e.clientX, startWidth: w.tileWidths[tileIdx] })
                    }}
                  />
                )}
              </div>
            )
          })}
        </div>

      </div>
    )
  }

  return (
      <div
        ref={containerRef}
        className="relative h-full w-full overflow-y-auto overflow-x-hidden snap-y snap-mandatory scrollbar-none"
      >
      {workspaces.map((w, i) => renderWorkspace(w, i))}

      <PaneContextMenu
        open={ctxMenu !== null}
        x={ctxMenu?.x ?? 0}
        y={ctxMenu?.y ?? 0}
        wsIdx={ctxMenu?.wsIdx ?? 0}
        tileIdx={ctxMenu?.tileIdx ?? 0}
        paneIdx={ctxMenu?.paneIdx ?? 0}
        paneUuid={ctxMenu?.paneUuid ?? ''}
        paneKind={(ctxMenu?.paneKind ?? 'terminal') as any}
        targetPath={ctxMenu?.targetPath}
        onClose={() => setCtxMenu(null)}
      />
    </div>
  )
}




// {!isFocused && <div className="absolute inset-0 rounded-xl pointer-events-none bg-black/15" />}
