/**
 * Pane origins: the host half of the pane origin API.
 *
 * A pane that renders in an iframe needs a real HTTP origin to load from, and
 * the content it shows usually lives on a network this machine cannot reach. So
 * the host serves that origin on loopback (`crates/zem-web/src/origin.rs`) and
 * carries every request it receives to the pane's addon over the pane stream.
 * The pane cannot open that origin itself — it has no socket — so it asks the
 * host to, by pane id.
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
 * The app's own text color. The pane's iframe is on its own origin, not the
 * app's, so a page the pane's addon renders itself — an error page, say —
 * cannot read the app's CSS variables and has to be handed it. Only the text
 * color: such a page paints no background, because the pane's own surface
 * shows through the iframe.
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
  /** Open the pane's origin and start serving it. */
  open(paneId: number, theme: PaneTheme): Promise<PaneTunnelInfo>
  close(paneId: number): Promise<void>
  /** Hand a URL the pane cannot host to the user's own browser. */
  openExternal(url: string): Promise<void>
  /**
   * Show a URL in a real webview laid over the pane's frame — for a page the
   * proxy cannot serve, because the site wants a browser it can verify. Only
   * the desktop shell can host one, so a plain browser simply has none of
   * these and the pane falls back to `openExternal`.
   */
  openNative?(paneId: number, url: string, rect: PaneNativeRect): Promise<void>
  moveNative?(paneId: number, rect: PaneNativeRect): Promise<void>
  closeNative?(paneId: number): Promise<void>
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

/**
 * What has been asked of the host for one pane id.
 *
 * The host answers an open and a close for a pane in whatever order they
 * arrive, and a close retires whatever the pane holds at that moment — an
 * origin that has landed, or an open still in flight, which then cannot land.
 * So a close that was asked for *before* a newer open must not reach the host
 * after it: it would take the newer origin down, and the pane that asked for it
 * is told its origin "was closed while it was opening".
 *
 * A pane that unmounts while its own open is in flight asks for exactly that
 * pair, and the pane that replaces it asks for an open of its own straight
 * after — which is how the two calls came to be reordered.
 */
interface PaneCalls {
  /** The closes asked for so far, chained so they reach the host in order. */
  closes: Promise<unknown>
  /** The opens in flight, so a close asked after one can wait for it. */
  opens: Set<Promise<unknown>>
}

const paneCalls = new Map<number, PaneCalls>()

function callsFor(paneId: number): PaneCalls {
  const existing = paneCalls.get(paneId)
  if (existing) return existing
  const calls: PaneCalls = { closes: Promise.resolve(), opens: new Set() }
  paneCalls.set(paneId, calls)
  return calls
}

/**
 * How long a close waits for the opens it was asked after. An open that never
 * answers must not keep a pane's origin alive for good, so the close goes
 * anyway — which is what it did before anything waited.
 */
const CLOSE_WAIT_MS = 5000

export function createPaneTunnelApi(): PaneTunnelApi {
  const api: PaneTunnelApi = {
    async open(paneId, theme) {
      const calls = callsFor(paneId)
      // Registered before anything is awaited, so a close asked for later in
      // this same tick already sees this open.
      const call = (async () => {
        // A close asked for before this open must not reach the host after it.
        // Opens do not wait for each other: the host lets the newest one win.
        await calls.closes.catch(() => { })
        return (await post('/host/pane/origin/open', { paneId, theme })).json() as Promise<PaneTunnelInfo>
      })()
      const settled = call.then(() => { }, () => { })
      calls.opens.add(settled)
      void settled.then(() => calls.opens.delete(settled))
      return call
    },
    async close(paneId) {
      const calls = callsFor(paneId)
      // Only the opens asked for before this close: a later one waits for this
      // close instead, so it must not hold it up.
      const before = [...calls.opens]
      const asked = calls.closes.then(async () => {
        if (before.length > 0) {
          await Promise.race([
            Promise.allSettled(before),
            new Promise((resolve) => setTimeout(resolve, CLOSE_WAIT_MS)),
          ])
        }
        await post('/host/pane/origin/close', { paneId })
      })
      // The chain must survive a failed close, so the next call still runs.
      calls.closes = asked.then(() => { }, () => { })
      await asked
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

  // A real webview over the pane is the shell's alone: a browser tab has
  // nowhere to put one, so these stay absent and the pane offers the page to
  // the user's own browser instead.
  if (isTauri()) {
    const native = async (command: string, args: Record<string, unknown>) => {
      const { invoke } = await import('@tauri-apps/api/core')
      await invoke(command, args)
    }
    api.openNative = (paneId, url, rect) => native('browser_open_native', { paneId, url, rect })
    api.moveNative = (paneId, rect) => native('browser_move_native', { paneId, rect })
    api.closeNative = (paneId) => native('browser_close_native', { paneId })
  }

  return api
}
