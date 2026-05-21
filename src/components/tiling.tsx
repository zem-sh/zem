import { useCallback, useRef, useEffect } from 'react'
import { cn } from '@/lib/utils'
import { useTilingStore } from '@/store/tiling-store'

const WIDTH_PRESETS = [0.33, 0.5, 0.66]

// ─── Pane content placeholder ─────────────────────────────────────────────────

function PaneContent({ id, title, isFocused }: { id: number; title: string; isFocused: boolean }) {
  return (
    <div className="w-full h-full flex items-center justify-center select-none pointer-events-none">
      <div className="text-center">
        <div className={cn('text-xs font-mono mb-1 transition-colors', isFocused ? 'text-white/60' : 'text-white/20')}>
          {title} #{id}
        </div>
        <div className={cn('w-2 h-2 rounded-full mx-auto transition-colors', isFocused ? 'bg-blue-400/60' : 'bg-white/10')} />
      </div>
    </div>
  )
}

// ─── TilingLayout ─────────────────────────────────────────────────────────────

export default function TilingLayout() {
  const {
    workspaces, focusedWs, focusedPaneId,
    dragState, dragTarget,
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
      setPaneResizeDrag(null)
      setTileResizeDrag(null)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp) }
  }, [paneResizeDrag, tileResizeDrag, applyPaneResize, applyTileResize, setPaneResizeDrag, setTileResizeDrag])

  // ── Keyboard shortcuts ────────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey
      if (!meta) return
      const w = workspaces[focusedWs]
      if (!w) return
      const tileIdx = w.focusedTile
      const paneIdx = w.tiles[tileIdx]?.focusedPane ?? 0

      if (e.key === 'n' && !e.shiftKey) { e.preventDefault(); newTile() }
      if (e.key === 's') { e.preventDefault(); splitDown(focusedWs, tileIdx) }
      if (e.key === 'c' && !e.shiftKey) { e.preventDefault(); closePane(focusedWs, tileIdx, paneIdx) }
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

  // ── Drag over handler ─────────────────────────────────────────────────────────
  const handleDragOver = useCallback((
    e: React.DragEvent,
    wsIdx: number,
    tileIdx: number,
    paneIdx: number,
  ) => {
    e.preventDefault()
    const rect = e.currentTarget.getBoundingClientRect()
    const relX = (e.clientX - rect.left) / rect.width
    const relY = (e.clientY - rect.top) / rect.height
    let zone: 'top' | 'bottom' | 'left' | 'right'
    if (relX < 0.2) zone = 'left'
    else if (relX > 0.8) zone = 'right'
    else if (relY < 0.33) zone = 'top'
    else zone = 'bottom'
    setDragTarget({ wsIdx, tileIdx, paneIdx, zone })
  }, [setDragTarget])

  if (!ws) return null

  return (
    <div
      ref={containerRef}
      className="flex flex-row h-full w-full overflow-x-auto py-2 ml-2 overflow-y-hidden scrollbar-none min-h-0"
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
            className={cn("flex flex-col relative h-full", isSingle ? "flex-1" : "flex-grow flex-shrink-0")}
            style={isSingle ? undefined : { flexBasis: ws.tileWidths[tileIdx] * containerW }}
            onMouseDown={() => focusPane(focusedWs, tileIdx, tile.focusedPane)}
          >
            <div className="flex flex-col flex-1 min-h-0 gap-1">
              {tile.panes.map((pane, paneIdx) => {
                const isFocused = isFocusedTile && pane.id === focusedPaneId
                const heightPct = `calc(${((tile.paneHeights[paneIdx] / totalPaneRatio) * 100).toFixed(2)}% - ${0.75 + ((tile.panes.length - 1) * 1)}px)`
                const isTarget = dragTarget?.wsIdx === focusedWs && dragTarget.tileIdx === tileIdx && dragTarget.paneIdx === paneIdx

                return (
                  <div key={pane.id} className="flex flex-col pr-2 shrink-0" style={{ height: heightPct }}>
                    <div
                      className="relative flex-1 min-h-0"
                      onMouseDown={e => { e.stopPropagation(); focusPane(focusedWs, tileIdx, paneIdx) }}
                      onDragOver={e => handleDragOver(e, focusedWs, tileIdx, paneIdx)}
                    >
                      <div className={cn(
                        'w-full h-full rounded-xl  bg-card border overflow-hidden transition-all duration-150',
                        isFocused ? 'border-white/35' : 'opacity-80 border-border',
                      )}>
                        {/* Drag grab strip */}
                        <div
                          className="absolute top-0 left-0 right-0 h-5 z-10 cursor-grab opacity-0 hover:opacity-100 hover:bg-white/10 transition-opacity rounded-t-xl"
                          draggable
                          onDragStart={e => {
                            e.dataTransfer.effectAllowed = 'move'
                            setDragState({ wsIdx: focusedWs, tileIdx, paneIdx })
                          }}
                        />
                        <PaneContent id={pane.id} title={pane.title} isFocused={isFocused} />

                        {/* Drop zone indicators */}
                        {isTarget && dragTarget.zone === 'top' && <div className="absolute top-0 left-0 right-0 h-0.5 bg-blue-400/80 rounded-t-xl z-30" />}
                        {isTarget && dragTarget.zone === 'bottom' && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-400/80 rounded-b-xl z-30" />}
                        {isTarget && dragTarget.zone === 'left' && <div className="absolute top-0 left-0 bottom-0 w-0.5 bg-blue-400/80 rounded-l-xl z-30" />}
                        {isTarget && dragTarget.zone === 'right' && <div className="absolute top-0 right-0 bottom-0 w-0.5 bg-blue-400/80 rounded-r-xl z-30" />}
                      </div>
                    </div>

                    {/* Pane resize handle */}
                    {paneIdx < tile.panes.length - 1 && (
                      <div
                        className="h-1 w-full flex-shrink-0 cursor-row-resize hover:bg-white/10 transition-colors rounded"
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


// {/* Split button */}
// {isFocusedTile && tile.panes.length < 4 && (
//   <button
//     className="flex-shrink-0 h-6 mr-2 rounded-lg border border-dashed border-white/10 text-white/20 hover:text-white/50 hover:border-white/20 hover:bg-white/5 transition-all text-xs"
//     onClick={e => { e.stopPropagation(); splitDown(focusedWs, tileIdx) }}
//   >+ split</button>
// )}


// {/* New tile button */}
// <div className="flex-shrink-0 flex items-center px-1">
//   <button
//     className="w-7 h-full max-h-24 rounded-lg border border-dashed border-white/10 text-white/20 hover:text-white/50 hover:border-white/20 hover:bg-white/5 transition-all text-sm flex items-center justify-center"
//     onClick={newTile}
//     title="New tile (⌘N)"
//   >+</button>
// </div>


// {/* Hint bar */}
// <div className="flex items-center gap-3 px-1 h-5 flex-shrink-0 text-[10px] text-white/15 select-none" data-tauri-drag-region>
//   {[['⌘N', 'tile'], ['⌘S', 'split'], ['⌘C', 'close pane'], ['⌘⇧C', 'close tile'], ['⌘H/L', '←→'], ['⌘J/K', '↑↓']].map(([k, l]) => (
//     <span key={k}><span className="text-white/25">{k}</span> {l}</span>
//   ))}
// </div>
