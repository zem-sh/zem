import { useEffect, useRef, useState } from 'react'
import { useLayoutStore, type Pane } from '@/store/layout-store'
import type { FloatRect } from '@/lib/api'
import type { PaneAppTheme } from '@zem-sh/pane'
import type { PaneRect, PaneTheme } from '@/types/tiling'
import { cn } from '@/lib/utils'
import { PaneItem } from './pane-item'

/** Height of the strip at the top of a floating pane that moves it. */
const TITLE_BAR_HEIGHT = 36
/** Smallest floating window, as a fraction of the tab viewport (matches the server). */
const MIN_SIZE = 0.1

/** The tile fills its wrapper: the wrapper owns the floating position. */
const FULL_RECT: PaneRect = { left: 0, top: 0, width: 100, height: 100, isLastInColumn: true }

/**
 * Every edge and corner resizes. Each handle names the edges it drags; the
 * ones it does not name stay exactly where they were.
 */
const RESIZE_HANDLES = [
  { edge: 'n', className: 'inset-x-0 top-0 h-1.5 cursor-ns-resize' },
  { edge: 's', className: 'inset-x-0 bottom-0 h-1.5 cursor-ns-resize' },
  { edge: 'w', className: 'inset-y-0 left-0 w-1.5 cursor-ew-resize' },
  { edge: 'e', className: 'inset-y-0 right-0 w-1.5 cursor-ew-resize' },
  { edge: 'nw', className: 'left-0 top-0 size-2.5 cursor-nwse-resize' },
  { edge: 'ne', className: 'right-0 top-0 size-2.5 cursor-nesw-resize' },
  { edge: 'sw', className: 'left-0 bottom-0 size-2.5 cursor-nesw-resize' },
  { edge: 'se', className: 'right-0 bottom-0 size-2.5 cursor-nwse-resize' },
] as const

type ResizeEdge = (typeof RESIZE_HANDLES)[number]['edge']
type DragMode = 'move' | ResizeEdge

interface FloatDrag {
  mode: DragMode
  startX: number
  startY: number
  start: FloatRect
  /** The tab viewport the rectangle is a fraction of, in pixels. */
  width: number
  height: number
}

const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value))

/**
 * The rectangle a drag produces, with `dx`/`dy` in fractions of the viewport.
 * Moving keeps the size and stays inside the viewport; resizing pins the edges
 * the handle does not touch, so the far side never drifts.
 */
function draggedRect(drag: FloatDrag, dx: number, dy: number): FloatRect {
  const { start, mode } = drag
  if (mode === 'move') {
    return {
      ...start,
      x: clamp(start.x + dx, 0, Math.max(0, 1 - start.w)),
      y: clamp(start.y + dy, 0, Math.max(0, 1 - start.h)),
    }
  }

  const right = start.x + start.w
  const bottom = start.y + start.h
  let { x, y, w, h } = start

  if (mode.includes('e')) w = clamp(start.w + dx, MIN_SIZE, 1 - start.x)
  if (mode.includes('s')) h = clamp(start.h + dy, MIN_SIZE, 1 - start.y)
  if (mode.includes('w')) {
    x = clamp(start.x + dx, 0, right - MIN_SIZE)
    w = right - x
  }
  if (mode.includes('n')) {
    y = clamp(start.y + dy, 0, bottom - MIN_SIZE)
    h = bottom - y
  }
  return { ...start, x, y, w, h }
}

/**
 * A pane detached from the column grid.
 *
 * Its rectangle is server-owned (fractions of the tab viewport), so the drag
 * and resize only preview locally and commit one rectangle on release. The
 * grip in the header still starts the tiling drag, which docks the pane where
 * it is dropped.
 */
export function FloatingPane({
  pane,
  wsId,
  isActive,
  isFocused,
  theme,
  appTheme,
  viewer,
  onContextMenu,
  onFocus,
}: {
  pane: Pane
  wsId: number
  isActive: boolean
  isFocused: boolean
  theme: PaneTheme
  appTheme: PaneAppTheme
  viewer?: boolean
  onContextMenu: (e: React.MouseEvent, pane: Pane, extra?: { targetPath?: string }) => void
  onFocus: (paneId: number) => void
}) {
  const rect = pane.layoutState?.float
  const wrapperRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<FloatDrag | null>(null)
  const latestRef = useRef<FloatRect | null>(null)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    if (!dragging) return

    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current
      if (!drag) return
      const next = draggedRect(
        drag,
        (e.clientX - drag.startX) / drag.width,
        (e.clientY - drag.startY) / drag.height,
      )
      latestRef.current = next
      useLayoutStore.getState().applyFloatRect(pane.id, next)
    }

    const onUp = () => {
      const final = latestRef.current
      dragRef.current = null
      latestRef.current = null
      setDragging(false)
      useLayoutStore.getState().endFloatDrag()
      if (final) {
        useLayoutStore.getState().setPaneState(pane.id, {
          rect: { x: final.x, y: final.y, w: final.w, h: final.h },
        })
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      // Unmounted mid-drag (the pane was closed, the tab changed): nothing
      // else will end it, and a stuck drag would keep snapshots off the pane.
      useLayoutStore.getState().endFloatDrag()
    }
  }, [dragging, pane.id])

  if (!rect) return null

  const onPointerDown = (e: React.PointerEvent) => {
    if (viewer) return
    const wrapper = wrapperRef.current
    // The box the rectangle is a fraction of — the pane's own percentages
    // resolve against it, so pixel deltas have to be measured against it too.
    const container = wrapper?.offsetParent as HTMLElement | null
    if (!wrapper || !container) return
    const width = container.clientWidth
    const height = container.clientHeight
    if (!width || !height) return

    // The edges and corners resize; the title bar moves. Buttons and the grip
    // keep their own behaviour (the grip starts the tiling drag, which docks
    // this pane wherever it is dropped).
    const target = e.target as HTMLElement
    const edge = target.closest('[data-float-resize]')?.getAttribute('data-float-resize')
    const mode: DragMode | null = edge
      ? (edge as ResizeEdge)
      : !target.closest('button, [data-drag-handle]') &&
          e.clientY - wrapper.getBoundingClientRect().top <= TITLE_BAR_HEIGHT
        ? 'move'
        : null
    if (!mode) return

    e.preventDefault()
    e.stopPropagation()
    dragRef.current = { mode, startX: e.clientX, startY: e.clientY, start: rect, width, height }
    latestRef.current = rect
    setDragging(true)
    useLayoutStore.getState().beginFloatDrag(pane.id)
    useLayoutStore.getState().raisePane(pane.id)
  }

  return (
    <div
      ref={wrapperRef}
      data-float-pane-id={pane.id}
      className={cn('absolute pointer-events-auto', dragging && 'select-none')}
      style={{
        left: `${rect.x * 100}%`,
        top: `${rect.y * 100}%`,
        width: `${rect.w * 100}%`,
        height: `${rect.h * 100}%`,
        zIndex: 40 + rect.z,
      }}
      onPointerDown={onPointerDown}
    >
      <PaneItem
        pane={pane}
        pos={FULL_RECT}
        wsId={wsId}
        isActive={isActive}
        isFocused={isFocused}
        theme={theme}
        appTheme={appTheme}
        showDropIndicators={false}
        dropZone={null}
        isResizing={dragging}
        // A floating pane always keeps its header: it is the only way to move,
        // dock or restore it.
        showHeader
        onContextMenu={onContextMenu}
        onPaneResizeStart={() => {}}
        onFocus={onFocus}
        viewer={viewer}
      />
      {RESIZE_HANDLES.map(({ edge, className }) => (
        <div key={edge} data-float-resize={edge} className={cn('absolute z-40', className)} />
      ))}
    </div>
  )
}
