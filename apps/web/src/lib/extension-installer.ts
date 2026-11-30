/**
 * Host-side extension installer (dev host).
 *
 * The web app's extensions are owned by the host that serves it — in dev that is
 * this Vite server. The desktop shell has the equivalent Rust installer
 * (`src-tauri/src/extension_install.rs`); this module gives the browser the same
 * capability so extensions can be installed, updated and removed in place.
 *
 * A release publishes a bundle (`index.js`), its extension manifest, the
 * bundle's font files and the standalone terminal WASM core. GitHub asset
 * names cannot contain `/`, so the build flattens `dist/assets/*` to their base
 * names; they are written back under `assets/` to match the bundle's
 * `new URL("assets/<name>", import.meta.url)`.
 */
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fetchGithubReleases, selectStableRelease } from './github-releases'

/** The core extension's repository — its releases are major-pinned to the app. */
export const CORE_REPOSITORY = 'zem-sh/base'
const USER_AGENT = 'zem-dev-host'

export interface InstallResult {
  /** Extension id from the release's extension-manifest.toml. */
  id: string
  version: string
  files: number
}

/** Install the newest core extension compatible with `major` into `extensionsDir`. */
export function installCoreExtension(extensionsDir: string, major: number): Promise<InstallResult> {
  return installExtensionFromGithub({ extensionsDir, source: CORE_REPOSITORY, major })
}

/**
 * Install (or update) an extension from a GitHub release (`owner/repo`, with an
 * optional explicit `tag`) into `extensionsDir`. The install directory is the
 * extension id from the release's extension-manifest.toml.
 */
export async function installExtensionFromGithub(options: {
  extensionsDir: string
  source: string
  tag?: string
  major?: number
}): Promise<InstallResult> {
  const { extensionsDir, source, tag, major } = options
  const releases = await fetchGithubReleases(source, { 'User-Agent': USER_AGENT })
  const release = tag
    ? releases.find(candidate => candidate.tag_name === tag)
    : selectStableRelease(releases, major ?? null)
  if (!release) {
    throw new Error(tag ? `release ${tag} not found in ${source}` : `no compatible release found for ${source}`)
  }

  // The manifest names the extension (and thus the install directory), so
  // download that one small asset first.
  const manifestAsset = release.assets?.find(asset => asset.name === 'extension-manifest.toml')
  const manifest = manifestAsset ? await download(manifestAsset) : null
  const files: Array<{ relative: string; bytes: Uint8Array }> = manifest
    ? [{ relative: 'extension-manifest.toml', bytes: manifest }]
    : []

  const id = manifest
    ? manifestId(new TextDecoder().decode(manifest))
    // Older core releases predate the manifest asset; only they may fall back
    // to the built-in core id.
    : (source === CORE_REPOSITORY ? 'sh.zem.base' : null)
  if (!id) throw new Error(`release ${release.tag_name} has no extension-manifest.toml`)
  validateExtensionId(id)

  const directory = path.join(extensionsDir, id)
  // Skip when the same release is already installed.
  if ((await readInstalledVersion(directory)) === release.tag_name && (await exists(path.join(directory, 'index.js')))) {
    return { id, version: release.tag_name, files: 0 }
  }

  // Download everything before writing so a network failure never leaves a
  // half-written extension behind (the gateway would serve the broken result).
  for (const asset of release.assets ?? []) {
    if (asset === manifestAsset) continue // already downloaded above
    const relative = extensionPath(asset.name)
    if (!relative) continue // addon binaries / addon manifest belong to the server
    files.push({ relative, bytes: await download(asset) })
  }

  if (!files.some(file => file.relative === 'index.js')) {
    throw new Error(`release ${release.tag_name} has no index.js extension bundle`)
  }

  for (const { relative, bytes } of files) {
    const target = path.join(directory, relative)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, bytes)
  }
  await writeFile(
    path.join(directory, '.metadata.json'),
    JSON.stringify({ version: release.tag_name, source: `github:${source}` }, null, 2),
  )

  return { id, version: release.tag_name, files: files.length }
}

/**
 * Remove an installed extension directory. The core extension is protected:
 * the app cannot work without it and the startup install would undo the
 * removal anyway. Missing extensions uninstall idempotently.
 */
export async function uninstallExtension(extensionsDir: string, extensionId: string): Promise<void> {
  validateExtensionId(extensionId)
  if (extensionId === 'sh.zem.base') throw new Error('the core extension cannot be uninstalled')
  await rm(path.join(extensionsDir, extensionId), { recursive: true, force: true })
}

async function download(asset: { name: string; browser_download_url: string }): Promise<Uint8Array> {
  const response = await fetch(asset.browser_download_url, {
    headers: { 'User-Agent': USER_AGENT },
    redirect: 'follow',
  })
  if (!response.ok) throw new Error(`failed to download ${asset.name}: ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

/** Map a release asset name to its path inside the extension directory. */
function extensionPath(name: string): string | null {
  if (name === 'index.js') return 'index.js'
  if (name === 'extension-manifest.toml') return 'extension-manifest.toml'
  // The terminal core is a standalone asset (`new URL("assets/terminal.wasm")`
  // from the bundle), not embedded in index.js.
  if (name === 'terminal.wasm' || isFont(name)) return `assets/${name}`
  return null
}

function isFont(name: string): boolean {
  return ['.ttf', '.otf', '.woff', '.woff2'].some(extension => name.endsWith(extension))
}

/** The `id = "…"` field of an extension manifest. */
function manifestId(raw: string): string | null {
  for (const line of raw.split('\n')) {
    const match = /^\s*id\s*=\s*"([^"]+)"/.exec(line)
    if (match) return match[1]!
  }
  return null
}

/** An extension id is a directory name under the extensions dir; nothing path-like. */
function validateExtensionId(id: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id) || id.includes('..')) {
    throw new Error(`invalid extension id: ${id}`)
  }
}

async function readInstalledVersion(directory: string): Promise<string | null> {
  try {
    const raw = await readFile(path.join(directory, '.metadata.json'), 'utf8')
    return (JSON.parse(raw) as { version?: string }).version ?? null
  } catch {
    return null
  }
}

async function exists(target: string): Promise<boolean> {
  try {
    await stat(target)
    return true
  } catch {
    return false
  }
}
