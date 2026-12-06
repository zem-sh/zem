/**
 * Extensions bridge — the host that serves the web app provides the base URL
 * under which extension bundles live (`<base>/<id>/index.js`), mirroring the
 * connections bridge. The zem server knows nothing about extensions.
 *
 * Hosts:
 *   - `zem-web`: serves this machine's `~/.zem/extensions` under `/host/` for
 *     every peer — the browser has to load these to run the app — and
 *     installs/uninstalls for a browser on its own machine only.
 *   - desktop: the Tauri shell serves `~/.zem/extensions` over a custom
 *     protocol and injects the matching base URL; it installs and uninstalls
 *     via IPC instead.
 *
 * The web app only reads this bridge; it never stores extensions itself.
 */

import { isHostLocal } from './host'

declare global {
  interface Window {
    __zemExtensions?: { baseUrl?: string }
  }
}

/** Where `zem-web` serves this machine's pane bundles. */
const HOST_BASE_URL = '/host/extensions/'

/**
 * Base URL (always with a trailing slash) under which extension bundles live.
 *
 * The desktop shell injects its own base URL (a custom protocol); every browser
 * gets `zem-web`'s path, which is answered for a local and a remote peer alike.
 *
 * Deliberately not gated on the host probe: the app boots while `probeHost()`
 * is still in flight, so a base URL that waited for the probe would make the
 * first pane fetch race it and fall through to a path that no longer exists.
 */
export function getExtensionsBaseUrl(): string {
  const raw = window.__zemExtensions?.baseUrl?.trim()
  if (!raw) return HOST_BASE_URL
  return raw.endsWith('/') ? raw : `${raw}/`
}

/**
 * URL the host accepts `POST` on to install an extension, or `null` when this
 * host cannot install (the operator must place bundles itself).
 */
export function getExtensionsInstallUrl(): string | null {
  // Installing runs third-party code in the app, so it is loopback-only.
  return isHostLocal() ? '/host/extensions/install' : null
}

/**
 * URL the host accepts `POST` on to uninstall an extension, or `null` when this
 * host cannot uninstall.
 */
export function getExtensionsUninstallUrl(): string | null {
  return isHostLocal() ? '/host/extensions/uninstall' : null
}

/**
 * Runtime URL for an extension bundle's entry module, resolved against the
 * host's extension gateway (see extensions-bridge.ts). The bundle's relative
 * asset requests resolve under the same base, and its bare imports resolve
 * through the document's import map.
 */
export function extensionEntryUrl(extensionId: string): string {
  return `${getExtensionsBaseUrl()}${extensionId}/index.js`
}
