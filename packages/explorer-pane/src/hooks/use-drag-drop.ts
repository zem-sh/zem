import { useEffect, useCallback, useState, type RefObject } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { DragDropEvent } from '@tauri-apps/api/webview'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { getGlobalDragState, subscribeGlobalDragState } from './global-drag-state'

interface UseDragDropOptions {
  enabled: boolean
  currentPath: string | null
  rootRef: RefObject<HTMLDivElement | null>
  dropTargetRef: RefObject<HTMLDivElement | null>
  paneUuid: string
  connectionType: string
  onDrop?: (paths: string[]) => void
}

export function useDragDrop({ enabled, currentPath, rootRef, dropTargetRef, paneUuid, connectionType, onDrop }: UseDragDropOptions) {
  const [dragVersion, setDragVersion] = useState(0)

  useEffect(() => {
    return subscribeGlobalDragState(() => setDragVersion(v => v + 1))
  }, [])

  const handleDrop = useCallback(async (paths: string[]) => {
    if (!currentPath) return
    try {
      await invoke('plugin:explorer-pane|copy_files_to_directory', {
        sources: paths,
        destination: currentPath,
      })
    } catch (e) {
      console.error('Failed to copy dropped files:', e)
    }
    onDrop?.(paths)
  }, [currentPath, onDrop])

  // Internal drop handler
  const handleInternalDrop = useCallback(async (e: DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const state = getGlobalDragState()
    if (!state || state.sourcePaneId === paneUuid) return
    await handleDrop(state.paths)
  }, [paneUuid, handleDrop])

  // Internal dragover handler
  const handleDragOver = useCallback((e: DragEvent) => {
    const state = getGlobalDragState()
    if (!state || state.sourcePaneId === paneUuid) return
    e.preventDefault()
    e.dataTransfer!.dropEffect = 'copy'
  }, [paneUuid])

  // OS file drop handler
  const handleOsDrop = useCallback(async (event: { payload: DragDropEvent }) => {
    const payload = event.payload
    if (payload.type !== 'drop') return

    const el = rootRef.current
    if (!el) return

    const rect = el.getBoundingClientRect()
    const x = payload.position.x
    const y = payload.position.y
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return

    await handleDrop(payload.paths)
  }, [rootRef, handleDrop])

  // Listen for OS file drops
  useEffect(() => {
    if (!enabled || !currentPath) return
    const appWindow = getCurrentWebviewWindow()
    const unlisten = appWindow.onDragDropEvent(handleOsDrop)
    return () => { unlisten.then(fn => fn()) }
  }, [enabled, currentPath, handleOsDrop])

  // Listen for internal drag and drop on the scroll container
  useEffect(() => {
    if (!enabled || !currentPath) return
    const el = dropTargetRef.current
    if (!el) return

    el.addEventListener('dragover', handleDragOver)
    el.addEventListener('drop', handleInternalDrop)
    return () => {
      el.removeEventListener('dragover', handleDragOver)
      el.removeEventListener('drop', handleInternalDrop)
    }
  }, [enabled, currentPath, dropTargetRef, handleDragOver, handleInternalDrop])
}
