/** Scroll the element into view immediately, without leaving a queued animation. */
export function scrollElementIntoView(el: HTMLElement) {
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
}
