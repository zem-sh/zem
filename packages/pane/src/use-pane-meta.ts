import { useEffect, useState } from 'react'
import { paneMetaRegistry } from './pane-meta'

/** Live metadata a pane pushed for itself (e.g. its resolved title). Re-renders
 *  the caller whenever the pane's meta changes. */
export function usePaneMeta(paneId: number): Record<string, unknown> | undefined {
  const [meta, setMeta] = useState(() => paneMetaRegistry.get(paneId))

  useEffect(() => {
    const unsubscribe = paneMetaRegistry.subscribe(paneId, () => {
      setMeta(paneMetaRegistry.get(paneId))
    })
    return unsubscribe
  }, [paneId])

  return meta
}
