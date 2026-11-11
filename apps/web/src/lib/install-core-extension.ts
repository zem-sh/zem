/**
 * Dev-host installer for the core pane extension.
 *
 * The web app's extensions are owned by the host that serves it — in dev that is
 * this Vite server. The desktop shell has the equivalent Rust installer
 * (`src-tauri/src/extension_install.rs`); this module gives the browser the same
 * capability so the "core extension missing" notice can install it in place.
 *
 * The release publishes a bundle (`index.js`), its pane manifest, the
 * bundle's font files and the standalone terminal WASM core. GitHub asset
 * names cannot contain `/`, so the build flattens `dist/assets/*` to their base
 * names; they are written back under `assets/` to match the bundle's
 * `new URL("assets/<name>", import.meta.url)`.
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

const CORE_REPOSITORY = 'zem-sh/base'
/** Must match `CORE_EXTENSION_ID` in core-extension.ts (and the desktop installer). */
const CORE_EXTENSION_ID = 'sh.zem.base'
const USER_AGENT = 'zem-dev-host'

interface ReleaseAsset {
  name: string
  browser_download_url: string
}

interface Release {
  tag_name: string
  prerelease?: boolean
  draft?: boolean
  assets?: ReleaseAsset[]
}

export interface InstallResult {
  version: string
  files: number
}

/** Install the newest compatible core extension into `extensionsDir`. */
export async function installCoreExtension(extensionsDir: string, major: number): Promise<InstallResult> {
  const directory = path.join(extensionsDir, CORE_EXTENSION_ID)
  const release = selectRelease(await fetchReleases(), major)
  if (!release) throw new Error('no compatible base release found')

  if (await readInstalledVersion(directory) === release.tag_name && await exists(path.join(directory, 'index.js'))) {
    return { version: release.tag_name, files: 0 }
  }

  // Download everything before writing so a network failure never leaves a
  // half-written extension behind (the gateway would serve the broken result).
  const files: Array<{ relative: string; bytes: Uint8Array }> = []
  for (const asset of release.assets ?? []) {
    const relative = extensionPath(asset.name)
    if (!relative) continue // addon binaries / addon manifest belong to the server
    const response = await fetch(asset.browser_download_url, {
      headers: { 'User-Agent': USER_AGENT },
      redirect: 'follow',
    })
    if (!response.ok) throw new Error(`failed to download ${asset.name}: ${response.status}`)
    files.push({ relative, bytes: new Uint8Array(await response.arrayBuffer()) })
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
    JSON.stringify({ version: release.tag_name, source: `github:${CORE_REPOSITORY}` }, null, 2),
  )

  return { version: release.tag_name, files: files.length }
}

async function fetchReleases(): Promise<Release[]> {
  const response = await fetch(
    `https://api.github.com/repos/${CORE_REPOSITORY}/releases?per_page=100`,
    {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/vnd.github+json',
      },
    },
  )
  if (!response.ok) throw new Error(`failed to list releases: ${response.status} ${response.statusText}`)
  return (await response.json()) as Release[]
}

/** Map a release asset name to its path inside the extension directory. */
function extensionPath(name: string): string | null {
  if (name === 'index.js') return 'index.js'
  if (name === 'pane-manifest.toml') return 'pane-manifest.toml'
  // The terminal core is a standalone asset (`new URL("assets/terminal.wasm")`
  // from the bundle), not embedded in index.js.
  if (name === 'terminal.wasm') return `assets/${name}`
  if (isFont(name)) return `assets/${name}`
  return null
}

function isFont(name: string): boolean {
  return ['.ttf', '.otf', '.woff', '.woff2'].some(extension => name.endsWith(extension))
}

/**
 * Newest stable release whose major matches `major`, else the newest stable.
 * Matches the store's rule (see crates/zem/src/bootstrap.rs and the desktop
 * installer): pre-releases never win.
 */
function selectRelease(releases: Release[], major: number): Release | null {
  const candidates = releases
    .filter(release => !release.prerelease && !release.draft)
    .map(release => ({ release, version: parseStable(release.tag_name) }))
    .filter((entry): entry is { release: Release; version: [number, number, number] } => entry.version !== null)

  const newest = (entries: typeof candidates) =>
    entries.sort((a, b) => compareVersions(b.version, a.version))[0]

  return newest(candidates.filter(entry => entry.version[0] === major))?.release
    ?? newest(candidates)?.release
    ?? null
}

/** Parse a stable `v1.2.3` / `1.2.3` tag; anything else (incl. pre-releases) is skipped. */
function parseStable(tag: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(tag.trim())
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null
}

function compareVersions(a: [number, number, number], b: [number, number, number]): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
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
