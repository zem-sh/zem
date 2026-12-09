import type { ReactNode } from 'react';
import Link from 'fumadocs-core/link';
import { Download, ExternalLink, Monitor, Server, TriangleAlert } from 'lucide-react';
import { ServerCodeBlock } from 'fumadocs-ui/components/codeblock.rsc';
import { buttonVariants } from '@/components/ui/button';
import { createMetadata } from '@/lib/metadata';
import { cn } from '@/lib/cn';
import { CopyHash } from './copy-hash';

export const metadata = createMetadata({
  title: 'Download',
  description:
    'Desktop app and server builds for macOS, Linux and Windows — with SHA-256 checksums, straight from the latest GitHub release.',
  alternates: {
    canonical: '/download',
  },
  openGraph: {
    url: '/download',
  },
});

/** Refresh the release list at most once an hour. */
export const revalidate = 3600;

const REPO = 'zem-sh/zem';
const RELEASES_URL = `https://github.com/${REPO}/releases`;

interface Asset {
  name: string;
  size: number;
  /** GitHub publishes `sha256:<hex>` for every release asset. */
  digest: string | null;
  browser_download_url: string;
}

interface Release {
  tag_name: string;
  prerelease: boolean;
  draft: boolean;
  published_at: string;
  html_url: string;
  assets: Asset[];
}

async function getReleases(): Promise<Release[] | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`, {
      headers: { Accept: 'application/vnd.github+json' },
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;

    const data: unknown = await res.json();
    if (!Array.isArray(data)) return null;

    // The API orders by creation date, not publication — sort so "latest" is latest.
    return (data as Release[])
      .filter((release) => !release.draft)
      .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
  } catch {
    return null;
  }
}

type GroupName = 'desktop' | 'server';

interface Entry {
  platform: string;
  format: string;
  name: string;
  size: string;
  url: string;
  sha256: string | null;
  order: number;
}

function archOf(name: string): 'arm64' | 'x64' | null {
  if (/aarch64|arm64/i.test(name)) return 'arm64';
  if (/amd64|x86_64|x64/i.test(name)) return 'x64';
  return null;
}

function formatSize(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Maps a release asset onto a platform label. Unknown shapes are dropped. */
function classify(asset: Asset): { group: GroupName; entry: Entry } | null {
  const { name } = asset;
  const arch = archOf(name);
  const base = {
    name,
    size: formatSize(asset.size),
    url: asset.browser_download_url,
    sha256: asset.digest?.replace(/^sha256:/, '') ?? null,
  };

  if (/^zem-server/i.test(name)) {
    const os = /darwin|macos/i.test(name)
      ? 'macOS'
      : /windows|\.exe$/i.test(name)
        ? 'Windows'
        : 'Linux';
    const order = os === 'macOS' ? 0 : os === 'Linux' ? (arch === 'x64' ? 1 : 2) : 3;

    return {
      group: 'server',
      entry: {
        ...base,
        platform: arch ? `${os} · ${arch}` : os,
        format: 'Binary',
        order,
      },
    };
  }

  if (/\.dmg$/i.test(name)) {
    return {
      group: 'desktop',
      entry: {
        ...base,
        platform: 'macOS · Apple silicon',
        format: 'DMG',
        order: 10,
      },
    };
  }
  if (/\.deb$/i.test(name)) {
    return {
      group: 'desktop',
      entry: { ...base, platform: `Debian / Ubuntu · ${arch ?? 'x64'}`, format: 'DEB', order: 20 },
    };
  }
  if (/\.rpm$/i.test(name)) {
    return {
      group: 'desktop',
      entry: { ...base, platform: `Fedora / RHEL · ${arch ?? 'x64'}`, format: 'RPM', order: 30 },
    };
  }
  if (/\.appimage$/i.test(name)) {
    return {
      group: 'desktop',
      entry: { ...base, platform: `Linux · ${arch ?? 'x64'}`, format: 'AppImage', order: 40 },
    };
  }
  if (/\.(exe|msi)$/i.test(name)) {
    return {
      group: 'desktop',
      entry: { ...base, platform: `Windows · ${arch ?? 'x64'}`, format: 'Installer', order: 50 },
    };
  }

  return null;
}

interface Group {
  release: Release;
  entries: Entry[];
}

/** Newest release that actually ships assets for each group. */
function buildGroups(releases: Release[] | null): Record<GroupName, Group | null> {
  const groups: Record<GroupName, Group | null> = { desktop: null, server: null };
  if (!releases) return groups;

  for (const release of releases) {
    const classified = release.assets
      .map(classify)
      .filter((item): item is { group: GroupName; entry: Entry } => item !== null);

    for (const group of ['desktop', 'server'] as const) {
      if (groups[group]) continue;
      const entries = classified
        .filter((item) => item.group === group)
        .map((item) => item.entry)
        .sort((a, b) => a.order - b.order);
      if (entries.length > 0) groups[group] = { release, entries };
    }

    if (groups.desktop && groups.server) break;
  }

  return groups;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function ReleaseSection({
  icon,
  title,
  description,
  group,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  group: Group | null;
}) {
  return (
    <section className="mt-10">
      <div className="flex items-center gap-2">
        <span className="text-brand">{icon}</span>
        <h2 className="text-xl font-medium tracking-tight">{title}</h2>
      </div>
      <p className="mt-2 text-sm text-fd-muted-foreground">{description}</p>

      {!group ? (
        <p className="mt-4 rounded-xl border border-dashed p-6 text-sm text-fd-muted-foreground">
          No builds published yet — check the{' '}
          <Link href={RELEASES_URL} className="text-brand underline underline-offset-4">
            releases page
          </Link>
          .
        </p>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fd-muted-foreground">
            <Link
              href={group.release.html_url}
              className="font-mono text-fd-foreground hover:text-brand"
            >
              {group.release.tag_name}
            </Link>
            {group.release.prerelease && (
              <span className="rounded-full border px-2 py-0.5 text-[11px] font-medium">
                prerelease
              </span>
            )}
            <span>published {formatDate(group.release.published_at)}</span>
          </div>

          <ul className="mt-4 divide-y rounded-xl border bg-fd-card">
            {group.entries.map((entry) => (
              <li key={entry.name} className="flex flex-col gap-2 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {entry.platform}{' '}
                      <span className="font-normal text-fd-muted-foreground">· {entry.format}</span>
                    </p>
                    <p className="font-mono text-xs break-all text-fd-muted-foreground">
                      {entry.name}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="text-xs tabular-nums text-fd-muted-foreground">
                      {entry.size}
                    </span>
                    <Link href={entry.url} className={cn(buttonVariants({ size: 'sm' }))}>
                      <Download className="size-3.5" />
                      Download
                    </Link>
                  </div>
                </div>

                {entry.sha256 && (
                  <div className="flex items-start gap-2 rounded-lg bg-fd-secondary px-2.5 py-1.5">
                    <span className="shrink-0 text-[11px] uppercase tracking-wide text-fd-muted-foreground">
                      sha256
                    </span>
                    <code className="font-mono text-[11px] break-all">{entry.sha256}</code>
                    <CopyHash value={entry.sha256} className="ms-auto" />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export default async function DownloadPage() {
  const releases = await getReleases();
  const groups = buildGroups(releases);
  const anyPrerelease = [groups.desktop, groups.server].some((g) => g?.release.prerelease);

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-12">
      <p className="inline-flex items-center rounded-full border bg-fd-card px-3 py-1 text-xs font-medium text-fd-muted-foreground">
        Download
      </p>
      <h1 className="mt-4 text-3xl font-medium tracking-tight xl:text-4xl">Get Zem</h1>
      <p className="mt-4 max-w-[640px] text-fd-muted-foreground">
        The desktop app and the headless server, straight from the latest GitHub release. Every file
        lists the SHA-256 GitHub published for it, so you can verify what you downloaded.
      </p>

      <div className="mt-6">
        <ServerCodeBlock code="curl -fsSL https://zem.sh/install.sh | sh" lang="bash" />
        <p className="mt-2 text-xs text-fd-muted-foreground">
          Installs the server binary on macOS and Linux. Prefer a manual download? Grab a build
          below.
        </p>
      </div>

      {releases === null && (
        <p className="mt-8 flex items-start gap-2 rounded-xl border border-dashed p-4 text-sm text-fd-muted-foreground">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <span>
            Could not reach the GitHub API, so the build list is unavailable right now. Download
            directly from{' '}
            <Link href={RELEASES_URL} className="text-brand underline underline-offset-4">
              the releases page
            </Link>
            .
          </span>
        </p>
      )}

      {anyPrerelease && (
        <p className="mt-8 flex items-start gap-2 rounded-xl border bg-fd-card p-4 text-sm text-fd-muted-foreground">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-brand" />
          <span>
            The current builds are <b className="text-fd-foreground">prereleases</b> — nightly alpha
            builds, not stable releases. Expect breaking changes between them.
          </span>
        </p>
      )}

      <ReleaseSection
        icon={<Monitor className="size-5" />}
        title="Desktop app"
        description="The native Tauri client — the same panes, layout and command palette as the web client, in its own window."
        group={groups.desktop}
      />

      <ReleaseSection
        icon={<Server className="size-5" />}
        title="Server binary"
        description="The headless server: one Rust binary that serves the REST + WebSocket API every client connects to."
        group={groups.server}
      />

      <section className="mt-10">
        <h2 className="text-xl font-medium tracking-tight">Verify a download</h2>
        <p className="mt-1 text-sm text-fd-muted-foreground">
          Compare the file you downloaded against the checksum above.
        </p>
        <ServerCodeBlock
          code={`# macOS
shasum -a 256 <file>

# Linux
sha256sum <file>`}
          lang="bash"
        />
      </section>

      <div className="mt-10 flex flex-row flex-wrap gap-3">
        <Link href={RELEASES_URL} className={cn(buttonVariants({ variant: 'secondary' }))}>
          All releases <ExternalLink className="size-3.5" />
        </Link>
        <Link href="/docs" className={cn(buttonVariants({ variant: 'outline' }))}>
          Read the docs
        </Link>
      </div>
    </main>
  );
}
