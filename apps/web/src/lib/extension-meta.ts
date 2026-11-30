import { useEffect, useSyncExternalStore } from 'react'
import { parseManifest } from '@zem-sh/pane'
import { getExtensionsBaseUrl } from './extensions-bridge'
import { fetchGithubReleases, githubRepoFromUrl, parseStableTag, selectStableRelease } from './github-releases'

/**
 * Display metadata for an installed extension, read from the host-served
 * `extension-manifest.toml` (`<extensions base>/<id>/…`) and cross-checked
 * against the GitHub releases of the repository it points at. Purely
 * informational: the settings Extensions tab shows it and degrades silently
 * when the host or GitHub is unreachable.
 */
export interface ExtensionMeta {
  /** The extension's own declared version (manifest). */
  version?: string
  /** Newest compatible GitHub release, `v` stripped. */
  githubVersion?: string
  /** URL of the GitHub release `githubVersion` refers to. */
  githubReleaseUrl?: string
  description?: string
  author?: string
  license?: string
  /** Normalized https repository URL (e.g. `https://github.com/user/repo`). */
  repositoryUrl?: string
  homepageUrl?: string
}

const cache = new Map<string, ExtensionMeta | null>()
const inflight = new Map<string, Promise<ExtensionMeta | null>>()
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) listener()
}

/**
 * Fill `githubVersion`/`githubReleaseUrl` from a repository's releases — the
 * newest stable release compatible with `major`. GitHub details are optional:
 * rate limits and offline states degrade silently.
 */
async function withGithubRelease(meta: ExtensionMeta, repo: string, major: number | null): Promise<void> {
  try {
    const release = selectStableRelease(await fetchGithubReleases(repo), major)
    const tag = release ? parseStableTag(release.tag_name) : null
    if (release && tag) {
      meta.githubVersion = tag.join('.')
      meta.githubReleaseUrl = `https://github.com/${repo}/releases/tag/${release.tag_name}`
    }
  } catch {
    // rate-limited or offline — GitHub details are optional
  }
}

/** Metadata from the extension manifest the host serves for the id, or null. */
async function fetchExtensionManifestMeta(extensionId: string): Promise<ExtensionMeta | null> {
  const res = await fetch(`${getExtensionsBaseUrl()}${extensionId}/extension-manifest.toml`)
  if (!res.ok) return null
  const manifest = parseManifest(await res.text())
  // Guards against a non-manifest response: both fields are required.
  if (!manifest.id || !manifest.version) return null
  const meta: ExtensionMeta = {
    version: manifest.version,
    description: manifest.description,
    author: manifest.author,
    license: manifest.license,
    repositoryUrl: manifest.repository,
    homepageUrl: manifest.homepage,
  }
  // The manifest's repository is also the update feed: the newest stable
  // release compatible with the installed major is the update target.
  const repo = githubRepoFromUrl(manifest.repository)
  if (repo) {
    meta.repositoryUrl = `https://github.com/${repo}`
    const installed = parseStableTag(manifest.version)
    await withGithubRelease(meta, repo, installed ? installed[0] : null)
  }
  return meta
}

/** Fetch an extension's metadata; cached (including failures) per extension id. */
export function fetchExtensionMeta(extensionId: string): Promise<ExtensionMeta | null> {
  const cached = cache.get(extensionId)
  if (cached !== undefined) return Promise.resolve(cached)
  const running = inflight.get(extensionId)
  if (running) return running
  const request = fetchExtensionManifestMeta(extensionId)
    .catch(() => null)
    .then(meta => {
      cache.set(extensionId, meta)
      inflight.delete(extensionId)
      notify()
      return meta
    })
  inflight.set(extensionId, request)
  return request
}

/** Drop cached metadata for an extension and refetch it. */
export function refreshExtensionMeta(extensionId: string): void {
  cache.delete(extensionId)
  notify()
  void fetchExtensionMeta(extensionId)
}

/**
 * Metadata for an extension, fetching on first use. `undefined` while loading,
 * `null` when the host serves no manifest for the id.
 */
export function useExtensionMeta(extensionId: string | undefined): ExtensionMeta | null | undefined {
  useEffect(() => {
    if (extensionId) void fetchExtensionMeta(extensionId)
  }, [extensionId])
  return useSyncExternalStore(
    callback => {
      listeners.add(callback)
      return () => listeners.delete(callback)
    },
    () => (extensionId ? cache.get(extensionId) : undefined),
    () => undefined,
  )
}
