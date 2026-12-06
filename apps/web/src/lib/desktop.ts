import { isTauri } from './platform'

export interface DesktopState {
  autostart: boolean
  tray_visible: boolean
  traffic_lights_visible: boolean
}

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri()) {
    throw new Error('Desktop settings are only available in the Zem desktop app.')
  }
  const { invoke: call } = await import('@tauri-apps/api/core')
  return call<T>(command, args)
}

export const getDesktopState = () => invoke<DesktopState>('desktop_settings')

export const setDesktopAutostart = (enabled: boolean) =>
  invoke<DesktopState>('set_autostart', { enabled })

export const setDesktopTrayVisible = (visible: boolean) =>
  invoke<DesktopState>('set_tray_visible', { visible })

export const setDesktopTrafficLightsVisible = (visible: boolean) =>
  invoke<DesktopState>('set_traffic_lights_visible', { visible })

export const openServerLog = () => invoke<void>('open_server_log')

export const openServerDir = () => invoke<void>('open_server_dir')

// ─── The host that served this page ──────────────────────────────────────────
//
// The desktop webview loads `zem-web`'s own origin, so the server controls live
// on the host surface rather than in the shell. Same-origin, loopback-only.

/** JSON shape of `zem_detect::LocalServer`, as the host returns it. */
export interface LocalServerState {
  state: 'running' | 'installed' | 'absent'
  version?: string
  host?: string
  port?: number
  binary_path?: string
}

async function hostRequest(path: string, init?: RequestInit): Promise<LocalServerState> {
  const response = await fetch(path, { cache: 'no-store', ...init })
  if (response.ok) return (await response.json()) as LocalServerState
  // A refusal carries a plain-text reason the UI can state as it is.
  const reason = (await response.text().catch(() => '')).trim()
  throw new Error(reason || `The host answered ${response.status}`)
}

/** What the host sees on this machine. */
export const hostServerStart = () => hostRequest('/host/server/start', { method: 'POST' })

export const hostServerStop = () => hostRequest('/host/server/stop', { method: 'POST' })

export const hostServerRestart = () => hostRequest('/host/server/restart', { method: 'POST' })
