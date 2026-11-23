import { useEffect, useState } from 'react'
import { useConnectionStore, loadFocus, loadFocusIntoStore, setupAutoSave } from '@/store/connection-store'
import { registerServerCredentials, unregisterServerCredentials, setBaseUrl, setCurrentUserUuid, setDefaultServerId, getDefaultServerId } from '@/lib/api-client'
import { useSettingsStore } from '@/store/settings-store'

interface ServerLoaderProps {
  children: React.ReactNode
  /** Run server-dependent bootstrap after the API base URL and user UUID are set. */
  onServerReady?: (server: import('@/store/connection-store').ServerConfig) => Promise<boolean>
}

/**
 * Handles server health checks, focus restoration, and auto-save setup.
 * Renders nothing until the focused server connection is ready.
 */
export function ServerLoader({ children, onServerReady }: ServerLoaderProps) {
  const [ready, setReady] = useState(false)
  const activeServerId = useConnectionStore(s => s.activeServerId)
  const activeServer = useConnectionStore(s => s.getActiveServer())

  useEffect(() => {
    let cancelled = false
    let cleanup: (() => void) | undefined
    void (async () => {
      const selectedServer = useConnectionStore.getState().getActiveServer()
      if (!selectedServer) {
        if (!cancelled) setReady(true)
        return
      }

      // Check server health before loading anything else
      try {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), 3000)
        const res = await fetch(`${selectedServer.address}/api/user/info`, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            'X-User-UUID': selectedServer.uuid,
          },
          signal: controller.signal,
        })
        clearTimeout(timeout)
        if (!res.ok) throw new Error('not ok')
      } catch {
        if (!cancelled) setReady(true)
        return
      }

      // Establish the API client credentials before any server-dependent
      // bootstrap runs. Calling /api/addon before this point sends the request
      // to the current origin with an empty UUID.
      if (cancelled) return
      const currentServer = useConnectionStore.getState().getActiveServer()
      if (!currentServer || currentServer.id !== selectedServer.id || currentServer.address !== selectedServer.address || currentServer.uuid !== selectedServer.uuid) return
      registerServerCredentials(selectedServer.id, selectedServer.address, selectedServer.uuid)
      setDefaultServerId(selectedServer.id)
      setBaseUrl(selectedServer.address)
      setCurrentUserUuid(selectedServer.uuid)
      useConnectionStore.getState().setConnected(selectedServer.id, true)

      if (onServerReady) {
        const panesReady = await onServerReady(selectedServer)
        if (cancelled) return
        if (!panesReady) {
          console.warn('[pane] server pane catalog unavailable; continuing with the app shell')
        }
      }

      if (cancelled) return
      try {
        const saved = await loadFocus()
        if (!cancelled && saved) {
          await loadFocusIntoStore(saved)
        }
      } catch {
        // Ignore focus load errors when no server is connected
      }

      if (!cancelled) {
        cleanup = setupAutoSave()
        setReady(true)
        setTimeout(() => useSettingsStore.getState().hideLoader(), 500)
      }
    })()
    return () => {
      cancelled = true
      cleanup?.()
    }
  }, [activeServerId, activeServer?.address, activeServer?.uuid, onServerReady])

  // Clean up credentials when the focused server is removed or replaced.
  useEffect(() => {
    if (activeServerId == null) {
      setDefaultServerId(null)
      return
    }
    return () => {
      const previous = getDefaultServerId()
      if (previous != null && previous !== activeServerId) {
        unregisterServerCredentials(previous)
      }
    }
  }, [activeServerId])

  useEffect(() => {
    if (!ready) return
    const startTime = performance.now()
    const minDisplay = 500
    requestAnimationFrame(() => {
      const remaining = Math.max(0, minDisplay - (performance.now() - startTime))
      setTimeout(() => useSettingsStore.getState().hideLoader(), remaining)
    })
  }, [ready])

  if (!ready) return null

  return <>{children}</>
}
