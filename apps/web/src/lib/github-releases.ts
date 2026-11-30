/**
 * GitHub release reading shared by the host's core-extension installer and the
 * client's update checks. Only stable `vX.Y.Z` tags participate; the selection
 * rule matches the store's (see crates/zem/src/bootstrap.rs): pre-releases
 * never win, and a release matching the wanted major is preferred.
 */
export interface GithubRelease {
  tag_name: string
  prerelease?: boolean
  draft?: boolean
  assets?: { name: string; browser_download_url: string }[]
}

export type StableVersion = [number, number, number]

/** Parse a stable `v1.2.3` / `1.2.3` tag; anything else (incl. pre-release tags) is null. */
export function parseStableTag(tag: string): StableVersion | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(tag.trim())
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null
}

export function compareStableVersions(a: StableVersion, b: StableVersion): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
}

/** Newest stable release whose major matches `major`, else the newest stable. */
export function selectStableRelease(releases: GithubRelease[], major: number | null): GithubRelease | null {
  const candidates = releases
    .filter(release => !release.prerelease && !release.draft)
    .map(release => ({ release, version: parseStableTag(release.tag_name) }))
    .filter((entry): entry is { release: GithubRelease; version: StableVersion } => entry.version !== null)

  const newest = (entries: typeof candidates) =>
    entries.sort((a, b) => compareStableVersions(b.version, a.version))[0]

  return (major !== null
    ? newest(candidates.filter(entry => entry.version[0] === major))
    : undefined
  )?.release ?? newest(candidates)?.release ?? null
}

/** The `owner/repo` part of a github.com URL, or null. */
export function githubRepoFromUrl(url: string | undefined): string | null {
  if (!url) return null
  const match = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)/.exec(url.replace(/\.git$/, ''))
  return match ? `${match[1]}/${match[2]}` : null
}

/** List a repository's releases. `headers` lets Node callers set a User-Agent. */
export async function fetchGithubReleases(repository: string, headers: Record<string, string> = {}): Promise<GithubRelease[]> {
  const response = await fetch(
    `https://api.github.com/repos/${repository}/releases?per_page=100`,
    { headers: { Accept: 'application/vnd.github+json', ...headers } },
  )
  if (!response.ok) throw new Error(`failed to list releases: ${response.status} ${response.statusText}`)
  return (await response.json()) as GithubRelease[]
}
