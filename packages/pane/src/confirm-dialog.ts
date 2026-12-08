/**
 * The host's confirm dialog, opened from a pane.
 *
 * A pane bundle has neither the app's dialog store nor its dialog component,
 * and native `window.confirm()` cannot be used inside the desktop webview:
 * WKWebView only shows a JS confirm panel when the app implements the
 * `WKUIDelegate` panel method, which the Tauri shell does not, so `confirm()`
 * returns `false` immediately without showing anything. Panes therefore ask the
 * host through the `__zemConfirmDialog` bridge and fall back to
 * `window.confirm` only when the bridge is absent (a pane running in isolation).
 */

export interface PaneConfirmOptions {
  title?: string
  message: string
  /** Label of the confirm button. Defaults to `Confirm`. */
  confirmLabel?: string
  /** Label of the cancel button. Defaults to `Cancel`. */
  cancelLabel?: string
  /** Style the confirm button as destructive. */
  danger?: boolean
  /**
   * Offer a "don't show this again" checkbox and remember the opt-out under
   * this localStorage key. Once the user has checked it, later calls with the
   * same key resolve `true` without opening the dialog.
   */
  dontShowAgainKey?: string
  /** Label of the opt-out checkbox. Defaults to `Don't show this again`. */
  dontShowAgainLabel?: string
}

type ConfirmBridge = (opts: PaneConfirmOptions) => Promise<boolean>

/** Ask the host to confirm `opts.message`; resolves `false` when cancelled. */
export function confirmDialog(opts: PaneConfirmOptions): Promise<boolean> {
  const bridge = (window as any).__zemConfirmDialog as ConfirmBridge | undefined
  if (bridge) return bridge(opts)
  return Promise.resolve(window.confirm(opts.message))
}
