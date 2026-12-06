import { isTauri } from './platform'

export interface DesktopServerState {
  running: boolean
  pid: number | null
  host: string
  port: number
}

export interface DesktopState {
  autostart: boolean
  tray_visible: boolean
  traffic_lights_visible: boolean
  server: DesktopServerState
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

export const serverStart = () => invoke<DesktopServerState>('server_start')

export const serverStop = () => invoke<DesktopServerState>('server_stop')

export const serverRestart = () => invoke<DesktopServerState>('server_restart')

export const openServerLog = () => invoke<void>('open_server_log')

export const openServerDir = () => invoke<void>('open_server_dir')

/** JSON shape of `zem_detect::LocalServer`, as the shell returns it. */
export interface LocalServerState {
  state: 'running' | 'installed' | 'absent'
  version?: string
  host?: string
  port?: number
  binary_path?: string
}

export const detectLocalServer = () => invoke<LocalServerState>('detect_local_server')
