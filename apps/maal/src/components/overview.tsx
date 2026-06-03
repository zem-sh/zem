import { useEffect, useMemo, useState, useRef } from 'react'
import { cn } from '@/lib/utils'
import { useTilingStore, type Pane } from '@/store/tiling-store'
import { paneRegistry } from '@maal/pane'
import { Search, X, CornerDownLeft } from 'lucide-react'
import { Button } from './ui/button'

export function Overview() {
  const {
    workspaces,
    focusedWs,
    overviewOpen,
    overviewSelection,
    closeOverview,
  } = useTilingStore()
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)

  // Build a flat list of (ws, tile, pane) for the visible (filtered) workspaces
  const visibleWsIndices = useMemo(() => {
    if (!query.trim()) return workspaces.map((_, i) => i)
    const q = query.toLowerCase()
    return workspaces
      .map((w, i) => ({ w, i }))
      .filter(({ w }) => w.name.toLowerCase().includes(q))
      .map(({ i }) => i)
  }, [workspaces, query])

  // Focus search input when opening
  useEffect(() => {
    if (overviewOpen) {
      const t = setTimeout(() => searchRef.current?.focus(), 50)
      return () => clearTimeout(t)
    } else {
      setQuery('')
    }
  }, [overviewOpen])

  // Clamp selection to visible workspaces when filtering
  useEffect(() => {
    if (!overviewOpen || !overviewSelection || visibleWsIndices.length === 0) return
    const { wsIdx, tileIdx, paneIdx } = overviewSelection
    if (visibleWsIndices.includes(wsIdx)) {
      const ws = workspaces[wsIdx]!
      const newTile = Math.min(tileIdx, ws.tiles.length - 1)
      const newPane = Math.min(paneIdx, ws.tiles[newTile]!.panes.length - 1)
      if (newTile !== tileIdx || newPane !== paneIdx) {
        useTilingStore.getState().setOverviewSelection({ wsIdx, tileIdx: newTile, paneIdx: newPane })
      }
    } else {
      const newWsIdx = visibleWsIndices[0]!
      useTilingStore.getState().setOverviewSelection({
        wsIdx: newWsIdx,
        tileIdx: 0,
        paneIdx: 0,
      })
    }
  }, [overviewOpen, visibleWsIndices, workspaces, overviewSelection])

  // Global keyboard handler
  useEffect(() => {
    if (!overviewOpen) return

    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      const s = useTilingStore.getState()
      const sel = s.overviewSelection
      const key = e.key

      if (key === 'Escape') {
        e.preventDefault()
        s.closeOverview(false)
        return
      }
      if (key === 'Enter' || key === ' ') {
        e.preventDefault()
        s.closeOverview(true)
        return
      }

      if (key === '/' && !query.length) {
        e.preventDefault()
        searchRef.current?.focus()
        return
      }

      // Don't steal keys while typing in search
      const inSearch = document.activeElement === searchRef.current
      if (inSearch) return

      // Workspace nav: h / l / ArrowLeft / ArrowRight (when no selection yet, or workspace-level)
      if (key === 'h' || key === 'l' || key === 'ArrowLeft' || key === 'ArrowRight') {
        e.preventDefault()
        if (visibleWsIndices.length === 0) return
        const curIdx = sel ? visibleWsIndices.indexOf(sel.wsIdx) : 0
        if (curIdx < 0) return
        const delta = key === 'h' || key === 'ArrowLeft' ? -1 : 1
        const next = curIdx + delta
        if (next < 0 || next >= visibleWsIndices.length) return
        const targetWs = visibleWsIndices[next]!
        s.setOverviewSelection({ wsIdx: targetWs, tileIdx: 0, paneIdx: 0 })
        return
      }

      // Tile nav: j / k / ArrowDown / ArrowUp
      if (key === 'j' || key === 'k' || key === 'ArrowDown' || key === 'ArrowUp') {
        e.preventDefault()
        s.moveOverviewSelection('tile', key === 'j' || key === 'ArrowDown' ? 1 : -1)
        return
      }

      if (key === 'g' && e.shiftKey) {
        e.preventDefault()
        const first = visibleWsIndices[0]
        if (first !== undefined) s.setOverviewSelection({ wsIdx: first, tileIdx: 0, paneIdx: 0 })
        return
      }
      if (key === 'G') {
        e.preventDefault()
        const last = visibleWsIndices[visibleWsIndices.length - 1]
        if (last !== undefined) s.setOverviewSelection({ wsIdx: last, tileIdx: 0, paneIdx: 0 })
        return
      }

      // 1..9 — jump to workspace
      const num = parseInt(key, 10)
      if (!isNaN(num) && num >= 1 && num <= 9) {
        e.preventDefault()
        const target = visibleWsIndices[num - 1]
        if (target !== undefined) {
          s.setOverviewSelection({ wsIdx: target, tileIdx: 0, paneIdx: 0 })
          s.closeOverview(true)
        }
        return
      }
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [overviewOpen, query, visibleWsIndices])

  if (!overviewOpen) return null

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-background/80 backdrop-blur-xl animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeOverview(false)
      }}
    >
      {/* Header */}
      <div className="flex items-center gap-3 px-6 py-3 border-b border-border/40">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Overview</span>
          <span className="text-muted-foreground/60">·</span>
          <span>{workspaces.length} workspace{workspaces.length !== 1 ? 's' : ''}</span>
        </div>
        <div className="flex-1 max-w-md mx-auto relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground/60" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search workspaces…"
            className="w-full h-8 pl-8 pr-3 rounded-md bg-muted/40 border border-border/40 text-sm outline-none focus:border-ring/50"
          />
        </div>
        <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground/70">
          <KeyHint k="h" /><KeyHint k="l" /><span>workspace</span>
          <KeyHint k="j" /><KeyHint k="k" /><span>tile</span>
          <KeyHint k="↵" /><span>focus</span>
          <KeyHint k="esc" />
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => closeOverview(false)}
          className="text-muted-foreground"
        >
          <X className="size-3.5" />
        </Button>
      </div>

      {/* Workspace grid */}
      <div className="flex-1 overflow-auto p-6">
        {visibleWsIndices.length === 0 ? (
          <div className="h-full flex items-center justify-center text-muted-foreground text-sm">
            No workspaces match "{query}"
          </div>
        ) : (
          <div className="flex gap-4 h-full min-w-min">
            {visibleWsIndices.map((wsIdx) => (
              <WorkspaceColumn
                key={wsIdx}
                wsIdx={wsIdx}
                isFocused={focusedWs === wsIdx}
                selection={overviewSelection}
                onSelectPane={(tileIdx, paneIdx) => {
                  useTilingStore.getState().setOverviewSelection({ wsIdx, tileIdx, paneIdx })
                }}
                onCommit={() => closeOverview(true)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Footer hint */}
      <div className="px-6 py-2 border-t border-border/40 text-[11px] text-muted-foreground/70 flex items-center gap-3">
        <CornerDownLeft className="size-3" />
        <span>select pane</span>
        <span className="text-muted-foreground/30">·</span>
        <span>type / to search</span>
        <span className="text-muted-foreground/30">·</span>
        <span>1–9 to jump</span>
      </div>
    </div>
  )
}

function KeyHint({ k }: { k: string }) {
  return (
    <kbd className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded border border-border/60 bg-muted/40 text-[10px] font-mono text-muted-foreground/80">
      {k}
    </kbd>
  )
}

function WorkspaceColumn({
  wsIdx,
  isFocused,
  selection,
  onSelectPane,
  onCommit,
}: {
  wsIdx: number
  isFocused: boolean
  selection: { wsIdx: number; tileIdx: number; paneIdx: number } | null
  onSelectPane: (tileIdx: number, paneIdx: number) => void
  onCommit: () => void
}) {
  const ws = useTilingStore(s => s.workspaces[wsIdx])
  if (!ws) return null
  const totalPanes = ws.tiles.reduce((a, t) => a + t.panes.length, 0)

  return (
    <div
      className={cn(
        "shrink-0 w-72 flex flex-col rounded-xl border bg-card/60 backdrop-blur-sm overflow-hidden transition-all",
        isFocused ? "border-primary/40 shadow-lg shadow-primary/5" : "border-border/50",
      )}
    >
      <div className="px-3 py-2 flex items-center justify-between border-b border-border/30">
        <div className="flex items-center gap-2 min-w-0">
          <span className={cn(
            "size-1.5 rounded-full",
            isFocused ? "bg-primary" : "bg-muted-foreground/30",
          )} />
          <span className="text-xs font-medium truncate">{ws.name}</span>
          <span className="text-[10px] text-muted-foreground/60 tabular-nums">#{wsIdx + 1}</span>
        </div>
        <span className="text-[10px] text-muted-foreground/60">
          {ws.tiles.length} tile{ws.tiles.length !== 1 ? 's' : ''} · {totalPanes} pane{totalPanes !== 1 ? 's' : ''}
        </span>
      </div>
      <div className="flex-1 p-2 space-y-2 overflow-auto">
        {ws.tiles.map((tile, ti) => (
          <div key={tile.uuid} className="space-y-1">
            <div className="text-[9px] text-muted-foreground/50 uppercase tracking-wider px-1">
              tile {ti + 1}
            </div>
            <div className="grid grid-cols-1 gap-1">
              {tile.panes.map((pane, pi) => {
                const isSel = selection?.wsIdx === wsIdx && selection.tileIdx === ti && selection.paneIdx === pi
                return (
                  <PaneCard
                    key={pane.uuid}
                    pane={pane}
                    selected={isSel}
                    onClick={() => {
                      onSelectPane(ti, pi)
                      onCommit()
                    }}
                    onHover={() => onSelectPane(ti, pi)}
                  />
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function PaneCard({
  pane,
  selected,
  onClick,
  onHover,
}: {
  pane: Pane
  selected: boolean
  onClick: () => void
  onHover: () => void
}) {
  const Icon = paneRegistry.getIcon(pane.kind)
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={onHover}
      className={cn(
        "group relative w-full text-left rounded-md border bg-background/40 px-2 py-1.5 transition-all outline-none",
        selected
          ? "border-primary bg-primary/10 ring-1 ring-primary/30 scale-[1.02]"
          : "border-border/40 hover:border-border/70 hover:bg-background/60",
      )}
    >
      <div className="flex items-center gap-2 min-w-0">
        {Icon && <Icon className={cn("size-3.5 shrink-0", selected ? "text-primary" : "text-muted-foreground/70")} />}
        <span className="text-xs font-medium truncate flex-1">{pane.title}</span>
        <span className="text-[9px] font-mono text-muted-foreground/40 tabular-nums shrink-0">{pane.uuid}</span>
      </div>
    </button>
  )
}
