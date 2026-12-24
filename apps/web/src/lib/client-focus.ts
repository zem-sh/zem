import { useEffect } from 'react'
import { apiFetch, getBaseUrl, onBaseUrlChange } from './api-client'
import { initWindowFocus, windowIsFocused } from './window-focus'

const HEARTBEAT_MS = 10_000

/**
 * Reports whether any client window is visible to the server, so addons can
 * deliver "notify if unfocused" notifications even when the pane is focused
 * but the app is minimized (Tauri) or the browser is on another tab.
 */
export function useClientFocus() {
  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setInterval> | undefined

    const isActive = () => document.visibilityState === 'visible' && windowIsFocused()

    const report = () => {
      if (stopped) return
      // Before the first connection is restored (or after it is gone) there is
      // no server to report to.
      if (!getBaseUrl()) return
      // keepalive lets a heartbeat finish across a reload instead of being
      // cancelled, which Safari reports as an access-control failure.
      void apiFetch('/api/client/focus', {
        method: 'PUT',
        body: JSON.stringify({ active: isActive() }),
        keepalive: true,
      }).catch(() => {})
    }

    const start = () => {
      report()
      if (timer === undefined) {
        timer = setInterval(report, HEARTBEAT_MS)
      }
    }

    const stop = () => {
      if (timer !== undefined) {
        clearInterval(timer)
        timer = undefined
      }
      // No request on teardown: the page is unloading, and the server already
      // treats a client as inactive once heartbeats stop (CLIENT_ACTIVE_WINDOW_MS).
    }

    void initWindowFocus()
    start()
    const unsubBaseUrl = onBaseUrlChange((url) => {
      if (url) report()
    })
    document.addEventListener('visibilitychange', report)
    window.addEventListener('focus', report)
    window.addEventListener('blur', report)
    window.addEventListener('pagehide', stop)

    return () => {
      stopped = true
      unsubBaseUrl()
      document.removeEventListener('visibilitychange', report)
      window.removeEventListener('focus', report)
      window.removeEventListener('blur', report)
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [])
}
