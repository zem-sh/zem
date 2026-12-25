/** Scroll the element into view, allowing a newer focus to retarget the scroll. */
export function scrollElementIntoView(el: HTMLElement, animate: boolean) {
  const behavior = animate ? 'smooth' : 'instant'
  // A float is not part of the grid, so focusing one never scrolls it.
  if (el.dataset.floatPaneId) return
  // Tiles are drawn in a layer above the grid's scroller, so the browser cannot
  // scroll them into view by itself: the scroller is a sibling, found through
  // the tab the element belongs to. Anything else keeps the native behaviour.
  const scroller = el.closest<HTMLElement>('[data-tab-id]')
    ?.querySelector<HTMLElement>('[data-tiling-scroll-container]')
  if (!scroller) {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior })
    return
  }
  // The tile's `left` is in the tab's own (un-scrolled) space — the scroll is
  // applied with a transform — so subtract the current scroll to measure what
  // is off screen against the viewport.
  const left = el.offsetLeft - scroller.scrollLeft
  const right = left + el.offsetWidth
  let next = scroller.scrollLeft
  if (left < 0) next += left
  else if (right > scroller.clientWidth) next += right - scroller.clientWidth
  if (next === scroller.scrollLeft) return
  scroller.scrollTo({ left: next, behavior })
}
