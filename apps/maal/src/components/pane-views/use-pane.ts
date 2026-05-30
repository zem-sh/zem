import { useRef, useEffect, useCallback } from 'react'
import { useTilingStore } from '@/store/tiling-store'

export function usePane(
  id: number,
  isFocused: boolean,
  onFocus?: () => void,
  onPaneAction?: (action: string) => void,
) {
  const rootRef = useRef<HTMLDivElement>(null)
  const focusPaneById = useTilingStore(s => s.focusPaneById)
  const onFocusRef = useRef(onFocus)
  const onPaneActionRef = useRef(onPaneAction)

  onFocusRef.current = onFocus
  onPaneActionRef.current = onPaneAction

  const handlePointerDown = useCallback(() => {
    focusPaneById(id)
  }, [id, focusPaneById])

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const onPointerDown = () => handlePointerDown()
    el.addEventListener('pointerdown', onPointerDown, { capture: true })
    return () => el.removeEventListener('pointerdown', onPointerDown, { capture: true })
  }, [handlePointerDown])

  useEffect(() => {
    if (!isFocused) return
    onFocusRef.current?.()
  }, [isFocused])

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail.paneId !== id) return
      onPaneActionRef.current?.(detail.action)
    }
    window.addEventListener('pane-action', handler)
    return () => window.removeEventListener('pane-action', handler)
  }, [id])

  return { rootRef }
}
