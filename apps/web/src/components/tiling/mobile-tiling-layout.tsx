import { Fragment, useEffect, useRef, useState } from 'react'
import type { Pane, Project } from '@/store/layout-store'
import { computePaneLayout, getColumnPanes, type DragInfo, type PaneTheme } from '@/types/tiling'
import type { PaneAppTheme } from '@zem-sh/pane'
import { getActiveColumns, getActivePanes } from '@/store/layout-store'
import { PaneItem } from './pane-item'
import { PaneResizeHandle } from './pane-resize-handle'

/**
 * Narrow-viewport presentation of a tiled project.
 *
 * Tiling is inherently column-based, so on a phone each column becomes a
 * full-width page in a horizontal snap scroller. Panes inside a column keep
 * their vertical order and share its height; columns with many panes scroll
 * vertically instead of shrinking every pane to an unusable size.
 */
export function MobileTilingLayout({
  project,
  focusedPaneId,
  theme,
  appTheme,
  drag,
  onContextMenu,
  onPaneResizeStart,
  onFocus,
  viewer,
}: {
  project: Project
  focusedPaneId: number | null | undefined
  theme: PaneTheme
  appTheme: PaneAppTheme
  drag: DragInfo
  onContextMenu: (e: React.MouseEvent, pane: Pane, extra?: { targetPath?: string }) => void
  onPaneResizeStart: (e: React.PointerEvent, paneId: number, columnId: number) => void
  onFocus: (paneId: number) => void
  viewer?: boolean
}) {
  const columns = getActiveColumns(project)
  const panes = getActivePanes(project)
  const layout = computePaneLayout(columns, panes)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [activeIndex, setActiveIndex] = useState(0)

  const focusedColumnId = panes.find(p => p.id === focusedPaneId)?.columnId
  const focusedColumnIndex = columns.findIndex(c => c.id === focusedColumnId)

  // Keep the indicator in sync when focus moves to a pane in another column.
  useEffect(() => {
    if (focusedColumnIndex >= 0) setActiveIndex(focusedColumnIndex)
  }, [focusedColumnIndex])

  if (columns.length === 0 || panes.length === 0) {
    return (
      <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
        <span>no panes in this tab.</span>
      </div>
    )
  }

  const scrollToColumn = (index: number) => {
    const scroller = scrollerRef.current
    if (!scroller) return
    scroller.scrollTo({ left: index * scroller.clientWidth, behavior: 'smooth' })
    const targetPane = getColumnPanes(panes, columns[index]?.id ?? -1)[0]
    if (targetPane) onFocus(targetPane.id)
  }

  return (
    <div className="absolute inset-0">
      <div
        ref={scrollerRef}
        onScroll={e => {
          const el = e.currentTarget
          if (!el.clientWidth) return
          const index = Math.round(el.scrollLeft / el.clientWidth)
          setActiveIndex(Math.min(columns.length - 1, Math.max(0, index)))
        }}
        className="absolute inset-0 flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain scrollbar-none"
      >
        {columns.map(column => {
          const columnPanes = getColumnPanes(panes, column.id)
          return (
            <div
              key={column.id}
              data-mobile-column={column.id}
              className="flex h-full w-full shrink-0 snap-start snap-always flex-col overflow-y-auto overscroll-contain"
            >
              {columnPanes.map((pane, index) => {
                const pos = layout.get(pane.id)
                if (!pos) return null
                return (
                  <Fragment key={pane.id}>
                    <PaneItem
                      pane={pane}
                      pos={pos}
                      wsId={project.id}
                      isActive
                      isFocused={pane.id === focusedPaneId}
                      theme={theme}
                      appTheme={appTheme}
                      drag={drag}
                      // Mobile has no other affordance for closing, splitting or
                      // adding panes, so the full header is never optional here.
                      showHeader
                      stacked
                      onContextMenu={onContextMenu}
                      onPaneResizeStart={onPaneResizeStart}
                      onFocus={onFocus}
                      viewer={viewer}
                    />
                    {index < columnPanes.length - 1 && (
                      <PaneResizeHandle
                        variant="bar"
                        paneId={pane.id}
                        columnId={column.id}
                        onResizeStart={onPaneResizeStart}
                      />
                    )}
                  </Fragment>
                )
              })}
            </div>
          )
        })}
      </div>

      {columns.length > 1 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <div className="pointer-events-auto flex items-center rounded-full bg-background/80 px-1 py-0.5 ring-1 ring-foreground/10 backdrop-blur">
            {columns.map((column, index) => (
              <button
                key={column.id}
                type="button"
                aria-label={`Go to column ${index + 1} of ${columns.length}`}
                aria-current={index === activeIndex ? 'true' : undefined}
                onClick={() => scrollToColumn(index)}
                className="flex h-6 w-5 items-center justify-center cursor-pointer"
              >
                <span
                  className={`h-1.5 rounded-full transition-all ${
                    index === activeIndex ? 'w-4 bg-foreground' : 'w-1.5 bg-foreground/30'
                  }`}
                />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
