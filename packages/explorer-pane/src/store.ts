const selectedPathStore = new Map<string, string | null>()
const selectedPathListeners = new Map<string, () => void>()

export function getSelectedPath(paneUuid: string): string | null {
  return selectedPathStore.get(paneUuid) ?? null
}

export function setSelectedPath(paneUuid: string, path: string | null) {
  selectedPathStore.set(paneUuid, path)
  selectedPathListeners.get(paneUuid)?.()
}

export function onSelectedPathChange(paneUuid: string, callback: () => void): () => void {
  selectedPathListeners.set(paneUuid, callback)
  return () => selectedPathListeners.delete(paneUuid)
}
