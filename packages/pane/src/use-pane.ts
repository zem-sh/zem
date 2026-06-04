import { useRef, useEffect, useCallback } from 'react'
import { usePaneContext } from './pane-provider'

export function usePane(
  paneUuid: string,
  isFocused: boolean,
  onFocus?: () => void,
  onPaneAction?: (action: string, path?: string) => void,
) {
  const rootRef = useRef<HTMLDivElement>(null)
  const { focusPaneByUuid } = usePaneContext()
  const onFocusRef = useRef(onFocus)
  const onPaneActionRef = useRef(onPaneAction)

  onFocusRef.current = onFocus
  onPaneActionRef.current = onPaneAction

  const handlePointerDown = useCallback(() => {
    focusPaneByUuid(paneUuid)
  }, [paneUuid, focusPaneByUuid])

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const onPointerDown = () => handlePointerDown()
    el.addEventListener('pointerdown', onPointerDown, { capture: true })
    return () => el.removeEventListener('pointerdown', onPointerDown)
  }, [handlePointerDown])

  useEffect(() => {
    if (!isFocused) return
    onFocusRef.current?.()
  }, [isFocused])

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail.paneId !== paneUuid) return
      onPaneActionRef.current?.(detail.action, detail.path)
    }
    window.addEventListener('pane-action', handler)
    return () => window.removeEventListener('pane-action', handler)
  }, [paneUuid])

  return { rootRef }
}
