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

/** One-shot ease-out scroll of the scrollable ancestors, nearest-alignment. */
function scrollNearest(el: HTMLElement, scrollers: HTMLElement[]) {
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

/**
 * Scroll the element into view. Native `behavior: 'smooth'` is browser-paced
 * and feels sluggish, so when animations are enabled we animate the scrollable
 * ancestors ourselves over a short duration; when disabled we jump instantly.
 *
 * When animations are on, the element's rect is checked for a few frames
 * first: after a pane close/split/move the remaining panes slide into place
 * via a CSS transition, so a delta measured mid-transition would scroll to the
 * wrong spot. Once the rect is stable (or after a hard cap) the one-shot
 * scroll runs against the final geometry. A stationary pane settles in a
 * frame or two, so plain focus scrolling is not delayed.
 */
export function scrollElementIntoView(el: HTMLElement, animate: boolean) {
  if (!animate) {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    return
  }

  const scrollers = findScrollableAncestors(el)
  if (scrollers.length === 0) return

  let last = el.getBoundingClientRect()
  let stableFrames = 0
  const t0 = performance.now()
  const check = () => {
    const cur = el.getBoundingClientRect()
    if (Math.abs(cur.left - last.left) < 0.5 && Math.abs(cur.top - last.top) < 0.5) {
      stableFrames += 1
    } else {
      stableFrames = 0
    }
    last = cur
    if (stableFrames >= 2 || performance.now() - t0 > 500) {
      scrollNearest(el, scrollers)
      return
    }
    requestAnimationFrame(check)
  }
  requestAnimationFrame(check)
}
