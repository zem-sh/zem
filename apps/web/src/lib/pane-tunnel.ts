/**
 * Browser pane tunnels: the host half of the pane tunnel API.
 *
 * A browser pane renders in an iframe served by a loopback proxy in this
 * machine's host (`zem-web`, see `crates/zem-web/src/browser.rs`), and every
 * request that proxy receives is carried to the server's browser addon over the
 * pane stream. The pane cannot open that tunnel itself — it has no socket — so
 * it asks the host to, by pane id.
 *
 * This is the same origin the app is served from, so it works wherever the app
 * does: the desktop shell loads its webview from this host, and a plain browser
 * loads the app from it too. The host holds the credential and mints the pane's
 * one-time stream token itself, so the pane passes nothing but its id.
 */
import { isTauri } from './platform'

export interface PaneTunnelInfo {
  /** The loopback origin the pane's iframe loads from. */
  baseUrl: string
  port: number
}

/**
 * The app's own text color. The pane's iframe is on the proxy's origin, not
 * the app's, so the pages the host serves itself — its error page — cannot read
 * the app's CSS variables and have to be handed it. Only the text color: those
 * pages paint no background, because the pane's own surface shows through.
 */
export interface PaneTheme {
  foreground: string
}

export interface PaneTunnelApi {
  /** Open the pane's tunnel and start its loopback proxy. */
  open(paneId: number, theme: PaneTheme): Promise<PaneTunnelInfo>
  close(paneId: number): Promise<void>
  /** Hand a URL the pane cannot host to the user's own browser. */
  openExternal(url: string): Promise<void>
}

/** POST a JSON body to a host route, surfacing whatever the host said. */
async function post(path: string, body: unknown): Promise<Response> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    const message = (await response.text().catch(() => '')).trim()
    throw new Error(message || `${path} failed (${response.status})`)
  }
  return response
}

export function createPaneTunnelApi(): PaneTunnelApi {
  return {
    async open(paneId, theme) {
      return (await post('/host/browser/open', { paneId, theme })).json() as Promise<PaneTunnelInfo>
    },
    async close(paneId) {
      await post('/host/browser/close', { paneId })
    },
    async openExternal(url) {
      // The shell can hand the URL to the OS; a browser tab opens it itself.
      if (isTauri()) {
        const { invoke } = await import('@tauri-apps/api/core')
        await invoke('browser_open_external', { url })
        return
      }
      window.open(url, '_blank', 'noopener')
    },
  }
}
