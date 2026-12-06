/**
 * Secrets the client holds: per-server bearer tokens.
 *
 * The desktop shell keeps them in the OS keychain (`zem` service, key
 * `server-token:<id>`). A browser has no keychain to offer, so they stay in
 * web storage there — same keys as before, no migration, and the browser keeps
 * them inside its own sandbox.
 */

import { isTauri } from './platform'

const SECRET_PREFIX = 'zem-secret:'

export function serverTokenKey(serverId: string): string {
  return `server-token:${serverId}`
}

export async function secureStore(key: string, value: string): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('secure_put', { key, value })
    return
  }
  localStorage.setItem(SECRET_PREFIX + key, value)
}

export async function secureLoad(key: string): Promise<string | null> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    return (await invoke<string | null>('secure_get', { key })) ?? null
  }
  return localStorage.getItem(SECRET_PREFIX + key)
}

export async function secureDelete(key: string): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('secure_delete', { key })
    return
  }
  localStorage.removeItem(SECRET_PREFIX + key)
}
