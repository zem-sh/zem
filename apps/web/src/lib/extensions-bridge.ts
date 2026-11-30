/**
 * Extensions bridge — the host that serves the web app provides the base URL
 * under which extension bundles live (`<base>/<id>/index.js`), mirroring the
 * connections bridge. The zem server knows nothing about extensions.
 *
 * Hosts:
 *   - dev: the Vite gateway plugin injects `window.__zemExtensions`, serves
 *     `~/.zem/extensions` under the default path, and advertises the
 *     install/uninstall endpoints for extension management.
 *   - desktop: the Tauri shell serves `~/.zem/extensions` over a custom
 *     protocol and injects the matching base URL; it installs and uninstalls
 *     via IPC instead.
 *   - static: the operator serves the extensions dir under the default path.
 *
 * The web app only reads this bridge; it never stores extensions itself.
 */

declare global {
  interface Window {
    __zemExtensions?: { baseUrl?: string; installUrl?: string; uninstallUrl?: string }
  }
}

/** Default gateway path served by web hosts (Vite dev plugin, static server). */
const DEFAULT_BASE_URL = '/__zem/extensions/'

/** Base URL (always with a trailing slash) under which extension bundles live. */
export function getExtensionsBaseUrl(): string {
  const raw = window.__zemExtensions?.baseUrl?.trim()
  const base = raw || DEFAULT_BASE_URL
  return base.endsWith('/') ? base : `${base}/`
}

/**
 * URL the host accepts `POST` on to install an extension, or `null` when this
 * host cannot install (the operator must place bundles itself).
 */
export function getExtensionsInstallUrl(): string | null {
  const raw = window.__zemExtensions?.installUrl?.trim()
  return raw || null
}

/**
 * URL the host accepts `POST` on to uninstall an extension, or `null` when
 * this host cannot uninstall.
 */
export function getExtensionsUninstallUrl(): string | null {
  const raw = window.__zemExtensions?.uninstallUrl?.trim()
  return raw || null
}

/**
 * Runtime URL for an extension bundle's entry module, resolved against the
 * host's extension gateway (see extensions-bridge.ts). The bundle's relative
 * asset requests resolve under the same base, and its bare imports resolve
 * through the host's shared runtime (Vite transform in dev, the document
 * import map in production).
 */
export function extensionEntryUrl(extensionId: string): string {
  return `${getExtensionsBaseUrl()}${extensionId}/index.js`
}
