/**
 * Inject a pane's bundled CSS once per document.
 *
 * Pane bundles carry their stylesheet as a string (`?inline`), and every pane
 * shares the host page's document, so the first mount injects a `<style>`
 * tagged with `data-pane-css="<id>"` and later mounts reuse it.
 */
export function injectPaneStyles(id: string, css: string): void {
  if (typeof document === 'undefined') return
  if (document.querySelector(`style[data-pane-css="${id}"]`)) return
  const style = document.createElement('style')
  style.textContent = css
  style.setAttribute('data-pane-css', id)
  document.head.appendChild(style)
}
