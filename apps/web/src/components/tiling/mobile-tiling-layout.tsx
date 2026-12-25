import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import type { DragState, Pane, PaneDragTarget, Tab } from '@/store/layout-store'
import { useTilingPreviewStore } from '@/store/tiling-preview-store'
import { computePaneLayout, getColumnPanes, paneDropState, isFloating, isMinimized, type PaneTheme } from '@/types/tiling'
import type { PaneAppTheme } from '@zem-sh/pane'
import { useFocusedPaneSync } from '@zem-sh/keybinding'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { useDomPaneFocusSync } from './use-dom-pane-focus-sync'
import { PaneItem } from './pane-item'
import { PaneResizeHandle } from './pane-resize-handle'

/**
 * Narrow-viewport presentation of a tiled session.
 *
 * Tiling is inherently column-based, so on a phone each column becomes a
 * full-width page in a horizontal snap scroller. Panes inside a column keep
 * their vertical order and share its height; columns with many panes scroll
 * vertically instead of shrinking every pane to an unusable size.
 */
export function MobileTilingLayout({
  wsId,
  tab,
  isActive,
  focusedPaneId,
  theme,
  appTheme,
  dragState,
  dragTarget,
  isResizing,
  onContextMenu,
  onPaneResizeStart,
  onFocus,
  viewer,
}: {
  wsId: number
  tab: Tab
  isActive: boolean
  focusedPaneId: number | null | undefined
  theme: PaneTheme
  appTheme: PaneAppTheme
  dragState: DragState | null
  dragTarget: PaneDragTarget | null
  isResizing: boolean
  onContextMenu: (e: React.MouseEvent, pane: Pane, extra?: { targetPath?: string }) => void
  onPaneResizeStart: (e: React.PointerEvent, paneId: number, columnId: number) => void
  onFocus: (paneId: number) => void
  viewer?: boolean
}) {
  const columns = tab.columns
  // Floating panes are drawn by the session's floating layer, not as a column
  // page; minimized ones are out of the layout entirely — the tab bar parks
  // them until they are restored.
  const panes = useMemo(
    () => tab.panes.filter(p => !isFloating(p) && !isMinimized(p)),
    [tab.panes],
  )
  // Live drag preview (same preview store the desktop grid reads).
  const previewPaneHeights = useTilingPreviewStore(s => (
    s.paneHeights && panes.some(p => p.id === s.paneHeights!.paneId) ? s.paneHeights : null
  ))
  const layoutPanes = useMemo(() => {
    if (!previewPaneHeights) return panes
    const { paneId, height, neighborId, neighborHeight } = previewPaneHeights
    return panes.map(p => {
      if (p.id === paneId) return { ...p, height }
      if (p.id === neighborId) return { ...p, height: neighborHeight }
      return p
    })
  }, [panes, previewPaneHeights])
  const layout = useMemo(() => computePaneLayout(columns, layoutPanes), [columns, layoutPanes])
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [activeIndex, setActiveIndex] = useState(0)

  const focusedColumnId = panes.find(p => p.id === focusedPaneId)?.columnId
  const focusedColumnIndex = columns.findIndex(c => c.id === focusedColumnId)

  // The engine owns pane scope activation; feed it the focused pane here too so
  // pane-private bindings work in the mobile layout, not just the desktop one.
  useFocusedPaneSync(getKeybindingEngine(), focusedPaneId ?? null)
  useDomPaneFocusSync(focusedPaneId)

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
                const drop = paneDropState(pane, dragState, dragTarget)
                return (
                  <Fragment key={pane.id}>
                    <PaneItem
                      pane={pane}
                      pos={pos}
                      wsId={wsId}
                      isActive={isActive}
                      isFocused={pane.id === focusedPaneId}
                      theme={theme}
                      appTheme={appTheme}
                      showDropIndicators={drop.showIndicators}
                      dropZone={drop.dropZone}
                      isResizing={isResizing}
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
