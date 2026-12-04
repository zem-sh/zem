import { getExtensionsInstallUrl, getExtensionsUninstallUrl } from './extensions-bridge'
import { CORE_REPOSITORY } from './core-extension'

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

/**
 * Begin a window drag from a left press on a `data-zem-drag-region` element.
 * On macOS 27 tao's `start_dragging` (which backed `data-tauri-drag-region`)
 * silently fails, so the desktop shell moves the window itself from this
 * press; on other platforms it falls back to `start_dragging`.
 */
export function initWindowDrag(): void {
  if (!isTauri()) return
  window.addEventListener('mousedown', (e) => {
    const { target } = e
    if (!(target instanceof Element)) return
    if (e.button !== 0) return
    // The region is usually covered by children, so resolve from the press
    // target upwards — but never hijack presses on interactive controls.
    if (!target.closest('[data-zem-drag-region]')) return
    if (target.closest('button, a, input, textarea, select, [contenteditable]')) return
    void import('@tauri-apps/api/core').then(({ invoke }) => invoke('capture_drag'))
  })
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

/**
 * Read one or more UTF-8 text files the user picks. Resolves null if they
 * cancel; the file order matches the selection. Each entry carries the file's
 * own name so callers can report which file a problem came from.
 */
export async function openTextFiles(filters?: Array<{ name: string; extensions: string[] }>): Promise<Array<{ name: string; text: string }> | null> {
  if (isTauri()) {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const picked = await open({ multiple: true, filters })
    if (!picked) return null
    const paths = Array.isArray(picked) ? picked : [picked]
    const { invoke } = await import('@tauri-apps/api/core')
    return Promise.all(paths.map(async path => ({
      name: path.split(/[\\/]/).pop() || path,
      text: await invoke<string>('read_text_file', { path }),
    })))
  }

  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.accept = filters?.flatMap((f) => f.extensions.map((e) => `.${e}`)).join(',') ?? ''
    input.onchange = () => {
      const files = Array.from(input.files ?? [])
      if (files.length === 0) resolve(null)
      else void Promise.all(files.map(async file => ({ name: file.name, text: await file.text() }))).then(resolve, reject)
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
