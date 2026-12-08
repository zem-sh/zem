import { cn } from '@/lib/utils'

/**
 * How to get a Zem server onto this machine.
 *
 * There is no installer: Zem does not download or place a binary for you, and
 * the releases publish no checksums to verify one against. So every surface
 * states the same manual path and links to the releases. It is deliberately not
 * a button — it must never look like it is one click away.
 */

/** Where the server builds are published. */
export const RELEASES_URL = 'https://github.com/zem-sh/zem/releases'

/** What a server build is called on the releases page. */
export const SERVER_ASSET = 'zem-server-<platform>'

export function InstallServerHint({ className }: { className?: string }) {
  return (
    <p className={cn('text-xs text-muted-foreground', className)}>
      Zem does not install a server for you yet. Download the{' '}
      <code className="rounded bg-muted px-1 py-0.5">{SERVER_ASSET}</code> build for this machine
      from{' '}
      <a
        className="underline underline-offset-2"
        href={RELEASES_URL}
        target="_blank"
        rel="noreferrer"
      >
        the releases page
      </a>
      , put it on your PATH, then run{' '}
      <code className="rounded bg-muted px-1 py-0.5">zem server start</code>. Builds are published
      for macOS arm64, Linux amd64 and Linux arm64.
    </p>
  )
}
