import { useEffect } from 'react'
import { apiPut } from './api-client'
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
      void apiPut('/api/client/focus', { active: isActive() }).catch(() => {})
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
      void apiPut('/api/client/focus', { active: false }).catch(() => {})
    }

    void initWindowFocus()
    start()
    document.addEventListener('visibilitychange', report)
    window.addEventListener('focus', report)
    window.addEventListener('blur', report)
    window.addEventListener('pagehide', stop)

    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', report)
      window.removeEventListener('focus', report)
      window.removeEventListener('blur', report)
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [])
}
