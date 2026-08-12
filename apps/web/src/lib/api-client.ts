import { useConnectionStore } from '@/store/connection-store'
import { setPaneUserUuid } from './pane-runtime'

let _baseUrl: string = ''
let _currentUserUuid: string = ''

type BaseUrlCallback = (url: string) => void
const _baseUrlCallbacks: BaseUrlCallback[] = []

export function onBaseUrlChange(cb: BaseUrlCallback): () => void {
  _baseUrlCallbacks.push(cb)
  // Pane packages may register after the active server has already been
  // selected. Replay the current value so late subscribers (notably the
  // terminal PTY transport) cannot keep an empty/stale WebSocket URL.
  if (_baseUrl) cb(_baseUrl)
  return () => {
    const index = _baseUrlCallbacks.indexOf(cb)
    if (index >= 0) _baseUrlCallbacks.splice(index, 1)
  }
}

export function setBaseUrl(url: string) {
  _baseUrl = url
  _baseUrlCallbacks.forEach(cb => cb(url))
}

export function getBaseUrl(): string {
  return _baseUrl
}

export function setCurrentUserUuid(uuid: string) {
  _currentUserUuid = uuid
  // Relay to loaded pane modules (e.g. the explorer pane) and to modules that
  // load later.
  setPaneUserUuid(uuid)
}

export function getCurrentUserUuid(): string {
  return _currentUserUuid
}

/**
 * Execute a read-only query on an addon. Queries are self-explanatory: the
 * `/queries/{query}` endpoint enforces read access, so no manifest lookup is
 * needed to know a query is safe for viewers.
 */
export async function addonQuery<T>(addonId: string, query: string, params: Record<string, unknown>, pane?: string): Promise<T> {
  return addonOperation<T>('queries', addonId, query, params, pane)
}

/**
 * Execute a mutating command on an addon. Mutations change state and are
 * self-explanatory: the `/mutations/{mutation}` endpoint enforces write access,
 * so no manifest lookup is needed to know a mutation requires an editor.
 */
export async function addonMutation<T>(addonId: string, mutation: string, params: Record<string, unknown>, pane?: string): Promise<T> {
  return addonOperation<T>('mutations', addonId, mutation, params, pane)
}

async function addonOperation<T>(
  kind: 'queries' | 'mutations',
  addonId: string,
  name: string,
  params: Record<string, unknown>,
  pane?: string,
): Promise<T> {
  const { activeWorkspace } = useConnectionStore.getState()
  const body: Record<string, unknown> = {
    params: JSON.stringify({ ...params, user_uuid: _currentUserUuid }),
    workspace_id: activeWorkspace?.workspaceId ?? null,
  }
  if (pane) body.pane = pane
  const res = await fetch(`${_baseUrl}/api/addon/${addonId}/${kind}/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-User-UUID': _currentUserUuid,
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

export async function apiFetch<T>(path: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(`${_baseUrl}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      'X-User-UUID': _currentUserUuid,
      ...opts?.headers,
    },
    ...opts,
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`API error ${res.status}: ${text}`)
  }
  const text = await res.text()
  if (!text) return undefined as T
  return JSON.parse(text)
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  return apiFetch<T>(path, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export async function apiPut<T>(path: string, body: unknown): Promise<T> {
  return apiFetch<T>(path, {
    method: 'PUT',
    body: JSON.stringify(body),
  })
}

export async function apiDelete<T = void>(path: string): Promise<T> {
  return apiFetch<T>(path, { method: 'DELETE' })
}

export function decodeJson<T>(data: string): T {
  return JSON.parse(data) as T
}

export function encodeJson(obj: unknown): string {
  return JSON.stringify(obj)
}

export interface WsTokenRequest {
  kind: 'events' | 'pane' | 'task' | 'admin'
  resource_id?: number
  workspace_id?: number
}

export async function requestWsToken(req: WsTokenRequest): Promise<string> {
  const res = await fetch(`${_baseUrl}/api/auth/ws-token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-User-UUID': _currentUserUuid,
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

  constructor(path: string) {
    this.path = path
  }

  private getUrl(): string {
    const base = _baseUrl.replace(/^http/, 'ws')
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
