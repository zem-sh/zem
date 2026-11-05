/**
 * Extensions bridge — the host that serves the web app provides the base URL
 * under which extension bundles live (`<base>/<id>/index.js`), mirroring the
 * connections bridge. The zem server knows nothing about extensions.
 *
 * Hosts:
 *   - dev: the Vite gateway plugin injects `window.__zemExtensions`, serves
 *     `~/.zem/extensions` under the default path, and advertises an `installUrl`
 *     for downloading the core extension.
 *   - desktop: the Tauri shell serves `~/.zem/extensions` over a custom
 *     protocol and injects the matching base URL; it installs via IPC instead.
 *   - static: the operator serves the extensions dir under the default path and
 *     may advertise an `installUrl` if it implements an install endpoint.
 *
 * The web app only reads this bridge; it never stores extensions itself.
 */

declare global {
  interface Window {
    __zemExtensions?: { baseUrl?: string; installUrl?: string }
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
 * URL the host accepts `POST` on to install the core extension, or `null` when
 * this host cannot install (the operator must place the bundle itself).
 */
export function getExtensionsInstallUrl(): string | null {
  const raw = window.__zemExtensions?.installUrl?.trim()
  return raw || null
}
