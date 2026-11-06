// Passthrough service worker. It caches nothing — the point is only to satisfy
// the browser's installability requirement of a same-origin worker with a fetch
// handler, so the app can be installed from the browser. Every request,
// including the pane bundles, still goes straight to the network.
self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return
  event.respondWith(fetch(event.request))
})
