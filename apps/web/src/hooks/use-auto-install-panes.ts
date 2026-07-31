import { useEffect } from 'react'
import { usePaneStore } from '@/store/pane-store'
import { installPane, isPaneInstalled } from '@/lib/pane-loader'

/**
 * On mount (when the workspace is ready), load all persisted panes
 * from the store by installing them via the pane-loader.
 */
export function useAutoInstallPanes() {
  const installedPanes = usePaneStore((s) => s.installedPanes)

  useEffect(() => {
    for (const pane of installedPanes) {
      if (!isPaneInstalled(pane.packageName)) {
        installPane(pane.packageName, pane.version).catch((err) =>
          console.warn(
            `[panes] Failed to install "${pane.packageName}":`,
            err,
          ),
        )
      }
    }
  }, [installedPanes])
}
