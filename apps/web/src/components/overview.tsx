import { useEffect, useMemo, useState, useRef } from 'react'
import { cn } from '@/lib/utils'
import { useLayoutStore, type Pane, getActiveColumns, getActivePanes } from '@/store/layout-store'
import { useRegisteredPane, Icon } from '@zem-sh/pane'
import { resolvePaneTitle } from '@/lib/pane-title'
import { HugeiconsIcon } from '@hugeicons/react'
import { Cancel01Icon, CornerDownLeftIcon, Search01Icon } from '@hugeicons/core-free-icons'
import { Button } from './ui/button'

export function Overview() {
  const sessions = useLayoutStore(s => s.sessions)
  const focusedWs = useLayoutStore(s => s.focusedWs)
  const overviewOpen = useLayoutStore(s => s.overviewOpen)
  const overviewSelection = useLayoutStore(s => s.overviewSelection)
  const closeOverview = useLayoutStore(s => s.closeOverview)
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)

  // Build a flat list of visible (filtered) session indices
  const visibleWsIndices = useMemo(() => {
    if (!query.trim()) return sessions.map((_, i) => i)
    const q = query.toLowerCase()
    return sessions
      .map((w, i) => ({ w, i }))
      .filter(({ w }) => w.name.toLowerCase().includes(q))
      .map(({ i }) => i)
  }, [sessions, query])

  // Focus search input when opening
  useEffect(() => {
    if (overviewOpen) {
      const t = setTimeout(() => searchRef.current?.focus(), 50)
      return () => clearTimeout(t)
    } else {
      setQuery('')
    }
  }, [overviewOpen])

  // Clamp selection to visible sessions when filtering
  useEffect(() => {
    if (!overviewOpen || !overviewSelection || visibleWsIndices.length === 0) return
    const { wsIdx, columnId, rowIdx } = overviewSelection
    if (visibleWsIndices.includes(wsIdx)) {
      const session = sessions[wsIdx]!
      const columnPanes = getActivePanes(session).filter(p => p.columnId === columnId)
      const newRow = Math.min(rowIdx, columnPanes.length - 1)
      if (newRow !== rowIdx) {
        useLayoutStore.getState().setOverviewSelection({ wsIdx, columnId, rowIdx: newRow })
      }
    } else {
      const newWsIdx = visibleWsIndices[0]!
      const session = sessions[newWsIdx]!
      const firstColId = getActiveColumns(session)[0]?.id
      useLayoutStore.getState().setOverviewSelection({
        wsIdx: newWsIdx,
        columnId: firstColId ?? 0,
        rowIdx: 0,
      })
    }
  }, [overviewOpen, visibleWsIndices, sessions, overviewSelection])

  // Global keyboard handler
  useEffect(() => {
    if (!overviewOpen) return

    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      const s = useLayoutStore.getState()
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

      // Session nav: h / l / ArrowLeft / ArrowRight (when no selection yet, or session-level)
      if (key === 'h' || key === 'l' || key === 'ArrowLeft' || key === 'ArrowRight') {
        e.preventDefault()
        if (visibleWsIndices.length === 0) return
        const curIdx = sel ? visibleWsIndices.indexOf(sel.wsIdx) : 0
        if (curIdx < 0) return
        const delta = key === 'h' || key === 'ArrowLeft' ? -1 : 1
        const next = curIdx + delta
        if (next < 0 || next >= visibleWsIndices.length) return
        const targetWs = visibleWsIndices[next]!
        const session = sessions[targetWs]
        const firstColId = getActiveColumns(session)[0]?.id ?? 0
        s.setOverviewSelection({ wsIdx: targetWs, columnId: firstColId, rowIdx: 0 })
        return
      }

      // Column nav: j / k / ArrowDown / ArrowUp
      if (key === 'j' || key === 'k' || key === 'ArrowDown' || key === 'ArrowUp') {
        e.preventDefault()
        s.moveOverviewSelection('column', key === 'j' || key === 'ArrowDown' ? 1 : -1)
        return
      }

      if (key === 'g' && e.shiftKey) {
        e.preventDefault()
        const first = visibleWsIndices[0]
        if (first !== undefined) {
          const session = sessions[first]
          const firstColId = getActiveColumns(session)[0]?.id ?? 0
          s.setOverviewSelection({ wsIdx: first, columnId: firstColId, rowIdx: 0 })
        }
        return
      }
      if (key === 'G') {
        e.preventDefault()
        const last = visibleWsIndices[visibleWsIndices.length - 1]
        if (last !== undefined) {
          const session = sessions[last]
          const firstColId = getActiveColumns(session)[0]?.id ?? 0
          s.setOverviewSelection({ wsIdx: last, columnId: firstColId, rowIdx: 0 })
        }
        return
      }

      // 1..9 — select a session in the overview
      const num = parseInt(key, 10)
      if (!isNaN(num) && num >= 1 && num <= 9) {
        e.preventDefault()
        const target = visibleWsIndices[num - 1]
        if (target !== undefined) {
          const session = sessions[target]
          const firstColId = getActiveColumns(session)[0]?.id ?? 0
          s.setOverviewSelection({ wsIdx: target, columnId: firstColId, rowIdx: 0 })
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
      <div className="flex items-center gap-3 px-4 py-3 border-b border-border/40 md:px-6">
        <div className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Overview</span>
          <span className="hidden text-muted-foreground sm:inline">·</span>
          <span className="hidden sm:inline">{sessions.length} session{sessions.length !== 1 ? 's' : ''}</span>
        </div>
        <div className="relative min-w-0 flex-1 max-w-md mx-auto">
          <Icon
            icon={Search01Icon}
            size="md"
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search sessions…"
            aria-label="Search sessions"
            className="w-full h-8 pl-8 pr-3 rounded-md bg-muted/40 border border-border/40 text-sm outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50"
          />
        </div>
        <div className="hidden items-center gap-1.5 text-[10px] text-muted-foreground lg:flex">
          <KeyHint k="h" /><KeyHint k="l" /><span>session</span>
          <KeyHint k="j" /><KeyHint k="k" /><span>column</span>
          <KeyHint k="↵" /><span>focus</span>
          <KeyHint k="esc" />
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => closeOverview(false)}
          aria-label="Close overview"
          className="shrink-0 text-muted-foreground"
        >
          <HugeiconsIcon icon={Cancel01Icon} className="size-3.5" />
        </Button>
      </div>

      {/* Session grid */}
      <div className="flex-1 overflow-auto p-3 md:p-6">
        {visibleWsIndices.length === 0 ? (
          <div className="h-full flex items-center justify-center text-muted-foreground text-sm">
            No sessions match "{query}"
          </div>
        ) : (
          <div className="flex gap-4 h-full min-w-min">
            {visibleWsIndices.map((wsIdx) => (
              <SessionColumn
                key={wsIdx}
                wsIdx={wsIdx}
                isFocused={focusedWs === wsIdx}
                selection={overviewSelection}
                onSelectPane={(columnId, rowIdx) => {
                  useLayoutStore.getState().setOverviewSelection({ wsIdx, columnId, rowIdx })
                }}
                onCommit={() => closeOverview(true)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Footer hint */}
      <div className="px-4 py-2 border-t border-border/40 text-[11px] text-muted-foreground flex items-center gap-3 md:px-6">
        <Icon icon={CornerDownLeftIcon} size="sm" />
        <span>select pane</span>
        <span className="hidden text-muted-foreground sm:inline">·</span>
        <span className="hidden sm:inline">type / to search</span>
        <span className="hidden text-muted-foreground sm:inline">·</span>
        <span className="hidden sm:inline">1–9 to jump</span>
      </div>
    </div>
  )
}

function KeyHint({ k }: { k: string }) {
  return (
    <kbd className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded border border-border/60 bg-muted/40 text-[10px] font-mono text-muted-foreground">
      {k}
    </kbd>
  )
}

function SessionColumn({
  wsIdx,
  isFocused,
  selection,
  onSelectPane,
  onCommit,
}: {
  wsIdx: number
  isFocused: boolean
  selection: { wsIdx: number; columnId: number; rowIdx: number } | null
  onSelectPane: (columnId: number, rowIdx: number) => void
  onCommit: () => void
}) {
  const session = useLayoutStore(s => s.sessions[wsIdx])
  if (!session) return null
  const totalPanes = getActivePanes(session).length

  return (
    <div
      className={cn(
        "shrink-0 w-72 max-w-[calc(85vw/var(--app-zoom))] flex flex-col rounded-xl border bg-card/60 backdrop-blur-sm overflow-hidden transition-all",
        isFocused ? "border-primary/40 shadow-lg shadow-primary/5" : "border-border/50",
      )}
    >
      <div className="px-3 py-2 flex items-center justify-between border-b border-border/30">
        <div className="flex items-center gap-2 min-w-0">
          <span className={cn(
            "size-1.5 rounded-full",
            isFocused ? "bg-primary" : "bg-muted-foreground/30",
          )} />
          <span className="text-xs font-medium truncate">{session.name}</span>
          <span className="text-[10px] text-muted-foreground tabular-nums">#{wsIdx + 1}</span>
        </div>
        <span className="text-[10px] text-muted-foreground">
          {getActiveColumns(session).length} column{getActiveColumns(session).length !== 1 ? 's' : ''} · {totalPanes} pane{totalPanes !== 1 ? 's' : ''}
        </span>
      </div>
      <div className="flex-1 p-2 space-y-2 overflow-auto">
        {getActiveColumns(session).map((col) => {
          const colPanes = getActivePanes(session).filter(p => p.columnId === col.id).sort((a, b) => a.rowIndex - b.rowIndex)
          return (
            <div key={col.id} className="space-y-1">
              <div className="text-[9px] text-muted-foreground uppercase tracking-wider px-1">
                {`column ${col.id}`}
              </div>
              <div className="grid grid-cols-1 gap-1">
                {colPanes.map((pane, ri) => {
                  const isSel = selection?.wsIdx === wsIdx && selection.columnId === col.id && selection.rowIdx === ri
                  return (
                    <PaneCard
                      key={pane.id}
                      pane={pane}
                      selected={isSel}
                      onClick={() => {
                        onSelectPane(col.id, ri)
                        onCommit()
                      }}
                      onHover={() => onSelectPane(col.id, ri)}
                    />
                  )
                })}
              </div>
            </div>
          )
        })}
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
  const paneIcon = useRegisteredPane(pane.kind)?.icon
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={onHover}
      className={cn(
        "group relative w-full text-left rounded-md border bg-background/40 px-2 py-1.5 transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        selected
          ? "border-primary bg-primary/10 ring-1 ring-primary/30 scale-[1.02]"
          : "border-border/40 hover:border-border/70 hover:bg-background/60",
      )}
    >
      <div className="flex items-center gap-2 min-w-0">
        {paneIcon && <Icon icon={paneIcon} size="md" className={cn("shrink-0", selected ? "text-primary" : "text-muted-foreground")} />}
        <span className="text-xs font-medium truncate flex-1">{resolvePaneTitle(pane)}</span>
        <span className="text-[9px] font-mono text-muted-foreground tabular-nums shrink-0">#{pane.id}</span>
      </div>
    </button>
  )
}
