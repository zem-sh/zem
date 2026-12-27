import { revealFocusedColumn } from './tiling-scroll'

/** Scroll the element into view, allowing a newer focus to retarget the scroll. */
export function scrollElementIntoView(
  el: HTMLElement,
  animate: boolean,
  opts?: { columnCount?: number },
) {
  revealFocusedColumn(el, animate, opts)
}
