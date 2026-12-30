import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import type { DragState, Pane, PaneDragTarget, Tab } from '@/store/layout-store'
import { useTilingPreviewStore } from '@/store/tiling-preview-store'
import { useSettingsStore } from '@/store/settings-store'
import { animateScrollLeft } from '@/lib/layout-motion'
import { computePaneLayout, getColumnPanes, paneDropState, isFloating, isMinimized, visibleTabPaneId, paneSpacingInsets, type PaneTheme, type TilingSpacing } from '@/types/tiling'
import type { PaneAppTheme } from '@zem-sh/pane'
import { useFocusedPaneSync } from '@zem-sh/keybinding'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { useDomPaneFocusSync } from './use-dom-pane-focus-sync'
import { PaneItem } from './pane-item'
import { PaneResizeHandle } from './pane-resize-handle'
import { ZemDotGlyph } from '@/components/zem-dot-glyph'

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
  spacing,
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
  spacing: TilingSpacing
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
  const layout = useMemo(
    () => computePaneLayout(columns.map(c => ({ ...c, pin: null })), layoutPanes, false, focusedPaneId),
    [columns, layoutPanes, focusedPaneId],
  )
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
      <div className="absolute inset-0 flex items-center justify-center">
        <ZemDotGlyph size={24} />
      </div>
    )
  }

  const scrollToColumn = (index: number) => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const motion = useSettingsStore.getState()
    animateScrollLeft(scroller, index * scroller.clientWidth, {
      enabled: motion.layoutAnimations,
      stiffness: motion.layoutAnimationStiffness,
      dampingRatio: motion.layoutAnimationDampingRatio,
    })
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
        className="absolute flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain scrollbar-none"
        style={{
          top: spacing.outerTop,
          right: spacing.outerRight,
          bottom: spacing.outerBottom,
          left: spacing.outerLeft,
        }}
      >
        {columns.map(column => {
          const columnPanes = getColumnPanes(panes, column.id)
          const tabbed = column.display === 'tabbed' && columnPanes.length > 1
          const visibleId = tabbed ? visibleTabPaneId(column, columnPanes, focusedPaneId) : undefined
          const shown = tabbed ? columnPanes.filter(p => p.id === visibleId) : columnPanes
          return (
            <div
              key={column.id}
              data-mobile-column={column.id}
              className="relative flex h-full w-full shrink-0 snap-start snap-always flex-col overflow-y-auto overscroll-contain"
            >
              {tabbed && visibleId != null && (
                <div className="flex shrink-0 gap-1 overflow-x-auto px-2 py-1">
                  {columnPanes.map(pane => (
                    <button
                      key={pane.id}
                      type="button"
                      onClick={() => onFocus(pane.id)}
                      className={`rounded-md px-2 py-1 text-xs ${pane.id === visibleId ? 'bg-background text-foreground' : 'text-muted-foreground'}`}
                    >
                      {pane.title || pane.kind}
                    </button>
                  ))}
                </div>
              )}
              {shown.map((pane, index) => {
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
                      theme={theme}
                      appTheme={appTheme}
                      showDropIndicators={drop.showIndicators}
                      dropZone={drop.dropZone}
                      isResizing={isResizing}
                      // Mobile has no other affordance for closing, splitting or
                      // adding panes, so the full header is never optional here.
                      showHeader
                      stacked
                      insets={paneSpacingInsets([{ ...column, pin: null }], pane, pos, spacing)}
                      onContextMenu={onContextMenu}
                      onPaneResizeStart={onPaneResizeStart}
                      onFocus={onFocus}
                      viewer={viewer}
                    />
                    {!tabbed && index < shown.length - 1 && (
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
              {dragState && dragTarget?.columnId === column.id &&
                (dragTarget.zone === 'left' || dragTarget.zone === 'right') && (
                <div
                  data-column-drop-indicator
                  className={`pointer-events-none absolute inset-y-0 z-30 w-1/2 bg-primary/10 ${
                    dragTarget.zone === 'left' ? 'left-0 rounded-l-lg' : 'right-0 rounded-r-lg'
                  }`}
                />
              )}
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
