import { useEffect, useRef, useState } from 'react'
import { useLayoutStore } from '@/store/layout-store'
import type { FloatRect } from '@/lib/api'

/** Height of the strip at the top of a floating pane that moves it. */
const TITLE_BAR_HEIGHT = 36
/** Smallest floating window, as a fraction of the tab viewport (matches the server). */
const MIN_SIZE = 0.1

/**
 * Every edge and corner resizes. Each handle names the edges it drags; the
 * ones it does not name stay exactly where they were.
 */
export const FLOAT_RESIZE_HANDLES = [
  { edge: 'n', className: 'inset-x-0 top-0 h-1.5 cursor-ns-resize' },
  { edge: 's', className: 'inset-x-0 bottom-0 h-1.5 cursor-ns-resize' },
  { edge: 'w', className: 'inset-y-0 left-0 w-1.5 cursor-ew-resize' },
  { edge: 'e', className: 'inset-y-0 right-0 w-1.5 cursor-ew-resize' },
  { edge: 'nw', className: 'left-0 top-0 size-2.5 cursor-nwse-resize' },
  { edge: 'ne', className: 'right-0 top-0 size-2.5 cursor-nesw-resize' },
  { edge: 'sw', className: 'left-0 bottom-0 size-2.5 cursor-nesw-resize' },
  { edge: 'se', className: 'right-0 bottom-0 size-2.5 cursor-nwse-resize' },
] as const

type ResizeEdge = (typeof FLOAT_RESIZE_HANDLES)[number]['edge']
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
 * Move and resize for a floating pane's tile.
 *
 * The tile draws itself from `rect` and keeps the same element whether the
 * pane is docked or floating, so the tile — and whatever the pane is showing
 * inside it — survives the toggle. `rect` is server-owned (fractions of the
 * tab viewport), so the drag and resize only preview locally and commit one
 * rectangle on release. Docked tiling panes keep a header grip for reorder;
 * floating windows move by the title bar.
 *
 * Pass `null` for a docked tile: the hook then reports nothing to attach.
 * On a tiling tab the header grip is left alone so a floated pane can be
 * dragged back onto a column or row.
 */
export function useFloatDrag(paneId: number, rect: FloatRect | null, viewer = false) {
  const rootRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<FloatDrag | null>(null)
  const latestRef = useRef<FloatRect | null>(null)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    if (!dragging) return
    let frame = 0

    const flush = () => {
      frame = 0
      const next = latestRef.current
      if (next) useLayoutStore.getState().applyFloatRect(paneId, next)
    }

    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current
      if (!drag) return
      latestRef.current = draggedRect(
        drag,
        (e.clientX - drag.startX) / drag.width,
        (e.clientY - drag.startY) / drag.height,
      )
      if (!frame) frame = requestAnimationFrame(flush)
    }

    const onUp = () => {
      if (frame) {
        cancelAnimationFrame(frame)
        flush()
      }
      const final = latestRef.current
      dragRef.current = null
      latestRef.current = null
      setDragging(false)
      useLayoutStore.getState().endFloatDrag()
      if (final) {
        useLayoutStore.getState().setPaneState(paneId, {
          rect: { x: final.x, y: final.y, w: final.w, h: final.h },
        })
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      // Unmounted mid-drag (the pane was closed, the tab changed): nothing
      // else will end it, and a stuck drag would keep snapshots off the pane.
      useLayoutStore.getState().endFloatDrag()
    }
  }, [dragging, paneId])

  const onPointerDown = (e: React.PointerEvent) => {
    if (!rect || viewer) return
    const wrapper = rootRef.current
    // The box the rectangle is a fraction of — the tile's own percentages
    // resolve against it, so pixel deltas have to be measured against it too.
    // Floats live in the tab overlay, or on mobile in the tab itself.
    const container = wrapper?.closest<HTMLElement>('[data-tiling-float-layer]')
      ?? wrapper?.closest<HTMLElement>('[data-tiling-scroll-container]')
      ?? (wrapper?.offsetParent as HTMLElement | null)
    if (!wrapper || !container) return
    const width = container.clientWidth
    const height = container.clientHeight
    if (!width || !height) return

    // The edges and corners resize; the title bar moves. Buttons keep their
    // own behaviour. The tiling drag handle docks a floated pane back into
    // the grid, so it must not start a window move.
    const target = e.target as HTMLElement
    const edge = target.closest('[data-float-resize]')?.getAttribute('data-float-resize')
    const mode: DragMode | null = edge
      ? (edge as ResizeEdge)
      : !target.closest('button') &&
          !target.closest('[data-drag-handle]') &&
          e.clientY - wrapper.getBoundingClientRect().top <= TITLE_BAR_HEIGHT
        ? 'move'
        : null
    if (!mode) return

    e.preventDefault()
    e.stopPropagation()
    // The pointer may cross a pane iframe (or leave the window) while moving;
    // capturing it keeps pointermove/pointerup coming to this document.
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch { /* the pointer was already released */ }
    dragRef.current = { mode, startX: e.clientX, startY: e.clientY, start: rect, width, height }
    latestRef.current = rect
    setDragging(true)
    useLayoutStore.getState().beginFloatDrag(paneId)
    useLayoutStore.getState().focusPaneById(paneId)
    useLayoutStore.getState().raisePane(paneId)
  }

  return { rootRef, dragging, onPointerDown }
}
