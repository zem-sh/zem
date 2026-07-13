let _baseUrl: string = ''

export function setBaseUrl(url: string) {
  _baseUrl = url
  // Also set the server URL for packages that can't import directly
  import('@zem/terminal-pane').then(m => {
    if ('setServerUrl' in m) (m as any).setServerUrl(url)
  }).catch(() => {})
}

export function getBaseUrl(): string {
  return _baseUrl
}

export async function apiFetch<T>(path: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(`${_baseUrl}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...opts?.headers,
    },
    ...opts,
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`API error ${res.status}: ${text}`)
  }
  return res.json()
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

export class WsConnection {
  private ws: WebSocket | null = null
  private path: string

  constructor(path: string) {
    this.path = path
  }

  private getUrl(): string {
    const base = _baseUrl.replace(/^http/, 'ws')
    return `${base}${this.path}`
  }

  connect(
    onMessage: (data: ArrayBuffer) => void,
    onOpen?: () => void,
    onClose?: () => void,
    onError?: (e: Event) => void,
  ) {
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
