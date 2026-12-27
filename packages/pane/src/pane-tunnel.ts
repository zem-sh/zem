/**
 * Host services for a pane's browser iframe.
 *
 * A pane that renders in an iframe needs a real HTTP origin to load from. The
 * host serves it on loopback (see `apps/web/src/lib/pane-tunnel.ts`) and hands
 * the pane this API through its extension runtime.
 */

export interface PaneTunnelInfo {
  /** The loopback origin the pane's iframe loads from. */
  baseUrl: string
  port: number
}

/**
 * The app's own text color. The pane's iframe is on its own origin, not the
 * app's, so a page the addon renders itself — its error page — cannot read the
 * app's CSS variables and has to be handed it. Only the text color: that page
 * paints no background, because the pane's own surface shows through.
 */
export interface PaneTheme {
  foreground: string
}

/** Where a native webview sits, in the app window's own CSS pixels. */
export interface PaneNativeRect {
  x: number
  y: number
  width: number
  height: number
}

export interface PaneTunnelApi {
  /** Open the pane's tunnel; the host mints the stream token itself. */
  open(paneId: number, theme: PaneTheme): Promise<PaneTunnelInfo>
  close(paneId: number): Promise<void>
  openExternal(url: string): Promise<void>
  /**
   * Show a URL in a real webview laid over the pane's frame — a page the proxy
   * cannot serve, because the site wants a browser it can actually verify.
   * Only a desktop shell can host one, so a host without them simply has none
   * and the pane falls back to opening the page outside.
   */
  openNative?(paneId: number, url: string, rect: PaneNativeRect): Promise<void>
  /** Put the native webview back where the pane's frame now is. */
  moveNative?(paneId: number, rect: PaneNativeRect): Promise<void>
  closeNative?(paneId: number): Promise<void>
}
