import { useCallback, useRef, useState } from 'react'

/** Hard upload size limit shared by every pane. */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024

export interface PaneUploadFileError {
  file: File
  message: string
}

export interface PaneUploadTarget {
  /**
   * Stage one file through the pane's addon. Implementations call the addon
   * mutation (e.g. `stage_upload`) with the base64 payload returned by
   * `readFileAsBase64`.
   */
  stage: (file: File, base64: string) => Promise<void>
  /** Called when one file fails validation or upload; other files continue. */
  onFileError?: (error: PaneUploadFileError) => void
}

export interface PaneUploadState {
  /** Files accepted and currently being staged. */
  uploading: string[]
  /** True while at least one file is in flight. */
  busy: boolean
  /** Read a File into the base64 payload the addon mutation expects. */
  readFileAsBase64: (file: File) => Promise<string>
  /** Validate then stage one file. Rejects with a friendly message. */
  uploadFile: (file: File) => Promise<void>
  /** Run uploadFile for every file in a drop/change event. */
  uploadFiles: (files: Iterable<File>) => Promise<void>
}

/**
 * Chunked base64 (avoids `String.fromCharCode(...bytes)` stack overflow on
 * large files) shared by every pane's upload path.
 */
export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const bytes = new Uint8Array(reader.result as ArrayBuffer)
      let binary = ''
      const chunk = 0x8000
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
      }
      resolve(btoa(binary))
    }
    reader.onerror = () => reject(reader.error ?? new Error(`Failed to read ${file.name}`))
    reader.readAsArrayBuffer(file)
  })
}

/**
 * Shared pane upload pipeline: size validation, base64 encoding, per-file
 * error reporting and progress state. Panes supply the addon-specific
 * `stage` callback (usually an addon mutation such as `stage_upload`).
 */
export function usePaneUpload(target: PaneUploadTarget): PaneUploadState {
  const [uploading, setUploading] = useState<string[]>([])
  const targetRef = useRef(target)
  targetRef.current = target

  const uploadFile = useCallback(async (file: File) => {
    if (file.size > MAX_UPLOAD_BYTES) {
      const message = `File "${file.name}" exceeds the ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB upload limit`
      targetRef.current.onFileError?.({ file, message })
      return
    }
    setUploading((names) => [...names, file.name])
    try {
      const base64 = await readFileAsBase64(file)
      await targetRef.current.stage(file, base64)
    } catch (err) {
      targetRef.current.onFileError?.({
        file,
        message: err instanceof Error ? err.message : `Failed to upload ${file.name}`,
      })
    } finally {
      setUploading((names) => names.filter((name) => name !== file.name))
    }
  }, [])

  const uploadFiles = useCallback(
    async (files: Iterable<File>) => {
      await Promise.all(Array.from(files, (file) => uploadFile(file)))
    },
    [uploadFile],
  )

  return {
    uploading,
    busy: uploading.length > 0,
    readFileAsBase64,
    uploadFile,
    uploadFiles,
  }
}

export interface PaneDropHandlers {
  /** Present when `acceptAnyDrag` is set; calls `preventDefault` on dragenter. */
  onDragEnter?: (event: React.DragEvent) => void
  onDragOver: (event: React.DragEvent) => void
  onDragLeave: (event: React.DragEvent) => void
  onDrop: (event: React.DragEvent) => void
  dragging: boolean
}

export interface PaneDropOptions {
  /**
   * Accept drags even when `dataTransfer.types` does not report `Files`
   * (WebKit reports dragged types inconsistently during dragenter/dragover).
   * The drop callback still receives whatever files the drop carries.
   */
  acceptAnyDrag?: boolean
}

/** Normalize dragenter/dragover/dragleave/drop into simple pane handlers. */
export function usePaneDrop(
  onFiles: (files: File[]) => void,
  enabled = true,
  options?: PaneDropOptions,
): PaneDropHandlers {
  const [dragging, setDragging] = useState(false)
  const depth = useRef(0)
  const acceptAnyDrag = options?.acceptAnyDrag ?? false

  const accepts = useCallback(
    (event: React.DragEvent) => acceptAnyDrag || !!event.dataTransfer?.types?.includes('Files'),
    [acceptAnyDrag],
  )

  const onDragEnter = useCallback(
    (event: React.DragEvent) => {
      if (!enabled || !acceptAnyDrag) return
      event.preventDefault()
    },
    [enabled, acceptAnyDrag],
  )

  const onDragOver = useCallback(
    (event: React.DragEvent) => {
      if (!enabled || !accepts(event)) return
      event.preventDefault()
      event.stopPropagation()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
      setDragging(true)
    },
    [enabled, accepts],
  )

  const onDragLeave = useCallback(
    (event: React.DragEvent) => {
      if (!enabled || !accepts(event)) return
      event.stopPropagation()
      depth.current -= 1
      if (depth.current <= 0) {
        depth.current = 0
        setDragging(false)
      }
    },
    [enabled, accepts],
  )

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      if (!enabled || !accepts(event)) return
      event.preventDefault()
      event.stopPropagation()
      depth.current = 0
      setDragging(false)
      onFiles(Array.from(event.dataTransfer?.files ?? []))
    },
    [enabled, accepts, onFiles],
  )

  return {
    onDragEnter: acceptAnyDrag ? onDragEnter : undefined,
    onDragOver,
    onDragLeave,
    onDrop,
    dragging,
  }
}
