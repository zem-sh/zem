import { useEffect, useCallback, type RefObject } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { DragDropEvent } from '@tauri-apps/api/webview'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'

interface UseDragDropOptions {
  enabled: boolean
  currentPath: string | null
  rootRef: RefObject<HTMLDivElement | null>
  onDrop?: (paths: string[]) => void
}

export function useDragDrop({ enabled, currentPath, rootRef, onDrop }: UseDragDropOptions) {
  const handleDrop = useCallback(async (event: { payload: DragDropEvent }) => {
    const payload = event.payload
    if (payload.type !== 'drop') return

    const el = rootRef.current
    if (!el) return

    const rect = el.getBoundingClientRect()
    const x = payload.position.x
    const y = payload.position.y
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return

    if (!currentPath) return

    try {
      await invoke('plugin:explorer-pane|copy_files_to_directory', {
        sources: payload.paths,
        destination: currentPath,
      })
    } catch (e) {
      console.error('Failed to copy dropped files:', e)
    }
    onDrop?.(payload.paths)
  }, [currentPath, rootRef, onDrop])

  useEffect(() => {
    if (!enabled || !currentPath) return
    const appWindow = getCurrentWebviewWindow()
    const unlisten = appWindow.onDragDropEvent(handleDrop)
    return () => { unlisten.then(fn => fn()) }
  }, [enabled, currentPath, handleDrop])
}
