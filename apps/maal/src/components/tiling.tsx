import { useRef, useEffect } from 'react'
import { cn } from '@/lib/utils'
import { useTilingStore, type DropZone } from '@/store/tiling-store'
import { PaneViewRenderer } from './pane-views'

const WIDTH_PRESETS = [0.33, 0.5, 0.66]

// ─── TilingLayout ─────────────────────────────────────────────────────────────

export default function TilingLayout() {
  const {
    workspaces, focusedWs, focusedPaneId,
    padding,
    paneResizeDrag, tileResizeDrag,
    newTile, closeTile, splitDown, closePane, focusPane,
    setPaneResizeDrag, setTileResizeDrag, applyPaneResize, applyTileResize,
    adjustPaneHeight,
    movePaneUp, movePaneDown, movePaneLeft, movePaneRight,
    dragState, dragTarget,
  } = useTilingStore()

  const containerRef = useRef<HTMLDivElement>(null)
  const savedWidths = useRef<Record<number, number>>({})
  const ws = workspaces[focusedWs]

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
      const idx = tileResizeDrag?.tileIdx ?? paneResizeDrag?.tileIdx
      if (idx !== undefined) {
        requestAnimationFrame(() => {
          const el = containerRef.current?.children[idx] as HTMLElement | undefined
          el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
        })
      }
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
      const meta = e.metaKey
      if (!meta) return
      const w = workspaces[focusedWs]
      if (!w) return
      const tileIdx = w.focusedTile
      const paneIdx = w.tiles[tileIdx]?.focusedPane ?? 0

      if (e.key === 'n' && !e.shiftKey) { e.preventDefault(); newTile() }
      if (e.key === 's') { e.preventDefault(); splitDown(focusedWs, tileIdx) }
      if (e.key === 'e') { e.preventDefault(); newTile('explorer') }
      if (e.key === 'w' && !e.shiftKey) { e.preventDefault(); closePane(focusedWs, tileIdx, paneIdx) }
      if (e.key === 'c' && e.shiftKey) { e.preventDefault(); closeTile(focusedWs, tileIdx) }
      const key = e.key.toLowerCase()

      if (key === 'h' && !e.shiftKey) { e.preventDefault(); focusPane(focusedWs, Math.max(0, tileIdx - 1), w.tiles[Math.max(0, tileIdx - 1)]?.focusedPane ?? 0) }
      if (key === 'l' && !e.shiftKey) { e.preventDefault(); focusPane(focusedWs, Math.min(w.tiles.length - 1, tileIdx + 1), w.tiles[Math.min(w.tiles.length - 1, tileIdx + 1)]?.focusedPane ?? 0) }
      if (key === 'k' && !e.shiftKey) { e.preventDefault(); focusPane(focusedWs, tileIdx, Math.max(0, paneIdx - 1)) }
      if (key === 'j' && !e.shiftKey) { e.preventDefault(); focusPane(focusedWs, tileIdx, Math.min((w.tiles[tileIdx]?.panes.length ?? 1) - 1, paneIdx + 1)) }

      // Pane reorder (with Shift)
      if (key === 'h' && e.shiftKey) { e.preventDefault(); movePaneLeft(focusedWs, tileIdx, paneIdx) }
      if (key === 'l' && e.shiftKey) { e.preventDefault(); movePaneRight(focusedWs, tileIdx, paneIdx) }
      if (key === 'k' && e.shiftKey) { e.preventDefault(); movePaneUp(focusedWs, tileIdx, paneIdx) }
      if (key === 'j' && e.shiftKey) { e.preventDefault(); movePaneDown(focusedWs, tileIdx, paneIdx) }

      // Tile width resize
      if (e.key === '[' && !e.shiftKey) {
        e.preventDefault()
        applyTileResize(focusedWs, tileIdx, Math.max(0.1, (w.tileWidths[tileIdx] ?? 0.5) - 0.1))
        requestAnimationFrame(() => {
          const el = containerRef.current?.children[tileIdx] as HTMLElement | undefined
          el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
        })
      }
      if (e.key === ']' && !e.shiftKey) {
        e.preventDefault()
        applyTileResize(focusedWs, tileIdx, Math.min(1, (w.tileWidths[tileIdx] ?? 0.5) + 0.1))
        requestAnimationFrame(() => {
          const el = containerRef.current?.children[tileIdx] as HTMLElement | undefined
          el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
        })
      }

      // Pane height resize
      if (e.key === '[' && e.shiftKey) { e.preventDefault(); adjustPaneHeight(focusedWs, tileIdx, paneIdx, -0.05) }
      if (e.key === ']' && e.shiftKey) { e.preventDefault(); adjustPaneHeight(focusedWs, tileIdx, paneIdx, 0.05) }

      // Toggle full width
      if (e.key === 'f' && !e.shiftKey) {
        e.preventDefault()
        const current = w.tileWidths[tileIdx]
        const saved = savedWidths.current[tileIdx]
        if (saved !== undefined) {
          applyTileResize(focusedWs, tileIdx, saved)
          delete savedWidths.current[tileIdx]
        } else {
          savedWidths.current[tileIdx] = current
          applyTileResize(focusedWs, tileIdx, 1)
        }
        requestAnimationFrame(() => {
          const el = containerRef.current?.children[tileIdx] as HTMLElement | undefined
          el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
        })
      }

      // Cycle width presets
      if (e.key === 'r' && !e.shiftKey) {
        e.preventDefault()
        const current = w.tileWidths[tileIdx]
        const next = WIDTH_PRESETS.find(p => p > current + 0.01) ?? WIDTH_PRESETS[0]
        applyTileResize(focusedWs, tileIdx, next)
        requestAnimationFrame(() => {
          const el = containerRef.current?.children[tileIdx] as HTMLElement | undefined
          el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
        })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [focusedWs, workspaces, newTile, splitDown, closePane, closeTile, focusPane, applyTileResize, adjustPaneHeight, movePaneUp, movePaneDown, movePaneLeft, movePaneRight])

  // ── Scroll focused tile into view ──────────────────────────────────────────────
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const tileEl = container.children[ws.focusedTile] as HTMLElement | undefined
    tileEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
  }, [focusedWs, ws.focusedTile, ws.tiles.length])

  // ── Snap scroll on Cmd key ─────────────────────────────────────────────────────
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const onWheel = (e: WheelEvent) => {
      if (!e.metaKey) return
      e.preventDefault()

      const tiles = Array.from(container.children) as HTMLElement[]
      if (!tiles.length) return

      const direction = e.deltaY > 0 ? 1 : -1
      const maxScroll = container.scrollWidth - container.clientWidth
      const snapAt = (i: number) => {
        const c = tiles[i].offsetLeft + tiles[i].offsetWidth / 2
        return Math.max(0, Math.min(maxScroll, c - container.clientWidth / 2))
      }

      let currentIdx = 0
      let minDist = Infinity
      for (let i = 0; i < tiles.length; i++) {
        const d = Math.abs(snapAt(i) - container.scrollLeft)
        if (d < minDist) { minDist = d; currentIdx = i }
      }

      const next = Math.max(0, Math.min(tiles.length - 1, currentIdx + direction))
      container.scrollLeft = snapAt(next)

      const state = useTilingStore.getState()
      state.focusPane(state.focusedWs, next, state.workspaces[state.focusedWs]?.tiles[next]?.focusedPane ?? 0)
    }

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

  if (!ws) return null

  const pad = padding * 4
  return (
    <div
      ref={containerRef}
      className="flex flex-row h-full w-full overflow-x-auto overflow-y-hidden scrollbar-none min-h-0"
      style={{ padding: `${pad}px 0 ${pad}px 0`, marginLeft: pad }}
    >
      {ws.tiles.map((tile, tileIdx) => {
        const isFocusedTile = tileIdx === ws.focusedTile
        const totalPaneRatio = tile.paneHeights.reduce((a, b) => a + b, 0) || 1
        const isSingle = ws.tiles.length === 1
        const containerW = containerRef.current?.clientWidth ?? 800

        return (
          <div
            key={tile.id}
            className={cn("flex flex-col relative h-full t-resize snap-start", isSingle ? "flex-1" : "shrink-0")}
            style={isSingle ? undefined : { flexBasis: ws.tileWidths[tileIdx] * containerW }}
            onMouseDown={(e) => {
              if (!e.metaKey) focusPane(focusedWs, tileIdx, tile.focusedPane)
            }}
          >
            <div className="flex flex-col flex-1 min-h-0">
              {tile.panes.map((pane, paneIdx) => {
                const isFocused = isFocusedTile && pane.id === focusedPaneId
                const ratio = tile.paneHeights[paneIdx] / totalPaneRatio
                const heightPct = `${(ratio * 100).toFixed(2)}%`
                const isLast = paneIdx === tile.panes.length - 1

                return (
                  <div
                    key={pane.id}
                    data-tile-idx={tileIdx}
                    data-pane-idx={paneIdx}
                    className="flex flex-col shrink-0 t-resize relative"
                    style={{ height: heightPct, paddingRight: `${pad}px`, paddingBottom: isLast ? 0 : pad }}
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
                        'w-full h-full border bg-card overflow-hidden transition-all duration-150 relative rounded-[var(--radius-lg)]',
                        isFocused ? 'opacity-100 shadow-2xl' : 'shadow-none opacity-60',
                      )}>
                        <PaneViewRenderer kind={pane.kind} paneId={pane.id} isFocused={isFocused} />
                      </div>
                    </div>

                    {!isLast && (
                      <div
                        className="absolute bottom-0 left-0 right-0 h-2 z-20 cursor-row-resize hover:bg-white/10 transition-colors rounded"
                        onMouseDown={e => {
                          e.preventDefault()
                          setPaneResizeDrag({ wsIdx: focusedWs, tileIdx, paneIdx, startY: e.clientY, startHeights: [...tile.paneHeights] })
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
            {tileIdx < ws.tiles.length - 1 && (
              <div
                className="absolute top-0 right-0 w-2 h-full cursor-col-resize z-20 hover:bg-white/10 transition-colors rounded"
                onMouseDown={e => {
                  e.preventDefault()
                  setTileResizeDrag({ wsIdx: focusedWs, tileIdx, startX: e.clientX, startWidth: ws.tileWidths[tileIdx] })
                }}
              />
            )}
          </div>
        )
      })}

    </div>
  )
}




// {!isFocused && <div className="absolute inset-0 rounded-xl pointer-events-none bg-black/15" />}
