import { isTauri } from './platform'

let focused = typeof document !== 'undefined' ? document.hasFocus() : true
let inited = false

/**
 * Whether the window currently has the user's attention. In Tauri the webview's
 * own focus state does not track the native window losing key status on macOS,
 * so the desktop shell reports focus through native window events instead.
 */
export function windowIsFocused(): boolean {
  return focused
}

export async function initWindowFocus(): Promise<void> {
  if (inited) return
  inited = true

  window.addEventListener('focus', () => (focused = true))
  window.addEventListener('blur', () => (focused = false))
  if (!isTauri()) return

  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    const win = getCurrentWindow()
    focused = await win.isFocused()
    void win.onFocusChanged(({ payload }) => (focused = payload))
  } catch {
    // Native events unavailable: keep the webview focus events as fallback.
  }
}
