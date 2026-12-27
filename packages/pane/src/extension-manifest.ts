/**
 * Types for the extension-manifest.toml file that ships with a web pane
 * package. It carries the extension's metadata only; the panes themselves are
 * declared in code with `defineExtension` / `definePane` (see `extension.ts`),
 * and the host always loads the bundle from `<id>/index.js`.
 *
 * ```toml
 * id          = "com.example.kanban-pane"
 * name        = "kanban-pane"
 * version     = "1.0.0"
 * description = "Kanban board pane renderer for Zem"
 * repository  = "https://github.com/example/kanban-pane"
 * ```
 *
 * Legacy `[[pane]]` and `[[layout]]` sections are still parsed for extensions
 * that have not migrated, but the host ignores them.
 */

export interface ExtensionManifestPane {
  /** Matches the server's pane kind exactly. */
  kind: string
  /** Human-readable title for menus and tab headers. */
  title: string
  /** Icon reference (e.g. "nerd:terminal", "emoji:📝"). */
  icon: string
  /** Short description for tooltips and the marketplace. */
  description?: string
  /** Path to the ES module bundle, relative to the manifest. */
  entry: string
  /** Optional path to a CSS file, relative to the manifest. */
  style?: string
}

export interface ExtensionManifestLayout {
  /** Layout name, unique within the extension. Combined with the extension id
   *  this is the engine id (`com.example.wm:i3`). */
  name: string
  title?: string
  entry?: string
}

export interface ExtensionManifest {
  /** Reverse-domain identifier (e.g. "com.example.kanban-pane"). */
  id: string
  /** Short machine name (e.g. "kanban-pane"). */
  name: string
  /** Semver version. */
  version: string
  description?: string
  author?: string
  /** Source repository (e.g. `https://github.com/owner/repo`) — shown in the extensions tab and used for update checks. */
  repository?: string
  homepage?: string
  license?: string
  /** Legacy manifest-declared panes. Empty for metadata-only manifests. */
  pane: ExtensionManifestPane[]
  /** Legacy manifest-declared layout renderers. Empty for metadata-only manifests. */
  layout: ExtensionManifestLayout[]
}

/**
 * Parse a TOML string into an ExtensionManifest.
 * Uses a minimal inline TOML parser to avoid a dependency.
 */
export function parseManifest(toml: string): ExtensionManifest {
  const lines = toml.split('\n')
  const root: Record<string, unknown> = {}
  const panes: Record<string, unknown>[] = []
  const layouts: Record<string, unknown>[] = []
  let currentSection: 'root' | 'pane' | 'layout' = 'root'
  let currentPane: Record<string, unknown> | null = null
  let currentLayout: Record<string, unknown> | null = null

  for (const line of lines) {
    const trimmed = line.trim()

    // Skip empty lines and comments
    if (trimmed === '' || trimmed.startsWith('#')) continue

    // Section header
    const sectionMatch = trimmed.match(/^\[\[pane\]\]$/)
    if (sectionMatch) {
      currentSection = 'pane'
      if (currentPane) panes.push(currentPane)
      if (currentLayout) layouts.push(currentLayout)
      currentPane = {}
      currentLayout = null
      continue
    }
    if (trimmed.match(/^\[\[layout\]\]$/)) {
      currentSection = 'layout'
      if (currentPane) panes.push(currentPane)
      if (currentLayout) layouts.push(currentLayout)
      currentPane = null
      currentLayout = {}
      continue
    }

    // Key = value
    const kvMatch = trimmed.match(/^(\w+)\s*=\s*(.+)$/)
    if (!kvMatch) continue

    const [, key, rawValue] = kvMatch

    // Parse the value
    let value: unknown = rawValue.trim()

    // Remove surrounding quotes
    if ((value as string).startsWith('"') && (value as string).endsWith('"')) {
      value = (value as string).slice(1, -1)
    } else if ((value as string).startsWith("'") && (value as string).endsWith("'")) {
      value = (value as string).slice(1, -1)
    } else if ((value as string) === 'true') {
      value = true
    } else if ((value as string) === 'false') {
      value = false
    }

    if (currentSection === 'pane' && currentPane) {
      currentPane[key] = value
    } else if (currentSection === 'layout' && currentLayout) {
      currentLayout[key] = value
    } else {
      root[key] = value
    }
  }

  if (currentPane) panes.push(currentPane)
  if (currentLayout) layouts.push(currentLayout)

  return {
    id: root.id as string,
    name: root.name as string,
    version: root.version as string,
    description: root.description as string | undefined,
    author: root.author as string | undefined,
    repository: root.repository as string | undefined,
    homepage: root.homepage as string | undefined,
    license: root.license as string | undefined,
    pane: panes.map(p => ({
      kind: p.kind as string,
      title: p.title as string,
      icon: p.icon as string,
      description: p.description as string | undefined,
      entry: p.entry as string,
      style: p.style as string | undefined,
    })),
    layout: layouts.map(item => ({
      name: item.name as string,
      title: item.title as string | undefined,
      entry: item.entry as string | undefined,
    })),
  }
}
