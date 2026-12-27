/**
 * Clipboard and file-save helpers for panes.
 *
 * The desktop shell (Tauri/WKWebView) rejects programmatic
 * `navigator.clipboard` writes and silently drops `<a download>` clicks, so the
 * host exposes `window.__zemCopyText` / `window.__zemSaveFile` bridges (see
 * zem's main.tsx). Outside the desktop shell these fall back to the regular
 * browser APIs.
 */

interface HostClipboardBridges {
  __zemCopyText?: (text: string) => Promise<void>
  __zemSaveFile?: (
    data: string,
    defaultName?: string,
    opts?: { base64?: boolean },
  ) => Promise<string | null>
}

function hostBridges(): HostClipboardBridges | undefined {
  return typeof window === 'undefined'
    ? undefined
    : (window as unknown as HostClipboardBridges)
}

/** Copy text to the clipboard (through the host bridge in the desktop shell). */
export function copyText(text: string): Promise<void> {
  const bridge = hostBridges()?.__zemCopyText
  if (bridge) return bridge(text)
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    return Promise.reject(new Error('Clipboard is unavailable'))
  }
  return navigator.clipboard.writeText(text)
}

/** Read text from the clipboard. */
export function readClipboardText(): Promise<string> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
    return Promise.reject(new Error('Clipboard is unavailable'))
  }
  return navigator.clipboard.readText()
}

export interface PaneSaveFileOptions {
  /** `data` is base64-encoded (e.g. an image) rather than UTF-8 text. */
  base64?: boolean
  mimeType?: string
}

/** Save `data` to a user-chosen file (host bridge, or a browser download). */
export async function saveFile(
  data: string,
  filename: string,
  opts?: PaneSaveFileOptions,
): Promise<void> {
  const bridge = hostBridges()?.__zemSaveFile
  if (bridge) {
    await bridge(data, filename, { base64: opts?.base64 })
    return
  }
  const href = opts?.base64
    ? `data:${opts?.mimeType ?? 'application/octet-stream'};base64,${data}`
    : `data:${opts?.mimeType ?? 'text/plain'};charset=utf-8,${encodeURIComponent(data)}`
  downloadHref(href, filename)
}

/** Web-only fallback for content that only exists as a URL (e.g. an inline
 *  asset URL). No-op path resolution happens in the browser's downloader. */
export function downloadHref(href: string, filename: string): void {
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.download = filename
  anchor.click()
}
