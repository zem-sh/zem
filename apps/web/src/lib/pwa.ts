/**
 * Register the passthrough service worker that makes the app installable when
 * it is served by a browser. The Tauri window loads the same bundle over a
 * custom protocol, which has no service worker support, so registration is
 * limited to http(s) in a secure context.
 *
 * Dev builds must never keep a worker: it intercepts every request to the Vite
 * server, so when that server restarts the page is left waiting on a worker
 * whose upstream is gone (a document request that never finishes, and modules
 * that arrive empty — "SyntaxError: Unexpected EOF"). A worker left over from
 * an earlier session is unregistered instead.
 */

export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return

  const { protocol, hostname } = window.location
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1'
  if (protocol !== 'https:' && !(protocol === 'http:' && isLocal)) return

  if (!import.meta.env.PROD) {
    navigator.serviceWorker.getRegistrations()
      .then((registrations) => {
        for (const registration of registrations) void registration.unregister()
      })
      .catch(() => {
        // Nothing to clean up if the listing fails; dev stays worker-free.
      })
    return
  }

  navigator.serviceWorker.register('/sw.js').catch(() => {
    // Installability is a progressive enhancement; a failure here must not
    // affect the app itself.
  })
}
