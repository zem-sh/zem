import { useEffect, useState } from 'react'
import { useConnectionStore, loadWorkspace, loadWorkspaceIntoStore, setupAutoSave } from '@/store/connection-store'
import { setBaseUrl, getBaseUrl, setCurrentUserUuid } from '@/lib/api-client'
import { useLoaderStore } from '@/store/loader-store'

interface WorkspaceLoaderProps {
  children: React.ReactNode
}

/**
 * Handles server health checks, workspace loading, and auto-save setup.
 * Renders nothing until the workspace is ready.
 */
export function WorkspaceLoader({ children }: WorkspaceLoaderProps) {
  const [ready, setReady] = useState(false)
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)

  useEffect(() => {
    let cancelled = false
    let cleanup: (() => void) | undefined
    void (async () => {
      const activeServer = useConnectionStore.getState().getActiveServer()
      const currentWorkspace = useConnectionStore.getState().activeWorkspace
      if (!activeServer || !currentWorkspace) {
        if (!cancelled) setReady(true)
        return
      }

      // Check server health before loading workspace
      try {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), 3000)
        const res = await fetch(`${activeServer.address}/api/user/info`, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            'X-User-UUID': activeServer.uuid,
          },
          signal: controller.signal,
        })
        clearTimeout(timeout)
        if (!res.ok) throw new Error('not ok')
      } catch {
        if (!cancelled) setReady(true)
        return
      }

      if (!getBaseUrl()) {
        setBaseUrl(activeServer.address)
        setCurrentUserUuid(activeServer.uuid)
      }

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
        setTimeout(() => useLoaderStore.getState().hide(), 500)
      }
    })()
    return () => {
      cancelled = true
      cleanup?.()
    }
  }, [activeWorkspace?.workspaceId])

  useEffect(() => {
    if (!ready) return
    const startTime = performance.now()
    const minDisplay = 500
    requestAnimationFrame(() => {
      const remaining = Math.max(0, minDisplay - (performance.now() - startTime))
      setTimeout(() => useLoaderStore.getState().hide(), remaining)
    })
  }, [ready])

  if (!ready) return null

  return <>{children}</>
}
