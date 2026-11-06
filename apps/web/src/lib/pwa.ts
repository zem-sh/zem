/**
 * Register the passthrough service worker that makes the app installable when
 * it is served by a browser. The Tauri window loads the same bundle over a
 * custom protocol, which has no service worker support, so registration is
 * limited to http(s) in a secure context.
 */
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return

  const { protocol, hostname } = window.location
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1'
  if (protocol !== 'https:' && !(protocol === 'http:' && isLocal)) return

  navigator.serviceWorker.register('/sw.js').catch(() => {
    // Installability is a progressive enhancement; a failure here must not
    // affect the app itself.
  })
}
