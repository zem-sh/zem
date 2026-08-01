import { useConnectionStore } from '@/store/connection-store'

let _baseUrl: string = ''
let _currentUserUuid: string = ''

type BaseUrlCallback = (url: string) => void
const _baseUrlCallbacks: BaseUrlCallback[] = []

export function onBaseUrlChange(cb: BaseUrlCallback) {
  _baseUrlCallbacks.push(cb)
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
  import('@zem/explorer-pane').then(m => {
    if ('setUserUuid' in m) (m as any).setUserUuid(uuid)
  }).catch(() => {})
}

export function getCurrentUserUuid(): string {
  return _currentUserUuid
}

const manifestCache = new Map<string, Map<string, boolean>>()

async function commandReadOnlyMap(addonId: string): Promise<Map<string, boolean>> {
  const cached = manifestCache.get(addonId)
  if (cached) return cached
  try {
    const res = await apiFetch<{ data: { commands: Array<{ name: string; read_only?: boolean }> } }>(
      `/api/addon/${addonId}/manifest`,
    )
    const map = new Map<string, boolean>()
    for (const cmd of res.data?.commands ?? []) {
      map.set(cmd.name, Boolean(cmd.read_only))
    }
    manifestCache.set(addonId, map)
    return map
  } catch {
    manifestCache.set(addonId, new Map())
    return new Map()
  }
}

/**
 * Whether an addon command is declared read-only. Unknown commands default to
 * false (mutating) so viewer (read-only) users are conservatively blocked.
 */
export async function isCommandReadOnly(addonId: string, command: string): Promise<boolean> {
  const map = await commandReadOnlyMap(addonId)
  return map.get(command) ?? false
}

export function invalidateCommandCache(addonId?: string): void {
  if (addonId) {
    manifestCache.delete(addonId)
  } else {
    manifestCache.clear()
  }
}

export async function addonCommand<T>(addonId: string, command: string, params: Record<string, unknown>, pane?: string): Promise<T> {
  const { canEdit, activeWorkspace } = useConnectionStore.getState()
  if (!canEdit && !(await isCommandReadOnly(addonId, command))) {
    throw new Error('Viewer users cannot run commands')
  }
  const body: Record<string, unknown> = {
    params: JSON.stringify({ ...params, user_uuid: _currentUserUuid }),
    workspace_id: activeWorkspace?.workspaceId ?? null,
  }
  if (pane) body.pane = pane
  const res = await fetch(`${_baseUrl}/api/addon/${addonId}/commands/${command}`, {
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

export async function apiDelete(path: string): Promise<void> {
  await apiFetch(path, { method: 'DELETE' })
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
