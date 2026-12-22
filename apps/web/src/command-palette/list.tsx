// ─── Row list ─────────────────────────────────────────────────────────────────
// Two renderers over the same grouped result:
//
//   static      every group renders all of its rows (Base UI's collection)
//   virtualized one flat list of header + item rows, windowed by
//               `useVirtualizer`, with Base UI told the list is external
//
// The virtualized path needs three things from Base UI to stay correct:
//   • the root's `items` (the flat item ids) so navigation bounds cover rows
//     that are not mounted — holes in the registry are navigable;
//   • an explicit `index` on every item, since DOM order no longer implies it;
//   • the highlighted row scrolled into view, because Enter clicks it.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { RangeMap } from '@zem-sh/command-search'
import { CommandCollection, CommandGroup, CommandGroupLabel } from '@/components/command'
import { cn } from '@/lib/utils'
import type { EngineGroup } from './engine'
import { PaletteRow } from './row'
import type { PaletteItem } from './types'

/** Rough heights, replaced by real measurements as rows mount. */
const HEADER_ESTIMATE = 32
const ROW_ESTIMATE = 42
const OVERSCAN = 6

export interface PaletteRowEntry {
  key: string
  kind: 'header' | 'item'
  group: EngineGroup
  item?: PaletteItem
  /** Position among items only — what Base UI's `index` prop expects. */
  itemIndex?: number
}

export interface PaletteRowModel {
  rows: PaletteRowEntry[]
  /** Item ids in render order, for the Autocomplete root's `items`. */
  itemIds: string[]
}

export function buildPaletteRows(groups: readonly EngineGroup[]): PaletteRowModel {
  const rows: PaletteRowEntry[] = []
  const itemIds: string[] = []
  for (const group of groups) {
    rows.push({ key: `header:${group.id}`, kind: 'header', group })
    for (const item of group.items) {
      rows.push({ key: item.id, kind: 'item', group, item, itemIndex: itemIds.length })
      itemIds.push(item.id)
    }
  }
  return { rows, itemIds }
}

function GroupLabel({ group, first = false }: { group: EngineGroup; first?: boolean }) {
  return (
    <CommandGroupLabel
      className={cn(
        'flex items-center justify-between gap-2 px-2.5 pb-1.5 text-[10px] text-muted-foreground/80',
        first ? 'pt-1' : 'pt-2.5',
      )}
    >
      <span className="font-medium tracking-wider uppercase">{group.label}</span>
      <span className="text-[10px] tracking-normal text-muted-foreground/60 tabular-nums">
        {group.total}
        {group.hidden > 0 ? ` · +${group.hidden} more` : ''}
      </span>
    </CommandGroupLabel>
  )
}

interface PaletteListProps {
  model: PaletteRowModel
  groups: readonly EngineGroup[]
  ranges?: Map<string, RangeMap>
  virtualized: boolean
  /** Deferred query, used to return to the top on a new search. */
  query: string
  /** Item id Base UI currently highlights, kept mounted. */
  highlightedId?: string
  onExecute: (item: PaletteItem) => void
  /** Dev-only: how many rows the window currently holds. */
  onMountedRowsChange?: (count: number) => void
}

export function PaletteList({
  model,
  groups,
  ranges,
  virtualized,
  query,
  highlightedId,
  onExecute,
  onMountedRowsChange,
}: PaletteListProps) {
  if (!virtualized) {
    return (
      <>
        {groups.map((group, groupIndex) => (
          <CommandGroup items={group.items} key={group.id}>
            <GroupLabel group={group} first={groupIndex === 0} />
            <CommandCollection>
              {(item: PaletteItem) => (
                <PaletteRow
                  key={item.id}
                  item={item}
                  ranges={ranges?.get(item.id)}
                  onExecute={onExecute}
                />
              )}
            </CommandCollection>
          </CommandGroup>
        ))}
      </>
    )
  }
  return (
    <VirtualRows
      model={model}
      ranges={ranges}
      query={query}
      highlightedId={highlightedId}
      onExecute={onExecute}
      onMountedRowsChange={onMountedRowsChange}
    />
  )
}

function VirtualRows({
  model,
  ranges,
  query,
  highlightedId,
  onExecute,
  onMountedRowsChange,
}: Omit<PaletteListProps, 'groups' | 'virtualized'>) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [scrollElement, setScrollElement] = useState<HTMLElement | null>(null)

  // The list is wrapped in a ScrollArea; its viewport is the scroller.
  useLayoutEffect(() => {
    const viewport = containerRef.current?.closest('.pane-scroll-viewport')
    setScrollElement(viewport instanceof HTMLElement ? viewport : null)
  }, [])

  // Keep the callbacks stable so the virtualizer does not invalidate its
  // measurement cache on every render (e.g. while scrolling).
  const rowsRef = useRef(model.rows)
  rowsRef.current = model.rows
  const getScrollElement = useCallback(() => scrollElement, [scrollElement])
  // Key by row identity, not index: a group header and an item can trade
  // positions between queries, and a cached item height must not be reused
  // for a header (or vice versa).
  const getItemKey = useCallback((index: number) => rowsRef.current[index]?.key ?? index, [])
  const estimateSize = useCallback(
    (index: number) => (rowsRef.current[index]?.kind === 'header' ? HEADER_ESTIMATE : ROW_ESTIMATE),
    [],
  )

  const virtualizer = useVirtualizer({
    count: model.rows.length,
    getScrollElement,
    getItemKey,
    estimateSize,
    overscan: OVERSCAN,
    // The list has its own padding inside the scroll viewport; keep the active
    // row clear of the viewport edges when it is scrolled into view.
    scrollPaddingStart: 4,
    scrollPaddingEnd: 12,
  })

  // Base UI leaves the scroller to a virtualized list: a new query starts at the
  // top instead of inheriting the previous scroll position.
  useEffect(() => {
    virtualizer.scrollToOffset(0)
  }, [virtualizer, query])

  // Enter clicks the highlighted row, so it has to be mounted. Only follow a
  // change in the highlight itself: re-renders while the user scrolls must not
  // yank the list back to an unchanged (possibly off-screen) highlight.
  const lastHighlightedRef = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (highlightedId === undefined) {
      lastHighlightedRef.current = undefined
      return
    }
    if (lastHighlightedRef.current === highlightedId) return
    lastHighlightedRef.current = highlightedId
    const reveal = () => {
      const index = rowsRef.current.findIndex(
        (row) => row.kind === 'item' && row.item?.id === highlightedId,
      )
      if (index >= 0) virtualizer.scrollToIndex(index, { align: 'auto' })
    }
    reveal()
    // Newly mounted rows measure to their real height after the first scroll;
    // one more pass keeps the row fully inside the viewport after that shift.
    const raf = requestAnimationFrame(reveal)
    return () => cancelAnimationFrame(raf)
  }, [virtualizer, highlightedId])

  const virtualRows = virtualizer.getVirtualItems()

  useEffect(() => {
    onMountedRowsChange?.(virtualRows.length)
  }, [virtualRows.length, onMountedRowsChange])

  // Rows are positioned against the container, so the group wrappers can stay
  // in normal flow (they only carry `role="group"` and the label id).
  const chunks: Array<{ group: EngineGroup; entries: typeof virtualRows }> = []
  for (const virtualRow of virtualRows) {
    const row = model.rows[virtualRow.index]
    if (row === undefined) continue
    const last = chunks[chunks.length - 1]
    if (last !== undefined && last.group.id === row.group.id) {
      last.entries.push(virtualRow)
      continue
    }
    chunks.push({ group: row.group, entries: [virtualRow] })
  }

  return (
    <div
      ref={containerRef}
      className="relative w-full"
      style={{ height: `${virtualizer.getTotalSize()}px` }}
    >
      {chunks.map((chunk) => (
        <CommandGroup key={chunk.group.id}>
          {chunk.entries.map((virtualRow) => {
            const row = model.rows[virtualRow.index]
            if (row === undefined) return null
            return (
              <div
                key={row.key}
                className="absolute top-0 left-0 w-full"
                data-index={virtualRow.index}
                ref={virtualizer.measureElement}
                style={{ transform: `translateY(${virtualRow.start}px)` }}
              >
                {row.kind === 'header' ? (
                  <GroupLabel group={row.group} first={virtualRow.index === 0} />
                ) : (
                  <PaletteRow
                    item={row.item!}
                    index={row.itemIndex}
                    ranges={ranges?.get(row.item!.id)}
                    onExecute={onExecute}
                  />
                )}
              </div>
            )
          })}
        </CommandGroup>
      ))}
    </div>
  )
}
