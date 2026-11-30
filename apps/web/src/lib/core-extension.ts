/**
 * The core pane extension.
 *
 * zem bundles no pane sources: every first-party pane is provided by the
 * external `sh.zem.base` addon + extension (github.com/zem-sh/base), installed
 * by the host into ~/.zem/extensions/sh.zem.base. Its single bundle
 * self-registers all six panes into the shared registry; the host only serves
 * the bundle and injects the shared runtime dependencies.
 */

/** Extension id — also the core addon id and the ~/.zem/extensions dir name. */
export const CORE_EXTENSION_ID = 'sh.zem.base'

/** GitHub repository that publishes the core addon + extension release. */
export const CORE_REPOSITORY = 'zem-sh/base'

/**
 * Qualify a bare pane name with the core extension id. The core extension
 * bundle addresses panes by bare name; the host stores and compares the
 * qualified pane id.
 */
export function corePaneId(name: string): string {
  return name.includes(':') ? name : `${CORE_EXTENSION_ID}:${name}`
}

/**
 * Pane ids the core extension provides: its extension-manifest.toml kinds qualified
 * with the extension id. Used to decide whether the core bundle needs loading
 * for the active server.
 */
export const CORE_PANE_IDS: readonly string[] = [
  'terminal',
  'explorer',
  'general',
  'stats',
  'version-control',
  'notes',
].map(corePaneId)
