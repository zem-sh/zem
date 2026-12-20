import { memo, useEffect } from 'react'
import { type Pane } from '@/store/layout-store'
import { useSettingsStore } from '@/store/settings-store'
import { PaneViewRenderer } from '../pane-views'
import { paneMetaRegistry, type PaneAppTheme } from '@zem-sh/pane'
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
        'overflow-hidden rounded-lg outline-none',
        stacked ? 'relative flex w-full flex-col' : 'absolute',
        float && 'pointer-events-auto',
        float && dragging && 'select-none',
      )}
      style={float ? {
        // A floating tile is placed by its own rectangle, above the grid. It
        // eases into place with the docked tile's own transition, so floating
        // and docking animate alike; a drag or resize in flight must not lag
        // behind the pointer, so it turns the transition off.
        left: `${float.x * 100}%`,
        top: `${float.y * 100}%`,
        width: `${float.w * 100}%`,
        height: `${float.h * 100}%`,
        zIndex: 40 + float.z,
        transition: !layoutAnimations || dragging ? 'none' : 'all 0.2s cubic-bezier(0.25, 1, 0.5, 1)',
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
        left: `${pos.left}%`,
        top: `${pos.top}%`,
        width: `${pos.width}%`,
        height: `${pos.height}%`,
        transition: !layoutAnimations || isResizing ? 'none' : 'all 0.2s cubic-bezier(0.25, 1, 0.5, 1)',
      }}
      onPointerDown={float ? onFloatPointerDown : undefined}
    >
      {/* Drop zone indicators */}
      {showDropIndicators && (
        <div className="absolute inset-0 z-30 pointer-events-none rounded-lg overflow-hidden">
          <div
            className={cn(
              'absolute transition-all duration-100 top-0 left-0 right-0 h-1/4',
              dropZone === 'top' ? 'bg-primary/5' : '',
            )}
          />
          <div
            className={cn(
              'absolute transition-all duration-100 bottom-0 left-0 right-0 h-1/4',
              dropZone === 'bottom' ? 'bg-primary/5' : '',
            )}
          />
        </div>
      )}

      <div
        className={cn(
          'overflow-hidden relative',
          stacked ? 'w-full min-h-0 flex-1 px-2 pb-1' : 'w-full h-full pr-2.5 pb-2.5',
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
        onPointerDownCapture={() => { if (!viewer) onFocus(pane.id) }}
        onClick={() => { if (!viewer) onFocus(pane.id) }}
        onContextMenu={e => {
          if (!isActive) return
          e.preventDefault()
          const row = (e.target as HTMLElement).closest<HTMLElement>('[data-path]')
          onContextMenu(e, pane, row ? { targetPath: row.dataset.path } : undefined)
        }}
      >
        <div
          className={cn(
            'w-full h-full rounded-lg flex flex-col overflow-hidden bg-pane'
          )}
          style={{
            opacity: isFocused ? theme.activePaneOpacity / 100 : theme.inactivePaneOpacity / 100,
            borderWidth: pane.kind.endsWith(':notes') ? '0px' : theme.borderSize > 0 ? `${theme.borderSize}px` : '0px',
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
  a.onContextMenu === b.onContextMenu &&
  a.onPaneResizeStart === b.onPaneResizeStart &&
  a.onFocus === b.onFocus)
