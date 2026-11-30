import { getExtensionsInstallUrl, getExtensionsUninstallUrl } from './extensions-bridge'
import { CORE_REPOSITORY } from './core-extension'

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
 * Whether this host can install and uninstall extension bundles: the desktop
 * shell does it over IPC, a web host may advertise HTTP endpoints (the Vite
 * dev server does). A plain static host can only be pre-provisioned.
 */
export function canManageExtensions(): boolean {
  return isTauri() || getExtensionsInstallUrl() !== null
}

/**
 * Ask the host to install (or update) an extension from a GitHub release into
 * ~/.zem/extensions. The host owns that directory, so the web app never writes
 * it itself. The desktop shell uses IPC; a web host (e.g. the Vite dev server)
 * exposes an install endpoint.
 */
export async function installExtensionBundle(source: string, tag?: string): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('install_extension', { source, tag: tag ?? null })
    return
  }

  const url = getExtensionsInstallUrl()
  if (!url) {
    throw new Error(
      'This host cannot install extensions. Place the bundle in ~/.zem/extensions.',
    )
  }
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source, tag }),
  })
  if (!response.ok) {
    const message = (await response.text().catch(() => '')).trim()
    throw new Error(message || `Install failed (${response.status})`)
  }
}

/** Ask the host to remove an installed extension bundle. */
export async function uninstallExtensionBundle(extensionId: string): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('uninstall_extension', { extensionId })
    return
  }

  const url = getExtensionsUninstallUrl()
  if (!url) {
    throw new Error(
      `This host cannot uninstall extensions. Remove ~/.zem/extensions/${extensionId} yourself.`,
    )
  }
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: extensionId }),
  })
  if (!response.ok) {
    const message = (await response.text().catch(() => '')).trim()
    throw new Error(message || `Uninstall failed (${response.status})`)
  }
}

/**
 * Ask the host to (re)install the core pane extension from GitHub — the
 * recovery path for a missing core bundle. The host pins the release to its
 * own major version.
 */
export async function installCoreExtension(): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('install_core_extension')
    return
  }

  await installExtensionBundle(CORE_REPOSITORY)
}

export async function convertFileSrc(path: string): Promise<string> {
  if (isTauri()) {
    const core = await import('@tauri-apps/api/core')
    return core.convertFileSrc(path)
  }
  return path
}
