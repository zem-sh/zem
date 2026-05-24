import { useRef, useEffect } from 'react'
import { cn } from '@/lib/utils'
import { useTilingStore } from '@/store/tiling-store'
import { PaneViewRenderer } from './pane-views'

const WIDTH_PRESETS = [0.33, 0.5, 0.66]

// ─── TilingLayout ─────────────────────────────────────────────────────────────

export default function TilingLayout() {
  const {
    workspaces, focusedWs, focusedPaneId,
    padding, paneGap,
    paneResizeDrag, tileResizeDrag,
    newTile, closeTile, splitDown, closePane, focusPane,
    setPaneResizeDrag, setTileResizeDrag, applyPaneResize, applyTileResize,
    adjustPaneHeight,
    setDragState, setDragTarget, dropPane,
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
      if (e.key === 'w' && !e.shiftKey) { e.preventDefault(); closePane(focusedWs, tileIdx, paneIdx) }
      if (e.key === 'c' && e.shiftKey) { e.preventDefault(); closeTile(focusedWs, tileIdx) }
      if (e.key === 'h') { e.preventDefault(); focusPane(focusedWs, Math.max(0, tileIdx - 1), w.tiles[Math.max(0, tileIdx - 1)]?.focusedPane ?? 0) }
      if (e.key === 'l') { e.preventDefault(); focusPane(focusedWs, Math.min(w.tiles.length - 1, tileIdx + 1), w.tiles[Math.min(w.tiles.length - 1, tileIdx + 1)]?.focusedPane ?? 0) }
      if (e.key === 'k') { e.preventDefault(); focusPane(focusedWs, tileIdx, Math.max(0, paneIdx - 1)) }
      if (e.key === 'j') { e.preventDefault(); focusPane(focusedWs, tileIdx, Math.min((w.tiles[tileIdx]?.panes.length ?? 1) - 1, paneIdx + 1)) }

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
  }, [focusedWs, workspaces, newTile, splitDown, closePane, closeTile, focusPane, applyTileResize, adjustPaneHeight])

  // ── Scroll focused tile into view ──────────────────────────────────────────────
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const tileEl = container.children[ws.focusedTile] as HTMLElement | undefined
    tileEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
  }, [focusedWs, ws.focusedTile, ws.tiles.length])


  if (!ws) return null

  const pad = padding * 4
  const gap = paneGap * 4
  return (
    <div
      ref={containerRef}
      className="flex flex-row h-full w-full overflow-x-auto overflow-y-hidden scrollbar-none min-h-0"
      style={{ padding: `${pad}px 0 ${pad}px 0`, marginLeft: pad }}
      onDragOver={e => e.preventDefault()}
      onDrop={e => { e.preventDefault(); dropPane() }}
      onDragEnd={() => { setDragState(null); setDragTarget(null) }}
    >
      {ws.tiles.map((tile, tileIdx) => {
        const isFocusedTile = tileIdx === ws.focusedTile
        const totalPaneRatio = tile.paneHeights.reduce((a, b) => a + b, 0) || 1
        const isSingle = ws.tiles.length === 1
        const containerW = containerRef.current?.clientWidth ?? 800

        return (
          <div
            key={tile.id}
            className={cn("flex flex-col relative h-full t-resize", isSingle ? "flex-1" : "grow shrink-0")}
            style={isSingle ? undefined : { flexBasis: ws.tileWidths[tileIdx] * containerW }}
            onMouseDown={() => focusPane(focusedWs, tileIdx, tile.focusedPane)}
          >
            <div className="flex flex-col flex-1 min-h-0" style={{ gap: `${gap}px` }}>
              {tile.panes.map((pane, paneIdx) => {
                const isFocused = isFocusedTile && pane.id === focusedPaneId
                const heightPct = `calc(${((tile.paneHeights[paneIdx] / totalPaneRatio) * 100).toFixed(2)}% - ${0.75 + ((tile.panes.length - 1) * 1)}px)`

                return (
                  <div key={pane.id} className="flex flex-col shrink-0 t-resize" style={{ height: heightPct, paddingRight: `${pad}px` }}>
                    <div
                      className="relative flex-1 min-h-0"
                    >
                      <div className={cn(
                        'w-full h-full border bg-card overflow-hidden border-border transition-all duration-150 relative rounded-[var(--radius-lg)]',
                        isFocused ? 'opacity-100 shadow-2xl' : 'shadow-none opacity-60',
                      )}>
                        <PaneViewRenderer kind={pane.kind} paneId={pane.id} isFocused={isFocused} />
                      </div>
                    </div>

                    {/* Pane resize handle */}
                    {paneIdx < tile.panes.length - 1 && (
                      <div
                        className="h-1 w-full shrink-0 cursor-row-resize hover:bg-white/10 transition-colors rounded"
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
