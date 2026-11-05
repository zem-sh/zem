/**
 * The core pane extension.
 *
 * zem bundles no pane sources: every first-party pane is provided by the
 * external `sh.zem.base` addon + extension (github.com/zem-sh/base), installed
 * by the host into ~/.zem/extensions/sh.zem.base. Its single bundle
 * self-registers all six panes into the shared registry; the host only serves
 * the bundle and injects the shared runtime dependencies.
 */
import { getExtensionsBaseUrl } from './extensions-bridge'

/** Extension id — also the core addon id and the ~/.zem/extensions dir name. */
export const CORE_EXTENSION_ID = 'sh.zem.base'

/**
 * Pane kinds the core extension registers (mirrors its pane-manifest.toml).
 * Used to decide whether the core bundle needs loading for the active server.
 */
export const CORE_PANE_KINDS: readonly string[] = [
  'terminal',
  'explorer',
  'general',
  'stats',
  'version-control',
  'notes',
]

/**
 * Runtime URL for the core extension bundle, resolved against the host's
 * extension gateway (see extensions-bridge.ts). The bundle's relative asset
 * requests resolve under the same base, and its bare imports resolve through
 * the host's shared runtime (Vite transform in dev, the document import map in
 * production).
 */
export function coreExtensionEntryUrl(): string {
  return `${getExtensionsBaseUrl()}${CORE_EXTENSION_ID}/index.js`
}
