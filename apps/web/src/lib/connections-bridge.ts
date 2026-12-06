/**
 * Connections bridge — the host (Tauri or web server) injects connections
 * into `window.__zemConnections` before the React app mounts. This module
 * reads that bridge on app start. Nothing is persisted client-side.
 *
 * The global shape matches ~/.zem/connections.json:
 *   { focused: string | null, servers: Array<{ name, address, token? }> }
 *
 * `user` is still accepted when present so an older file parses, but it is
 * ignored: identity comes from the server, not from a configured value.
 */

import type { ServerConfig } from '@/store/connection-store'
import { isTauri } from './platform'
import { isHostLocal } from './host'

interface HostServerEntry {
  name: string
  address: string
  /** Bearer token for a server reached over the network. */
  token?: string | null
  // Older files also carry a `user` UUID. Nothing reads it — identity comes from
  // the server — and JS ignores unlisted keys, so it needs no declaration here.
}

interface HostConnections {
  focused?: string | null
  servers?: HostServerEntry[]
}

declare global {
  interface Window {
    __zemConnections?: HostConnections
  }
}

function isLocalAddress(addr: string): boolean {
  return addr.includes('127.0.0.1') || addr.includes('localhost')
}

/**
 * connections.json stores addresses as `host:port` (the CLI format — clients
 * prepend `http://` when building request URLs). The browser
 * needs an absolute URL: `fetch("127.0.0.1:50051/api/…")` resolves relative to
 * the page origin and hits the SPA's index.html (200, HTML) instead of the
 * server, so the health check reports the server as unavailable.
 */
function normalizeAddress(addr: string): string {
  return /^https?:\/\//i.test(addr) ? addr : `http://${addr}`
}

/** Read connections injected by the host. Returns null if the host hasn't set the bridge. */
export function getHostConnections(): {
  servers: ServerConfig[]
  focusedId: string | null
} | null {
  const raw = window.__zemConnections
  if (!raw?.servers?.length) return null
  return {
    focusedId: raw.focused ?? raw.servers[0].name,
    servers: raw.servers.map((e) => {
      const address = normalizeAddress(e.address)
      const isLocal = isLocalAddress(address)
      return {
        id: e.name,
        name: e.name,
        address,
        // A local server needs no credential, and a stored token is not even
        // sent to one — the socket is the proof.
        token: isLocal ? undefined : e.token ?? undefined,
        uuid: '',
        isLocal,
        connected: false,
      }
    }),
  }
}

/**
 * Re-read connections.json from the host and update the bridge:
 *  - Tauri: invokes the `read_connections` command (reads ~/.zem/connections.json)
 *  - this machine's host: GETs its connections endpoint
 *  - Fallback: keep the bridge data injected at page load
 */
export async function refreshHostConnections(): Promise<HostConnections | null> {
  let raw: string | null = null

  if (isTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      raw = await invoke<string>('read_connections')
    } catch (e) {
      console.warn('[connections] failed to read from Tauri:', e)
    }
  } else if (isHostLocal()) {
    try {
      const res = await fetch('/host/connections', { cache: 'no-store' })
      // 404 is the normal answer before any server has written the file.
      if (res.ok) raw = await res.text()
      else if (res.status !== 404) console.warn(`[connections] this machine's host answered ${res.status}`)
    } catch (e) {
      console.warn("[connections] failed to read from this machine's host:", e)
    }
  }

  if (raw) {
    try {
      const parsed = JSON.parse(raw) as HostConnections
      window.__zemConnections = parsed
      return parsed
    } catch {
      // Fall through to the existing bridge data.
    }
  }

  return window.__zemConnections ?? null
}

/**
 * Write the client's server list through to the host, so the CLI and the
 * desktop shell read the same address book in ~/.zem/connections.json.
 *
 * Only non-local servers are written — the local entry is the server's own
 * business (it seeds it on first boot) — and tokens are never written:
 * credentials stay client-side (OS keychain on desktop, web storage in a
 * browser), and the CLI pairs for its own. Entries the client doesn't know
 * (added by the CLI meanwhile) are preserved untouched.
 *
 * No-op where there is nothing to write through to: a browser that is not on
 * this machine's host keeps its list in web storage alone.
 */
export async function writeHostConnections(
  servers: ServerConfig[],
  activeServerId: string | null,
): Promise<void> {
  const raw = await refreshHostConnections()
  const base: HostConnections = raw ?? { focused: null, servers: [] }

  const mine = servers
    .filter((s) => !s.isLocal)
    .map((s) => ({ name: s.name, address: cliAddress(s.address) }))
  const untouched = (base.servers ?? []).filter((entry) => !mine.some((m) => m.name === entry.name))
  const active = activeServerId == null ? null : servers.find((s) => s.id === activeServerId) ?? null
  const file = {
    focused: active && !active.isLocal ? active.name : (base.focused ?? null),
    servers: [...untouched, ...mine],
  }

  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('write_connections', { data: JSON.stringify(file) })
    return
  }

  if (!isHostLocal()) return
  const res = await fetch('/host/connections', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(file),
  })
  if (!res.ok) console.warn(`[connections] this machine's host refused the write (${res.status})`)
}

/** connections.json keeps the CLI's host:port form for loopback addresses. */
function cliAddress(address: string): string {
  return address.replace(/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(?=:\d)/i, '')
}
