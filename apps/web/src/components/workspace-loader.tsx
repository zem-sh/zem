import { useEffect, useState } from 'react'
import { useConnectionStore, loadWorkspace, loadWorkspaceIntoStore, setupAutoSave } from '@/store/connection-store'
import { setBaseUrl, getBaseUrl, setCurrentUserUuid } from '@/lib/api-client'
import { useSettingsStore } from '@/store/settings-store'

interface WorkspaceLoaderProps {
  children: React.ReactNode
  /** Run server-dependent bootstrap after the API base URL and user UUID are set. */
  onServerReady?: (server: import('@/store/connection-store').ServerConfig) => Promise<boolean>
}

/**
 * Handles server health checks, workspace loading, and auto-save setup.
 * Renders nothing until the workspace is ready.
 */
export function WorkspaceLoader({ children, onServerReady }: WorkspaceLoaderProps) {
  const [ready, setReady] = useState(false)
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const activeServerId = useConnectionStore(s => s.activeServerId)
  const activeServer = useConnectionStore(s => s.getActiveServer())

  useEffect(() => {
    let cancelled = false
    let cleanup: (() => void) | undefined
    void (async () => {
      const selectedServer = useConnectionStore.getState().getActiveServer()
      const currentWorkspace = useConnectionStore.getState().activeWorkspace
      if (!selectedServer || !currentWorkspace) {
        if (!cancelled) setReady(true)
        return
      }

      // Check server health before loading workspace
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
      setBaseUrl(selectedServer.address)
      setCurrentUserUuid(selectedServer.uuid)

      if (onServerReady) {
        const panesReady = await onServerReady(selectedServer)
        if (cancelled) return
        if (!panesReady) {
          console.warn('[pane] server pane catalog unavailable; continuing with the app shell')
        }
      }

      if (cancelled) return
      try {
        const saved = await loadWorkspace()
        if (!cancelled && saved) {
          await loadWorkspaceIntoStore(saved)
        }
      } catch {
        // Ignore workspace load errors when no server is connected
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
  }, [activeServerId, activeServer?.address, activeServer?.uuid, activeWorkspace?.workspaceId, onServerReady])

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
