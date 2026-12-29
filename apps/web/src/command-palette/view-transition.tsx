import { useEffect, useRef, type ReactNode } from 'react'

const HEIGHT_TRANSITION_MS = 240
const HEIGHT_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'

/**
 * Height-animating shell for the palette's swappable views (list <-> add-on
 * operation). The wrapper is sized by its content; whenever the content height
 * changes — a view swap or a form/result phase change — the previous height is
 * pinned and transitioned to the new one inside the ResizeObserver callback,
 * which runs after layout and before paint, so the height never flashes.
 */
export function PaletteViewTransition({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let settled = el.offsetHeight
    let animating = false
    let timer: number | null = null

    const finish = () => {
      if (timer !== null) {
        window.clearTimeout(timer)
        timer = null
      }
      animating = false
      el.style.transition = ''
      el.style.height = ''
      settled = el.offsetHeight
    }

    const observer = new ResizeObserver(() => {
      if (animating) return
      const next = el.offsetHeight
      if (Math.abs(next - settled) < 0.5) return
      if (reduceMotion.matches) {
        settled = next
        return
      }
      const previous = settled
      animating = true
      el.style.transition = 'none'
      el.style.height = `${previous}px`
      void el.offsetHeight
      el.style.transition = `height ${HEIGHT_TRANSITION_MS}ms ${HEIGHT_EASING}`
      el.style.height = `${next}px`
      timer = window.setTimeout(finish, HEIGHT_TRANSITION_MS + 80)
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [])

  return (
    <div ref={ref} className="relative min-h-0 overflow-hidden">
      {children}
    </div>
  )
}
