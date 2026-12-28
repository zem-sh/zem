import type { ReactNode } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { FileText, FolderTree, Gauge, GitBranch, Server, Terminal } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { createMetadata } from '@/lib/metadata';
import { iconSize, MiniFeature, SectionHeader } from '../landing';
import TerminalImage from '../terminal.jpg';
import VersionControlImage from '../version-control.jpg';
import ExplorerImage from '../explorer.jpg';
import NoteImage from '../note.jpg';
import StatsImage from '../stats.jpg';
import GeneralImage from '../general.jpg';

/**
 * Rendered card width for the grid below: one column under `sm`, then two
 * columns inside `max-w-[1400px]` with `px-4` / `md:px-8` and a 24px gap.
 */
const PANE_SIZES =
  '(max-width: 639px) calc(100vw - 2rem), (max-width: 767px) calc((100vw - 3.5rem) / 2), (max-width: 1399px) calc((100vw - 5.5rem) / 2), 656px';

export const metadata = createMetadata({
  title: 'Panes',
  description: 'The six panes sh.zem.base ships, what each one does, and how to write one of your own.',
  alternates: {
    canonical: '/panes',
  },
  openGraph: {
    url: '/panes',
  },
});

/** Small link to a pane's reference page. */
function DocLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}>
      {children}
    </Link>
  );
}

export default function PanesPage() {
  return (
    <main className="text-landing-foreground pb-20 dark:text-landing-foreground-dark">
      <div className="mx-auto w-full max-w-[1400px] px-4 pt-10 md:px-8 md:pt-16">
        <div className="mx-auto max-w-[800px] text-center">
          <p className="text-xs font-medium uppercase tracking-wider text-fd-muted-foreground">
            Panes
          </p>
          <h1 className="mt-2 text-3xl leading-tight font-medium tracking-tight text-brand xl:text-5xl">
            Every pane is an addon
          </h1>
          <p className="mt-4 text-fd-muted-foreground">
            The server has no pane of its own. Each addon declares what it contributes: panes,
            collections, actions, events and settings. Zem installs one addon for you,{' '}
            <code className="font-mono text-xs">sh.zem.base</code>, and it carries the six panes
            below. One you write yourself installs the same way.
          </p>
          <div className="mt-6 flex items-center justify-center">
            <Link href="/docs/server/panes" className={cn(buttonVariants(), 'max-sm:text-sm')}>
              The addon system
            </Link>
          </div>
        </div>

        <section className="mt-20">
          <SectionHeader
            eyebrow="The base addon"
            title="The panes you get out of the box"
            description="sh.zem.base is installed from GitHub on first start. Each pane below has its own reference page."
          />
          <div className="mt-10 grid gap-x-6 gap-y-10 sm:grid-cols-2">
            <MiniFeature
              icon={<Terminal className={iconSize.terminal} />}
              title="Terminal"
              image={
                <Image
                  src={TerminalImage}
                  alt="The Terminal pane — a shell prompt running ls over the zem repository root, with a status bar showing branch, working-tree state, Node and GitHub CLI versions"
                  className="aspect-[16/10] w-full rounded-xl object-cover"
                  sizes={PANE_SIZES}
                />
              }
              meta="sh.zem.base:terminal"
              description="A full PTY that runs on the server and keeps its scrollback in the database, so it survives reconnects and restarts. Shell integration for zsh, bash and fish tracks the directory and the exit code of each command. It also detects 21 coding agents with no wrapper and groups them in an Agents collection."
              action={<DocLink href="/docs/server/panes/terminal">Terminal reference</DocLink>}
            />
            <MiniFeature
              icon={<GitBranch className={iconSize.gitBranch} />}
              title="Version control"
              image={
                <Image
                  src={VersionControlImage}
                  alt="The Version control pane — Git, Commits and GitHub tabs over a changed-files tree on the dev branch, with a status bar counting modified, deleted and untracked files"
                  className="aspect-[16/10] w-full rounded-xl object-cover"
                  sizes={PANE_SIZES}
                />
              }
              meta="sh.zem.base:version-control"
              description="Status, diffs, staging, commits, branches, stashes and an inline conflict resolver, all refreshed by the server's file watcher. GitHub is built in: pull requests, issues, reviews, and checking a PR out into a local branch. Three status-bar statuses show the branch, the change count and how far ahead or behind you are."
              action={
                <DocLink href="/docs/server/panes/version-control">
                  Version control reference
                </DocLink>
              }
            />
            <MiniFeature
              icon={<FolderTree className={iconSize.folderTree} />}
              title="Explorer"
              image={
                <Image
                  src={ExplorerImage}
                  alt="The Explorer pane — a file tree of the zem repository with name, size, permissions and modified columns"
                  className="aspect-[16/10] w-full rounded-xl object-cover"
                  sizes={PANE_SIZES}
                />
              }
              meta="sh.zem.base:explorer"
              description="Local files, SFTP over SSH and any S3-compatible bucket in one pane, with inline code and image viewers. Connections are saved, so a pane reopens where you left it. Every file operation is checked on the server against the roots that user is allowed to reach."
              action={<DocLink href="/docs/server/panes/explorer">Explorer reference</DocLink>}
            />
            <MiniFeature
              icon={<FileText className={iconSize.fileText} />}
              title="Notes"
              image={
                <Image
                  src={NoteImage}
                  alt="The Notes pane — a markdown note with a code block, a tag and a bullet list, above a status bar showing word count, characters, reading time and backlinks"
                  className="aspect-[16/10] w-full rounded-xl object-cover"
                  sizes={PANE_SIZES}
                />
              }
              meta="sh.zem.base:notes"
              description="Markdown notes kept in the database, or on disk if you prefer, with a Vim editor. A pane joins the Notes collection while a note is open in it, and the Open Note action lists every saved note in the command palette and the status bar."
              action={<DocLink href="/docs/server/panes/notes">Notes reference</DocLink>}
            />
            <MiniFeature
              icon={<Gauge className={iconSize.gauge} />}
              title="Stats"
              image={
                <Image
                  src={StatsImage}
                  alt="The Stats pane — CPU, memory and disk, network throughput and battery panels above a sortable process list"
                  className="aspect-[16/10] w-full rounded-xl object-cover"
                  sizes={PANE_SIZES}
                />
              }
              meta="sh.zem.base:stats"
              description="CPU, memory and load sampled on the server and streamed to the pane, next to a process list you can inspect and kill from."
              action={<DocLink href="/docs/server/panes/stats">Stats reference</DocLink>}
            />
            <MiniFeature
              icon={<Server className={iconSize.server} />}
              title="General"
              image={
                <Image
                  src={GeneralImage}
                  alt="The General pane — an empty pane showing its number"
                  className="aspect-[16/10] w-full rounded-xl object-cover"
                  sizes={PANE_SIZES}
                />
              }
              meta="sh.zem.base:general"
              description="A reachability probe, plus three status-bar items: the focused session's directory, server time and server date. Only the directory is placed by default. The other two stay hidden until you put them somewhere."
              action={<DocLink href="/docs/server/panes/general">General reference</DocLink>}
            />
          </div>
        </section>
      </div>
    </main>
  );
}
