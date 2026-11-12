/** Scroll the element into view, allowing a newer focus to retarget the scroll. */
export function scrollElementIntoView(el: HTMLElement, animate: boolean) {
  el.scrollIntoView({
    block: 'nearest',
    inline: 'nearest',
    behavior: animate ? 'smooth' : 'instant',
  })
}
