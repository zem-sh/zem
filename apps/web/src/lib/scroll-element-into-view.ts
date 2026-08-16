/**
 * Shared scrolling helpers for the tiling layout.
 *
 * Column widths are not normalized, so columns can overflow the tiling
 * container horizontally (e.g. a column resized to full width while others
 * still exist). The tiling container is `overflow: hidden`, which is still
 * programmatically scrollable — the helpers below find those containers and
 * scroll them, either instantly or with a short animation.
 */

/**
 * Every ancestor that is a scroll container with overflowing content can be
 * scrolled programmatically — including `overflow: hidden`, which native
 * `scrollIntoView` scrolls too. Only `visible`/`clip` are not scrollable.
 */
export function findScrollableAncestors(el: HTMLElement): HTMLElement[] {
  const scrollers: HTMLElement[] = []
  let node: HTMLElement | null = el.parentElement
  while (node) {
    const style = getComputedStyle(node)
    const oy = style.overflowY
    const ox = style.overflowX
    const isScrollContainer =
      (oy !== 'visible' && oy !== 'clip') || (ox !== 'visible' && ox !== 'clip')
    if (
      isScrollContainer &&
      (node.scrollHeight > node.clientHeight || node.scrollWidth > node.clientWidth)
    ) {
      scrollers.push(node)
    }
    node = node.parentElement
  }
  if (scrollers.length === 0) {
    const doc = document.scrollingElement
    if (doc) scrollers.push(doc as HTMLElement)
  }
  return scrollers
}

/** Animate an element's scrollLeft over a short duration (ease-out cubic). */
export function animateScrollLeft(el: HTMLElement, targetLeft: number, durationMs = 180) {
  const start = el.scrollLeft
  const delta = targetLeft - start
  if (Math.abs(delta) < 0.5) {
    el.scrollLeft = targetLeft
    return
  }
  const t0 = performance.now()
  const step = (now: number) => {
    const t = Math.min(1, (now - t0) / durationMs)
    // ease-out cubic: fast start, gentle settle
    el.scrollLeft = start + delta * (1 - Math.pow(1 - t, 3))
    if (t < 1) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

/**
 * Scroll the element into view. Native `behavior: 'smooth'` is browser-paced
 * and feels sluggish, so when animations are enabled we animate the scrollable
 * ancestors ourselves over a short duration; when disabled we jump instantly.
 */
export function scrollElementIntoView(el: HTMLElement, animate: boolean) {
  if (!animate) {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    return
  }

  const scrollers = findScrollableAncestors(el)
  if (scrollers.length === 0) return

  // Compute the target deltas using current geometry (nearest-alignment).
  const starts = scrollers.map(s => ({ top: s.scrollTop, left: s.scrollLeft }))
  const deltas = scrollers.map(s => {
    const e = el.getBoundingClientRect()
    const r = s.getBoundingClientRect()
    let dy = 0
    let dx = 0
    if (e.top < r.top) dy = e.top - r.top
    else if (e.bottom > r.bottom) dy = e.bottom - r.bottom
    if (e.left < r.left) dx = e.left - r.left
    else if (e.right > r.right) dx = e.right - r.right
    return { dx, dy }
  })

  const duration = 180
  const start = performance.now()
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / duration)
    // ease-out cubic: fast start, gentle settle
    const eased = 1 - Math.pow(1 - t, 3)
    for (let i = 0; i < scrollers.length; i++) {
      scrollers[i].scrollTop = starts[i].top + deltas[i].dy * eased
      scrollers[i].scrollLeft = starts[i].left + deltas[i].dx * eased
    }
    if (t < 1) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}
