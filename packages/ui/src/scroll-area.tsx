import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
  type UIEvent,
} from 'react'

import { cn } from './cn'

/**
 * Scroll containment for panes: a hidden native scrollbar with a custom
 * thumb, and a wheel capture so scrolling inside a pane never scrolls the
 * workspace behind it. The thumb styling follows the app theme variables.
 */
export function ScrollArea({
  children,
  className,
  viewportClassName,
  onScroll,
  viewportRef: externalViewportRef,
}: {
  children: ReactNode
  className?: string
  viewportClassName?: string
  onScroll?: (event: UIEvent<HTMLDivElement>) => void
  /** Optional handle to the scrolling viewport (scroll position, row lookup). */
  viewportRef?: RefObject<HTMLDivElement | null>
}) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const setViewportRef = useCallback((node: HTMLDivElement | null) => {
    viewportRef.current = node
    if (externalViewportRef) externalViewportRef.current = node
  }, [externalViewportRef])
  const [thumb, setThumb] = useState({ height: 0, top: 0, visible: false })
  const [active, setActive] = useState(false)
  const [dragging, setDragging] = useState(false)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const drag = useRef<{
    startY: number
    startScrollTop: number
    maxTop: number
    maxScroll: number
  } | null>(null)

  const update = useCallback(() => {
    const el = viewportRef.current
    if (!el) return
    const { scrollTop, scrollHeight, clientHeight } = el
    const track = clientHeight - 4
    // Hidden tabs stay mounted with `display: none`, so the viewport measures
    // 0×0 and both ratios are 0/0. Math.max(24, NaN) is NaN, which React then
    // rejects as an invalid `height` style value.
    if (scrollHeight <= 0 || track <= 0) {
      setThumb((prev) =>
        prev.visible || prev.height !== 0 || prev.top !== 0
          ? { height: 0, top: 0, visible: false }
          : prev,
      )
      return
    }
    const height = Math.min(track, Math.max(24, (clientHeight / scrollHeight) * track))
    const maxScroll = scrollHeight - clientHeight
    const top = maxScroll > 0 ? (scrollTop / maxScroll) * (track - height) : 0
    const visible = maxScroll > 0
    setThumb((prev) =>
      prev.height === height && prev.top === top && prev.visible === visible
        ? prev
        : { height, top, visible },
    )
  }, [])

  const showThumb = useCallback(() => {
    setActive(true)
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setActive(false), 900)
  }, [])

  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const observer = new ResizeObserver(update)
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    return () => observer.disconnect()
  }, [update])

  // The first child can be replaced when content changes (loading → loaded),
  // so recompute the thumb whenever the area's children re-render.
  useEffect(() => {
    update()
  }, [children, update])

  const onWheel = (event: React.WheelEvent) => {
    // The pane root may be inside a scrollable workspace; wheel events aimed
    // at the pane must never bubble into it.
    event.stopPropagation()
    showThumb()
  }

  const onThumbPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const el = viewportRef.current
    if (!el || !thumb.visible) return
    const maxScroll = el.scrollHeight - el.clientHeight
    const track = el.clientHeight - 4
    const height = Math.max(24, (el.clientHeight / el.scrollHeight) * track)
    const maxTop = track - height
    if (maxScroll <= 0 || maxTop <= 0) return
    // Capture the pointer so the drag survives the cursor leaving the thumb.
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { startY: event.clientY, startScrollTop: el.scrollTop, maxTop, maxScroll }
    setDragging(true)
  }

  const onThumbPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current
    const el = viewportRef.current
    if (state === null || !el) return
    const offset = ((event.clientY - state.startY) / state.maxTop) * state.maxScroll
    el.scrollTop = Math.min(state.maxScroll, Math.max(0, state.startScrollTop + offset))
  }

  const endDrag = () => {
    if (drag.current === null) return
    drag.current = null
    setDragging(false)
  }

  return (
    <div
      className={cn('relative h-full min-h-0', className)}
      onWheel={onWheel}
      onMouseMove={showThumb}
    >
      <div
        ref={setViewportRef}
        onScroll={(event) => {
          update()
          onScroll?.(event)
        }}
        className={cn('pane-scroll-viewport h-full overflow-y-auto', viewportClassName)}
      >
        {children}
      </div>
      {/* The grab target is wider than the bar it draws, so a 5px thumb stays
          easy to hit; `touch-none` keeps a touch drag from scrolling instead. */}
      <div
        aria-hidden
        onPointerDown={onThumbPointerDown}
        onPointerMove={onThumbPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        className={cn(
          'absolute top-0 right-0 z-20 w-3 touch-none transition-opacity',
          thumb.visible ? 'cursor-grab' : 'pointer-events-none',
          dragging && 'cursor-grabbing',
          active || dragging ? 'opacity-100' : 'opacity-0',
        )}
        style={{
          height: thumb.height,
          transform: `translateY(${thumb.top}px)`,
          visibility: thumb.visible ? 'visible' : 'hidden',
        }}
      >
        <div className="absolute inset-y-0 right-0.5 w-[5px] rounded-[3px] bg-border" />
      </div>
    </div>
  )
}
