import { getExtensionsInstallUrl, getExtensionsUninstallUrl } from './extensions-bridge'
import { CORE_REPOSITORY } from './core-extension'
import { isHostLocal } from './host'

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

/**
 * Read and write settings.
 *
 * On desktop this is IPC. In a browser it goes through this machine's host
 * when the page was served by one and this peer is loopback — reads and writes
 * then both land in `~/.config/zem/config.json`, so they cannot drift. From
 * another machine, or with no host at all, settings stay in web storage.
 */
export async function readConfig(): Promise<string | null> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<string>('read_config')
  }
  if (isHostLocal()) {
    const res = await fetch('/host/config', { cache: 'no-store' })
    // No file yet is the same empty answer the desktop shell gives.
    if (res.status === 404) return ''
    if (!res.ok) throw new Error(`Reading the config from this machine's host failed (${res.status})`)
    return await res.text()
  }
  return localStorage.getItem('zem-config')
}

export async function writeConfig(data: string): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke('write_config', { data })
  }
  if (isHostLocal()) {
    const res = await fetch('/host/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: data,
    })
    if (!res.ok) {
      const message = (await res.text().catch(() => '')).trim()
      throw new Error(message || `Writing the config to this machine's host failed (${res.status})`)
    }
    return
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
 * it itself. The desktop shell uses IPC; `zem-web` exposes a same-origin
 * endpoint, and only for a browser on its own machine.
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
  const response = await postToHost(url, { source, tag })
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
  const response = await postToHost(url, { id: extensionId })
  if (!response.ok) {
    const message = (await response.text().catch(() => '')).trim()
    throw new Error(message || `Uninstall failed (${response.status})`)
  }
}

/**
 * POST a JSON body to a host install/uninstall endpoint. Every endpoint the
 * web app reaches this way is same-origin: `zem-web` serves both the page and
 * the host surface.
 */
async function postToHost(url: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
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
