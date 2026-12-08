/**
 * Connections bridge — a page served by `zem-web` holds no server list and no
 * credentials of its own. The host owns both, and exposes them over
 * `/host/connections`. Nothing is persisted client-side.
 *
 * Older connections.json files also carry a `user` UUID. Nothing reads it —
 * identity comes from the server, not from a configured value — so it needs no
 * representation here.
 */

import { isHostLocal, isServedByHost } from './host'

// ─── A page served by zem-web ────────────────────────────────────────────────
//
// The host holds the list and the tokens; this page holds neither. Every call
// is same-origin, and the host answers only for a browser on its own machine.

/** One server as the host reports it. */
export interface HostServer {
  name: string
  address: string
  /** Whether this host can reach it: a local server needs no credential. */
  paired: boolean
  /** Whether this is the server the host forwards `/api` and `/ws` to. */
  active: boolean
}

export interface HostServerList {
  servers: HostServer[]
  /** The address the host forwards to, or null when it is connected to none. */
  active: string | null
}

/**
 * Whether this page's connections and credentials belong to the host that
 * served it, rather than to the browser.
 *
 * A page served by `zem-web` is host-owned whether or not it is in the desktop
 * shell — the desktop webview now loads the host's own origin. False only for
 * a page no `zem-web` served: that keeps its own list and its own tokens.
 */
export function isHostOwned(): boolean {
  return isServedByHost()
}

/** Whether this browser may change the host's list: loopback peers only. */
export function canManageHostServers(): boolean {
  return isHostOwned() && isHostLocal()
}

async function hostRequest(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, {
    cache: 'no-store',
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  })
  if (response.ok) return response
  // The host's messages are specific — a pairing code is needed, that server is
  // unknown — so they are passed through rather than replaced.
  const message = (await response.text().catch(() => '')).trim()
  throw new Error(message || `The host answered ${response.status}`)
}

/** The host's server list, or null when this page is not host-owned. */
export async function hostServerList(): Promise<HostServerList | null> {
  if (!isHostOwned()) return null
  const response = await hostRequest('/host/connections')
  const payload = (await response.json()) as Partial<HostServerList>
  return {
    active: typeof payload.active === 'string' ? payload.active : null,
    servers: (payload.servers ?? []).map((server) => ({
      name: server.name,
      address: server.address,
      paired: server.paired === true,
      active: server.active === true,
    })),
  }
}

/**
 * Add a server to the host's list, pairing with it when a code is given. The
 * host redeems the code and keeps the token; this page never sees one.
 */
export async function hostAddServer(input: {
  name: string
  address: string
  code?: string
  label?: string
}): Promise<void> {
  await hostRequest('/host/connections', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

/** Point the host at a server it already knows. */
export async function hostActivateServer(address: string): Promise<void> {
  await hostRequest('/host/connections/active', {
    method: 'POST',
    body: JSON.stringify({ address }),
  })
}

/** Forget a server, and the credential the host holds for it. */
export async function hostRemoveServer(address: string): Promise<void> {
  await hostRequest('/host/connections/remove', {
    method: 'POST',
    body: JSON.stringify({ address }),
  })
}
