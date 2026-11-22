import { useEffect, useRef } from 'react'
import { installPane, isPaneInstalled, getPersistedPanes } from '@/lib/pane-loader'

/**
 * On mount (when the server connection is ready), load all persisted panes
 * by installing them via the pane-loader.
 */
export function useAutoInstallPanes() {
  const ranRef = useRef(false)

  useEffect(() => {
    if (ranRef.current) return
    ranRef.current = true

    const persisted = getPersistedPanes()
    for (const pane of persisted) {
      if (!isPaneInstalled(pane.packageName)) {
        installPane(pane.packageName, pane.version).catch((err) =>
          console.warn(
            `[panes] Failed to install "${pane.packageName}":`,
            err,
          ),
        )
      }
    }
  }, [])
}
