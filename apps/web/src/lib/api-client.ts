import { setPaneUserUuid } from './pane-runtime'
import { isHostOwned } from './connections-bridge'
import type { AddonOperationTarget } from './api/types'

// ─── Per-server credentials ──────────────────────────────────────────────────
//
// Every request the web client makes is scoped to one server. Credentials are
// registered per server id (connection-store ids) as servers connect, and a
// "default" server id points at the focused server. API helpers without an
// explicit server id act on the focused server.
//
// A server connection carries at most one thing: a bearer `token`, and only when
// the server is not on this machine. There is no configured user id. `uuid` is
// what the server *answered* with when the client asked who it is, kept purely
// so per-user UI (notification read state, addon params) has something to key on.

interface ServerCredentials {
  baseUrl: string
  token?: string
  uuid: string
}

const _credentials = new Map<string, ServerCredentials>()
let _defaultServerId: string | null = null

/**
 * Where a server's API is reached from this page.
 *
 * A page served by `zem-web` talks to its own origin: the host forwards `/api`
 * and `/ws` to the server it is connected to and adds the credential it was
 * paired with, so the page names no server and sends no token. That includes
 * the desktop webview, which loads the host's own origin. Everywhere else — a
 * page no host served — the address is the server's own.
 */
export function apiBaseUrl(address: string): string {
  return isHostOwned() ? window.location.origin : address
}

export function registerServerCredentials(
  serverId: string,
  baseUrl: string,
  opts?: { token?: string; uuid?: string },
) {
  _credentials.set(serverId, { baseUrl, token: opts?.token, uuid: opts?.uuid ?? '' })
}

export function unregisterServerCredentials(serverId: string) {
  if (_defaultServerId === serverId) _defaultServerId = null
  _credentials.delete(serverId)
}

export function setDefaultServerId(serverId: string | null) {
  _defaultServerId = serverId
}

export function getDefaultServerId(): string | null {
  return _defaultServerId
}

function resolveCredentials(serverId?: string | null): ServerCredentials | null {
  const id = serverId ?? _defaultServerId
  return (id != null && _credentials.get(id)) || null
}

// ─── Focused-server URL / uuid (pane runtime + "is connected" gates) ─────────

type BaseUrlCallback = (url: string) => void
const _baseUrlCallbacks: BaseUrlCallback[] = []

export function onBaseUrlChange(cb: BaseUrlCallback): () => void {
  _baseUrlCallbacks.push(cb)
  // Pane packages may register after the focused server has already been
  // selected. Replay the current value so late subscribers (notably the
  // terminal PTY transport) cannot keep an empty/stale WebSocket URL.
  const current = resolveCredentials()?.baseUrl ?? ''
  if (current) cb(current)
  return () => {
    const index = _baseUrlCallbacks.indexOf(cb)
    if (index >= 0) _baseUrlCallbacks.splice(index, 1)
  }
}

/** Set the focused server's credentials (its URL is relayed to pane modules). */
export function setBaseUrl(url: string) {
  if (_defaultServerId != null) {
    const creds = _credentials.get(_defaultServerId)
    if (creds) creds.baseUrl = url
  }
  _baseUrlCallbacks.forEach(cb => cb(url))
}

export function getBaseUrl(): string {
  return resolveCredentials()?.baseUrl ?? ''
}

export function getCurrentToken(serverId?: string | null): string | undefined {
  return resolveCredentials(serverId)?.token
}

/**
 * Record the identity the server assigned to us, from `GET /api/auth/whoami`.
 * This replaces the old configured UUID: nothing asks the user for it, and a
 * stale value cannot survive a server restart because it is re-read on connect.
 */
export function setCurrentUserUuid(uuid: string) {
  if (_defaultServerId != null) {
    const creds = _credentials.get(_defaultServerId)
    if (creds) creds.uuid = uuid
  }
  // Relay to loaded pane modules (e.g. the explorer pane) and to modules that
  // load later.
  setPaneUserUuid(uuid)
}

export function getCurrentUserUuid(): string {
  return resolveCredentials()?.uuid ?? ''
}

/**
 * Auth headers for a server. Empty for a local server, which the host
 * recognises by the socket it came from.
 */
export function authHeaders(serverId?: string | null): Record<string, string> {
  const creds = resolveCredentials(serverId)
  const token = creds?.token
  return token ? { Authorization: `Bearer ${token}` } : {}
}

// ─── Addon operations ────────────────────────────────────────────────────────

/**
 * Execute a read-only query on an addon. Queries are self-explanatory: the
 * `/queries/{query}` endpoint enforces read access, so no manifest lookup is
 * needed to know a query is safe for viewers.
 */
export async function addonQuery<T>(addonId: string, query: string, params: Record<string, unknown>, target: AddonOperationTarget, serverId?: string): Promise<T> {
  return addonOperation<T>('queries', addonId, query, params, target, serverId)
}

/**
 * Execute a mutating command on an addon. Mutations change state and are
 * self-explanatory: the `/mutations/{mutation}` endpoint enforces write access,
 * so no manifest lookup is needed to know a mutation requires an editor.
 */
export async function addonMutation<T>(addonId: string, mutation: string, params: Record<string, unknown>, target: AddonOperationTarget, serverId?: string): Promise<T> {
  return addonOperation<T>('mutations', addonId, mutation, params, target, serverId)
}

async function addonOperation<T>(
  kind: 'queries' | 'mutations',
  addonId: string,
  name: string,
  params: Record<string, unknown>,
  target: AddonOperationTarget,
  serverId?: string,
): Promise<T> {
  const creds = resolveCredentials(serverId)
  if (!creds) throw new Error('no server connected')
  const body: Record<string, unknown> = {
    params: JSON.stringify(params),
    target,
  }
  const res = await fetch(`${creds.baseUrl}/api/addon/${addonId}/${kind}/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(serverId),
    },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`addon error ${res.status}: ${text}`)
  }
  const body_parsed = await res.json()
  const data = body_parsed.data || body_parsed
  if (data.error) {
    throw new Error(data.error)
  }
  try {
    return JSON.parse(data.result || '{}') as T
  } catch {
    throw new Error(`failed to parse addon response: raw="${data.result}" body=${JSON.stringify(body_parsed)}`)
  }
}

// ─── REST helpers ────────────────────────────────────────────────────────────

export async function apiFetch<T>(path: string, opts?: RequestInit, serverId?: string): Promise<T> {
  const creds = resolveCredentials(serverId)
  if (!creds) throw new Error('no server connected')
  const res = await fetch(`${creds.baseUrl}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(serverId),
      ...opts?.headers,
    },
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`API error ${res.status}: ${text}`)
  }
  const text = await res.text()
  if (!text) return undefined as T
  return JSON.parse(text)
}

export async function apiPost<T>(path: string, body: unknown, serverId?: string): Promise<T> {
  return apiFetch<T>(path, {
    method: 'POST',
    body: JSON.stringify(body),
  }, serverId)
}

export async function apiPut<T>(path: string, body: unknown, serverId?: string): Promise<T> {
  return apiFetch<T>(path, {
    method: 'PUT',
    body: JSON.stringify(body),
  }, serverId)
}

export async function apiDelete<T = void>(path: string, serverId?: string): Promise<T> {
  return apiFetch<T>(path, { method: 'DELETE' }, serverId)
}

export function decodeJson<T>(data: string): T {
  return JSON.parse(data) as T
}

export function encodeJson(obj: unknown): string {
  return JSON.stringify(obj)
}

// ─── WebSockets ──────────────────────────────────────────────────────────────

export interface WsTokenRequest {
  kind: 'events' | 'pane' | 'task' | 'admin'
  resource_id?: number
}

export async function requestWsToken(req: WsTokenRequest, serverId?: string): Promise<string> {
  const creds = resolveCredentials(serverId)
  if (!creds) throw new Error('no server connected')
  const res = await fetch(`${creds.baseUrl}/api/auth/ws-token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(serverId),
    },
    body: JSON.stringify(req),
  })
  if (!res.ok) {
    throw new Error(`Failed to get WebSocket token: ${res.status}`)
  }
  const data = await res.json()
  return data.token
}

export class WsConnection {
  private ws: WebSocket | null = null
  private path: string
  private token?: string
  private serverId?: string

  constructor(path: string, serverId?: string) {
    this.path = path
    this.serverId = serverId
  }

  private getUrl(): string {
    const creds = resolveCredentials(this.serverId)
    const base = (creds?.baseUrl ?? getBaseUrl()).replace(/^http/, 'ws')
    const url = new URL(`${base}${this.path}`)
    if (this.token) {
      url.searchParams.set('token', this.token)
    }
    return url.toString()
  }

  connect(
    token: string,
    onMessage: (data: ArrayBuffer) => void,
    onOpen?: () => void,
    onClose?: () => void,
    onError?: (e: Event) => void,
  ) {
    this.token = token
    const url = this.getUrl()
    this.ws = new WebSocket(url)
    this.ws.binaryType = 'arraybuffer'
    this.ws.onmessage = (e) => onMessage(e.data as ArrayBuffer)
    this.ws.onopen = () => onOpen?.()
    this.ws.onclose = () => onClose?.()
    this.ws.onerror = (e) => onError?.(e)
  }

  send(data: ArrayBuffer | Uint8Array) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(data)
    }
  }

  close() {
    this.ws?.close()
    this.ws = null
  }

  get connected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN
  }
}
