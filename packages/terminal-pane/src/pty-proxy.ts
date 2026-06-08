import { invoke } from '@tauri-apps/api/core'

let _port: number | null = null
let _starting = false
const _listeners: Array<(port: number) => void> = []

export function getPtyPort(): number | null {
  return _port
}

export function onPtyPort(cb: (port: number) => void): () => void {
  if (_port !== null) {
    cb(_port)
  }
  _listeners.push(cb)
  return () => {
    const i = _listeners.indexOf(cb)
    if (i >= 0) _listeners.splice(i, 1)
  }
}

export async function ensurePtyProxy(): Promise<number> {
  if (_port !== null) return _port
  if (_starting) {
    return new Promise((resolve) => {
      const unsub = onPtyPort((port) => {
        unsub()
        resolve(port)
      })
    })
  }
  _starting = true
  try {
    const port: number = await invoke('start_pty_proxy')
    _port = port
    for (const cb of _listeners) cb(port)
    return port
  } finally {
    _starting = false
  }
}
