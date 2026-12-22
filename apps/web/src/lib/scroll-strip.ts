/**
 * Scroll `target` into the horizontal viewport of `strip`.
 *
 * Uses rect deltas converted back to the strip's local units because the app
 * is CSS-zoomed on <html> (rects are visual px; scrollLeft is local px). Never
 * scrollIntoView: that would also move the strip's scrollable ancestors.
 */
export function revealInHorizontalStrip(strip: HTMLElement | null, target: HTMLElement | null) {
  if (!strip || !target) return
  const stripRect = strip.getBoundingClientRect()
  const targetRect = target.getBoundingClientRect()
  const scale = strip.offsetWidth > 0 ? stripRect.width / strip.offsetWidth : 1
  if (!scale) return
  const left = (targetRect.left - stripRect.left) / scale
  const right = (targetRect.right - stripRect.left) / scale
  if (left < 0) {
    strip.scrollLeft += left
  } else if (right > strip.clientWidth) {
    strip.scrollLeft += right - strip.clientWidth
  }
}

/**
 * Turn wheel movement over a horizontal strip into sideways scrolling, so a
 * vertical mouse wheel scrolls the strip. Leaves Cmd/Ctrl chords and strips
 * that don't overflow to their native handlers.
 */
export function scrollHorizontalStripOnWheel(strip: HTMLElement, event: WheelEvent) {
  if (event.metaKey || event.ctrlKey) return
  if (strip.scrollWidth <= strip.clientWidth) return
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
  if (!delta) return
  const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? strip.clientWidth : 1
  strip.scrollLeft += delta * scale
  event.preventDefault()
}
