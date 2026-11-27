import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type UIEvent,
} from 'react'

import { cn } from './cn'

/**
 * Scroll containment for panes: a hidden native scrollbar with a custom
 * thumb, and a wheel capture so scrolling inside a pane never scrolls the
 * workspace behind it. The thumb styling follows the app theme variables.
 */
export function PaneScrollArea({
  children,
  className,
  viewportClassName,
  onScroll,
}: {
  children: ReactNode
  className?: string
  viewportClassName?: string
  onScroll?: (event: UIEvent<HTMLDivElement>) => void
}) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const [thumb, setThumb] = useState({ height: 0, top: 0, visible: false })
  const [active, setActive] = useState(false)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const update = useCallback(() => {
    const el = viewportRef.current
    if (!el) return
    const { scrollTop, scrollHeight, clientHeight } = el
    const track = clientHeight - 4
    const height = Math.max(24, (clientHeight / scrollHeight) * track)
    const top = (scrollTop / (scrollHeight - clientHeight)) * (track - height)
    setThumb({ height, top, visible: scrollHeight > clientHeight })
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
    observer.observe(el.firstElementChild as Element)
    return () => observer.disconnect()
  }, [update])

  const onWheel = (event: React.WheelEvent) => {
    // The pane root may be inside a scrollable workspace; wheel events aimed
    // at the pane must never bubble into it.
    event.stopPropagation()
    showThumb()
  }

  return (
    <div
      className={cn('relative h-full min-h-0', className)}
      onWheel={onWheel}
      onMouseMove={showThumb}
    >
      <div
        ref={viewportRef}
        onScroll={(event) => {
          update()
          onScroll?.(event)
        }}
        className={cn('pane-scroll-viewport h-full overflow-y-auto', viewportClassName)}
      >
        {children}
      </div>
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute top-0 right-0.5 z-20 w-[5px] rounded-[3px] bg-border transition-opacity',
          active ? 'opacity-100' : 'opacity-0',
        )}
        style={{
          height: thumb.height,
          transform: `translateY(${thumb.top}px)`,
          visibility: thumb.visible ? 'visible' : 'hidden',
        }}
      />
    </div>
  )
}
