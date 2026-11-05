import { getExtensionsInstallUrl } from './extensions-bridge'

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export async function readConfig(): Promise<string | null> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<string>('read_config')
  }
  return localStorage.getItem('zem-config')
}

export async function writeConfig(data: string): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke('write_config', { data })
  }
  localStorage.setItem('zem-config', data)
}

export async function openFileDialog(options?: {
  multiple?: boolean
  filters?: Array<{ name: string; extensions: string[] }>
}): Promise<string | null> {
  if (isTauri()) {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const file = await open({
      multiple: options?.multiple ?? false,
      filters: options?.filters,
    })
    return file as string | null
  }

  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    if (options?.filters) {
      input.accept = options.filters
        .flatMap((f) => f.extensions.map((e) => `.${e}`))
        .join(',')
    }
    input.onchange = () => {
      const file = input.files?.[0]
      if (file) {
        resolve(URL.createObjectURL(file))
      } else {
        resolve(null)
      }
    }
    input.click()
  })
}

export function supportsTrafficLights(): boolean {
  return isTauri()
}

/**
 * Whether this host can install the core extension: the desktop shell installs
 * it over IPC, a web host may advertise an HTTP endpoint (the Vite dev server
 * does). A plain static host can only be pre-provisioned.
 */
export function canInstallCoreExtension(): boolean {
  return isTauri() || getExtensionsInstallUrl() !== null
}

/**
 * Ask the host to (re)install the core pane extension from GitHub into
 * ~/.zem/extensions. The host owns that directory, so the web app never writes
 * it itself.
 */
export async function installCoreExtension(): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('install_core_extension')
    return
  }

  const url = getExtensionsInstallUrl()
  if (!url) {
    throw new Error(
      'This host cannot install extensions. Place the core bundle in ~/.zem/extensions/sh.zem.base.',
    )
  }
  const response = await fetch(url, { method: 'POST' })
  if (!response.ok) {
    const message = (await response.text().catch(() => '')).trim()
    throw new Error(message || `Install failed (${response.status})`)
  }
}

export async function convertFileSrc(path: string): Promise<string> {
  if (isTauri()) {
    const core = await import('@tauri-apps/api/core')
    return core.convertFileSrc(path)
  }
  return path
}
