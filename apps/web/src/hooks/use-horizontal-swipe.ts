import { useRef } from 'react'
import type { PointerEvent as ReactPointerEvent, TouchEvent as ReactTouchEvent } from 'react'

/** Horizontal travel (px) a drag needs before it counts as a swipe. */
const SWIPE_DISTANCE = 40
/** A swipe must be at least this much wider than it is tall. */
const DIRECTION_RATIO = 1.5

/** `1` steps forward (finger moved left), `-1` steps back. */
export type SwipeDirection = -1 | 1

type Gesture = {
  source: 'pointer' | 'touch'
  x: number
  y: number
  /** Horizontal scrollers the gesture started in, with their offset at start. */
  scrolled: { el: Element; left: number }[]
}

/**
 * Horizontal swipe detection for a navigation surface.
 *
 * Taps, vertical drags and short movements are left alone. Touch drags are read
 * from touch events because the browser cancels pointer events the moment it
 * takes a gesture over for scrolling; mouse drags use pointer events. When a
 * horizontally scrollable child pans during the gesture, the pan wins and no
 * swipe is reported, so scrollable rows keep their native behaviour. A
 * recognized swipe also swallows the trailing click, so dragging across a
 * button never activates it.
 */
export function useHorizontalSwipe(onSwipe: (direction: SwipeDirection) => void) {
  const gestureRef = useRef<Gesture | null>(null)

  const start = (source: Gesture['source'], x: number, y: number, target: Element, boundary: Element) => {
    gestureRef.current = { source, x, y, scrolled: horizontalScrollers(target, boundary) }
  }

  const end = (source: Gesture['source'], x: number, y: number) => {
    const gesture = gestureRef.current
    gestureRef.current = null
    if (!gesture || gesture.source !== source) return
    // The surface panned instead of being swiped: leave that to the browser.
    if (gesture.scrolled.some(s => s.el.scrollLeft !== s.left)) return

    const dx = x - gesture.x
    const dy = y - gesture.y
    if (Math.abs(dx) < SWIPE_DISTANCE) return
    if (Math.abs(dx) < Math.abs(dy) * DIRECTION_RATIO) return

    // Swallow the click the browser delivers after the drag, but only once:
    // touch drags often produce none, and a later tap must still work.
    window.addEventListener('click', swallowClick, { capture: true, once: true })
    setTimeout(() => window.removeEventListener('click', swallowClick, { capture: true }), 0)

    onSwipe(dx < 0 ? 1 : -1)
  }

  const cancel = (source: Gesture['source']) => {
    if (gestureRef.current?.source === source) gestureRef.current = null
  }

  return {
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.pointerType === 'touch') return
      start('pointer', e.clientX, e.clientY, e.target as Element, e.currentTarget)
    },
    onPointerUp: (e: ReactPointerEvent) => {
      if (e.pointerType === 'touch') return
      end('pointer', e.clientX, e.clientY)
    },
    // A touch gesture cancels its pointer sequence mid-drag, so pointer
    // cancellation must not discard the touch gesture being tracked.
    onPointerCancel: () => cancel('pointer'),
    onTouchStart: (e: ReactTouchEvent) => {
      if (e.touches.length !== 1) {
        cancel('touch')
        return
      }
      const touch = e.touches[0]!
      start('touch', touch.clientX, touch.clientY, e.target as Element, e.currentTarget)
    },
    onTouchEnd: (e: ReactTouchEvent) => {
      const touch = e.changedTouches[0]
      if (touch) end('touch', touch.clientX, touch.clientY)
    },
    onTouchCancel: () => cancel('touch'),
  }
}

/** Horizontal scrollers between the gesture target and the surface itself. */
function horizontalScrollers(target: Element, boundary: Element) {
  const scrolled: { el: Element; left: number }[] = []
  for (let el: Element | null = target; el; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1) scrolled.push({ el, left: el.scrollLeft })
    if (el === boundary) break
  }
  return scrolled
}

function swallowClick(e: MouseEvent) {
  e.preventDefault()
  e.stopPropagation()
}
