import { memo, useEffect } from 'react'
import { type Pane, useLayoutStore } from '@/store/layout-store'
import { useSettingsStore } from '@/store/settings-store'
import { PaneViewRenderer } from '../pane-views'
import { paneMetaRegistry, type PaneAppTheme } from '@zem-sh/pane'
import { Icon } from '@zem-sh/ui'
import { GripHorizontalIcon } from '@hugeicons/core-free-icons'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { cn } from '@/lib/utils'
import { PaneHeader } from './pane-header'
import { PaneResizeHandle } from './pane-resize-handle'
import { FLOAT_RESIZE_HANDLES, useFloatDrag } from './floating-pane'
import type { DropZone } from '@/store/layout-store'
import type { FloatRect } from '@/lib/api'
import type { PaneRect, PaneTheme } from '@/types/tiling'

export const PaneItem = memo(function PaneItem({
  pane,
  pos,
  wsId,
  isActive,
  isFocused,
  theme,
  appTheme,
  showDropIndicators,
  dropZone,
  isResizing,
  showHeader,
  onContextMenu,
  onPaneResizeStart,
  onFocus,
  viewer = false,
  stacked = false,
  float = null,
  flush = false,
}: {
  pane: Pane
  pos: PaneRect
  wsId: number
  isActive: boolean
  isFocused: boolean
  theme: PaneTheme
  appTheme: PaneAppTheme
  /** Draw the top/bottom drop strips (the tile shares the drag target's column). */
  showDropIndicators: boolean
  /** The active drop zone on this tile, if it is the drop target. */
  dropZone: DropZone | null
  /** A pane or column resize is in flight — suppress layout transitions. */
  isResizing: boolean
  showHeader: boolean
  onContextMenu: (e: React.MouseEvent, pane: Pane, extra?: { targetPath?: string }) => void
  onPaneResizeStart: (e: React.PointerEvent, paneId: number, columnId: number) => void
  onFocus: (paneId: number) => void
  viewer?: boolean
  /** Render as a vertical flow item (mobile column pages) instead of an
   *  absolutely positioned tile. */
  stacked?: boolean
  /**
   * Detach the tile from the column grid: it positions itself from this
   * rectangle, drags by its header and resizes from every edge. `null` keeps
   * the tile docked. The same element renders in both modes, so toggling float
   * never remounts the pane inside it.
   */
  float?: FloatRect | null
  /** Drop the tiling gutter so a floating-desktop window fills its rectangle. */
  flush?: boolean
}) {
  const { rootRef, dragging, onPointerDown: onFloatPointerDown } = useFloatDrag(pane.id, float, viewer)

  useEffect(() => {
    if (pane.cwd) {
      paneMetaRegistry.set(pane.id, { cwd: pane.cwd })
    }
  }, [pane.id, pane.cwd])

  // The engine owns pane scope activation (via setFocusedPane); on unmount the
  // host prunes everything the pane registered so a closed pane can never leave
  // bindings — active or inert — behind.
  useEffect(() => {
    const id = pane.id
    return () => { getKeybindingEngine().forgetPane(id) }
  }, [pane.id])

  // `forgetPane` above also drops the scope and clears the engine's focused
  // pane, and `useFocusedPaneSync` only re-runs when the store's id *changes*.
  // A focused tile that remounts with an unchanged id (mobile ↔ desktop swap,
  // a pane leaving and re-entering the rendered set) would therefore leave the
  // engine with no pane scope at all, and every pane-local binding dead until
  // focus moved. Re-assert it from the tile itself.
  useEffect(() => {
    if (isFocused) getKeybindingEngine().setFocusedPane(pane.id)
  }, [pane.id, isFocused])

  const layoutAnimations = useSettingsStore(s => s.layoutAnimations)
  const activatePane = () => {
    if (viewer) return
    onFocus(pane.id)
    if (float) useLayoutStore.getState().raisePane(pane.id)
  }

  return (
    <div
      ref={rootRef}
      data-pane-id={pane.id}
      data-pane-tile-id={pane.id}
      data-column-id={pane.columnId}
      data-float-pane-id={float ? pane.id : undefined}
      // Focusable so pane switching can move DOM focus here; without this, an
      // editable in another pane (CodeMirror, terminal, an input) keeps
      // document focus after an app-level pane switch and swallows the keys.
      tabIndex={-1}
      className={cn(
        'rounded-lg outline-none',
        // A float's shadow has to paint outside the tile; docked tiles still
        // clip to their rounded frame.
        float ? 'overflow-visible' : 'overflow-hidden',
        stacked ? 'relative flex w-full flex-col' : 'absolute',
        // Every tile is drawn in a layer that lets clicks through its gaps.
        'pointer-events-auto',
        float && dragging && 'select-none',
      )}
      style={float ? {
        // A floating tile is placed by its own rectangle, above the grid. It
        // eases into place with the docked tile's own transition, so floating
        // and docking animate alike; a drag or resize in flight must not lag
        // behind the pointer, so it turns the transition off.
        // A float is portaled into a layer outside the scrolling grid, so
        // these percentages already resolve against the tab viewport.
        left: `${float.x * 100}%`,
        top: `${float.y * 100}%`,
        width: `${float.w * 100}%`,
        height: `${float.h * 100}%`,
        zIndex: 40 + float.z,
        transition: !layoutAnimations || dragging ? 'none' : 'left 0.2s cubic-bezier(0.25, 1, 0.5, 1), top 0.2s cubic-bezier(0.25, 1, 0.5, 1), width 0.2s cubic-bezier(0.25, 1, 0.5, 1), height 0.2s cubic-bezier(0.25, 1, 0.5, 1)',
      } : stacked ? {
        // `pane.height` is a relative weight (panes default to 1 each), not a
        // fraction of the column. A lone pane left with a weight below 1 would
        // only receive that fraction of the free space — flexbox multiplies
        // the free space by the sum of grow factors when that sum is under 1 —
        // leaving the rest of the column empty. `pos.height` is the normalized
        // share of the column (shares sum to 100), so the pane always fills.
        flexGrow: pos.height,
        flexBasis: 0,
        // A floor keeps dense columns scrollable instead of crushing panes,
        // while staying low enough that the resize handles have real range.
        minHeight: 'calc(20dvh / var(--app-zoom))',
        transition: !layoutAnimations || isResizing ? 'none' : 'flex-grow 0.2s cubic-bezier(0.25, 1, 0.5, 1)',
      } : {
        // A docked tile sits in the same layer as the floats, so its grid
        // position has to subtract the grid's own scroll; the layer publishes
        // that as `--grid-scroll-x`. Subtracting it with a transform instead
        // of inside `left` keeps the scroll on the compositor: no layout of the
        // tile or its pane contents per scroll frame. A float does not subtract
        // it, which keeps floats still while the grid scrolls underneath.
        left: `${pos.left}%`,
        transform: 'translateX(calc(-1 * var(--grid-scroll-x, 0px)))',
        top: `${pos.top}%`,
        width: `${pos.width}%`,
        height: `${pos.height}%`,
        // `--tile-transition` is `none` while the grid scrolls, so following
        // the scroll does not ease every tile behind it.
        transition: !layoutAnimations || isResizing ? 'none' : 'var(--tile-transition, left 0.2s cubic-bezier(0.25, 1, 0.5, 1), top 0.2s cubic-bezier(0.25, 1, 0.5, 1), width 0.2s cubic-bezier(0.25, 1, 0.5, 1), height 0.2s cubic-bezier(0.25, 1, 0.5, 1))',
      }}
      onPointerDown={float ? onFloatPointerDown : undefined}
    >
      <div
        className={cn(
          'relative',
          // The ring and shadow a float paints sit outside the pane's own
          // rounded frame, so this wrapper must not clip them — the frame
          // below still clips the pane's content. Docked tiles keep the clip.
          float ? 'overflow-visible' : 'overflow-hidden',
          stacked ? 'w-full min-h-0 flex-1 px-2 pb-1' : flush ? 'w-full h-full' : 'w-full h-full pr-2.5 pb-2.5',
        )}
        data-flash
        data-flash-action="click"
        data-flash-label={pane.title || pane.kind}
        // Capture phase: a click that never reaches this wrapper (a row button
        // calling stopPropagation, a control that swallows the event) used to
        // leave the engine's focused pane on whichever pane was focused before,
        // so this pane's local bindings stayed dead — and the other pane's
        // bindings fired instead. `onClick` stays for synthetic clicks (flash
        // mode dispatches a MouseEvent, which raises no pointerdown).
        onPointerDownCapture={activatePane}
        onClick={activatePane}
        onContextMenu={e => {
          if (!isActive) return
          e.preventDefault()
          activatePane()
          const row = (e.target as HTMLElement).closest<HTMLElement>('[data-path]')
          onContextMenu(e, pane, row ? { targetPath: row.dataset.path } : undefined)
        }}
      >
        <div
          className={cn(
            'relative w-full h-full rounded-lg flex flex-col overflow-hidden bg-pane',
            float && (isFocused ? 'float-window-focused' : 'float-window'),
          )}
          style={{
            // Floating-desktop windows stay fully opaque when unfocused; the
            // tiling grid still dims inactive panes.
            opacity: flush || isFocused ? theme.activePaneOpacity / 100 : theme.inactivePaneOpacity / 100,
            borderWidth: theme.borderSize > 0 ? `${theme.borderSize}px` : '0px',
            borderStyle: 'solid',
            // Pane borders are their own setting; unset falls back to the
            // theme's shared border color.
            borderColor: (isFocused ? theme.activeBorderColor : theme.inactiveBorderColor) || 'var(--border)',
          }}
        >
          {showHeader && (
            <PaneHeader
              pane={pane}
              isFocused={isFocused}
              onFocus={onFocus}
              viewer={viewer}
            />
          )}
          {/* Without a header there is no grip to reorder/dock the tile, so
              reveal a small drag handle centered at the top when hovering
              anywhere along that top strip — the strip spans the pane width,
              keeping the grip's own height. */}
          {!showHeader && !viewer && !stacked && (
            <div
              data-drag-handle
              className="absolute inset-x-0 top-0 z-20 flex cursor-grab justify-center pt-1 pb-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground hover:opacity-100"
            >
              <Icon icon={GripHorizontalIcon} size="xs" />
            </div>
          )}
          <div className="flex-1 w-full min-h-0 overflow-hidden relative">
            <PaneViewRenderer
              kind={pane.kind}
              paneId={pane.id}
              isFocused={isFocused}
              isActive={isActive}
              sessionId={String(wsId)}
              params={pane.extra}
              theme={appTheme}
            />
            {/* Drop zone indicators: each zone covers the half of this pane the
                new column/row lands beside. Mounted while the pane is a target,
                fading opacity — a background-class swap never animated. The
                overlay lives inside the pane's own rounded frame (not the tile
                cell with its gutter), so it outlines the pane itself. */}
            {showDropIndicators && (
              <div className="absolute inset-0 z-30 pointer-events-none">
                <div
                  className={cn(
                    'absolute transition-opacity duration-100 top-0 left-0 right-0 h-1/2 bg-primary/10',
                    dropZone === 'top' ? 'opacity-100' : 'opacity-0',
                  )}
                />
                <div
                  className={cn(
                    'absolute transition-opacity duration-100 bottom-0 left-0 right-0 h-1/2 bg-primary/10',
                    dropZone === 'bottom' ? 'opacity-100' : 'opacity-0',
                  )}
                />
                <div
                  className={cn(
                    'absolute transition-opacity duration-100 left-0 top-0 bottom-0 w-1/2 bg-primary/10',
                    dropZone === 'left' ? 'opacity-100' : 'opacity-0',
                  )}
                />
                <div
                  className={cn(
                    'absolute transition-opacity duration-100 right-0 top-0 bottom-0 w-1/2 bg-primary/10',
                    dropZone === 'right' ? 'opacity-100' : 'opacity-0',
                  )}
                />
              </div>
            )}
            {viewer && (
              <div
                className="absolute inset-0 z-30"
                title="Read-only"
                onPointerDown={e => {
                  e.preventDefault()
                  e.stopPropagation()
                }}
                onPointerUp={e => {
                  e.preventDefault()
                  e.stopPropagation()
                }}
                onKeyDown={e => {
                  e.preventDefault()
                  e.stopPropagation()
                }}
                onKeyUp={e => {
                  e.preventDefault()
                  e.stopPropagation()
                }}
                onWheel={e => e.stopPropagation()}
              >
                <span className="absolute top-1 right-1 text-[10px] uppercase tracking-wider text-muted-foreground px-1.5 py-0.5 rounded bg-pane/80 pointer-events-none">
                  Read-only
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Pane resize handle (bottom). Stacked panes get a handle row between
          them from the mobile layout instead, and a floating tile resizes from
          its own edges. */}
      {!stacked && !float && !pos.isLastInColumn && (
        <PaneResizeHandle
          paneId={pane.id}
          columnId={pane.columnId}
          onResizeStart={onPaneResizeStart}
        />
      )}

      {float && FLOAT_RESIZE_HANDLES.map(({ edge, className }) => (
        <div key={edge} data-float-resize={edge} className={cn('absolute z-40', className)} />
      ))}
    </div>
  )
},
// `pos` is a fresh object on every layout pass even when the tile did not
// move, so compare it by value; everything else is identity-stable.
(a, b) =>
  a.pane === b.pane &&
  a.pos.left === b.pos.left &&
  a.pos.top === b.pos.top &&
  a.pos.width === b.pos.width &&
  a.pos.height === b.pos.height &&
  a.pos.isLastInColumn === b.pos.isLastInColumn &&
  a.wsId === b.wsId &&
  a.isActive === b.isActive &&
  a.isFocused === b.isFocused &&
  a.theme === b.theme &&
  a.appTheme === b.appTheme &&
  a.showDropIndicators === b.showDropIndicators &&
  a.dropZone === b.dropZone &&
  a.isResizing === b.isResizing &&
  a.showHeader === b.showHeader &&
  a.viewer === b.viewer &&
  a.stacked === b.stacked &&
  a.float === b.float &&
  a.flush === b.flush &&
  a.onContextMenu === b.onContextMenu &&
  a.onPaneResizeStart === b.onPaneResizeStart &&
  a.onFocus === b.onFocus)
