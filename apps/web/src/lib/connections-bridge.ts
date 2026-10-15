/**
 * Connections bridge — the host (Tauri or web server) injects connections
 * into `window.__zemConnections` before the React app mounts. This module
 * reads that bridge on app start. Nothing is persisted client-side.
 *
 * The global shape matches ~/.zem/connections.json:
 *   { focused: string | null, servers: Array<{ name, address, user }> }
 */

import type { ServerConfig } from '@/store/connection-store'
import { isTauri } from './platform'

interface HostServerEntry {
  name: string
  address: string
  user?: string | null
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
 * connections.json stores addresses as `host:port` (the CLI format — the CLI
 * and the tray prepend `http://` when building request URLs). The browser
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
      return {
        id: e.name,
        name: e.name,
        address,
        uuid: e.user ?? '',
        isLocal: isLocalAddress(address),
        connected: false,
      }
    }),
  }
}

/**
 * Re-read connections.json from the host and update the bridge:
 *  - Tauri: invokes the `read_connections` command (reads ~/.zem/connections.json)
 *  - Web (dev): fetches /__zem/connections served by the Vite plugin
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
  } else {
    try {
      const res = await fetch('/__zem/connections', { cache: 'no-store' })
      if (res.ok) raw = await res.text()
    } catch (e) {
      console.warn('[connections] failed to fetch /__zem/connections:', e)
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
