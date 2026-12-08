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

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { RangeMap } from '@zem-sh/command-search'
import { CommandCollection, CommandGroup, CommandGroupLabel } from '@/components/command'
import type { EngineGroup } from './engine'
import { PaletteRow } from './row'
import type { PaletteItem } from './types'

/** Rough heights, replaced by real measurements as rows mount. */
const HEADER_ESTIMATE = 28
const ROW_ESTIMATE = 40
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

function GroupLabel({ group }: { group: EngineGroup }) {
  return (
    <CommandGroupLabel className="flex items-center justify-between gap-2">
      <span>{group.label}</span>
      <span className="tabular-nums">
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
        {groups.map((group) => (
          <CommandGroup items={group.items} key={group.id}>
            <GroupLabel group={group} />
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

  const virtualizer = useVirtualizer({
    count: model.rows.length,
    getScrollElement: () => scrollElement,
    estimateSize: (index) =>
      model.rows[index]?.kind === 'header' ? HEADER_ESTIMATE : ROW_ESTIMATE,
    overscan: OVERSCAN,
  })

  // Base UI leaves the scroller to a virtualized list: a new query starts at the
  // top instead of inheriting the previous scroll position.
  useEffect(() => {
    virtualizer.scrollToOffset(0)
  }, [virtualizer, query])

  // Enter clicks the highlighted row, so it has to be mounted.
  useEffect(() => {
    if (highlightedId === undefined) return
    const index = model.rows.findIndex(
      (row) => row.kind === 'item' && row.item?.id === highlightedId,
    )
    if (index >= 0) virtualizer.scrollToIndex(index, { align: 'auto' })
  }, [virtualizer, model, highlightedId])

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
                  <GroupLabel group={row.group} />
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
