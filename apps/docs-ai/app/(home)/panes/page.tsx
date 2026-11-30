import Link from 'next/link';
import {
  Bot,
  FileText,
  FolderTree,
  Gauge,
  GitBranch,
  LayoutGrid,
  Puzzle,
  Server,
  Terminal,
} from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { createMetadata } from '@/lib/metadata';
import {
  FeatureCard,
  FeatureImage,
  FeatureList,
  SectionTitle,
} from '../landing';

export const metadata = createMetadata({
  title: 'Panes',
  description: 'Every pane and addon that ships with Zem, from terminal to version control.',
  openGraph: {
    url: 'https://zem.sh/panes',
  },
});

export default function PanesPage() {
  return (
    <main className="text-landing-foreground pb-6 dark:text-landing-foreground-dark md:pb-12">
      <div className="mx-auto w-full max-w-[1400px] px-4 pt-10 md:px-8 md:pt-16">
        <div className="mx-auto max-w-[800px] text-center">
          <p className="inline-flex items-center gap-1.5 text-xs font-medium rounded-full px-3 py-1 bg-fd-card border text-fd-muted-foreground">
            <LayoutGrid className="size-3.5" />
            Built-in panes &amp; addons
          </p>
          <h1 className="mt-4 text-3xl leading-tight font-medium tracking-tight xl:text-5xl">
            Every pane is an <span className="text-brand">addon</span>.
          </h1>
          <p className="mt-4 text-fd-muted-foreground">
            The workspace UI is fully data-driven: the host never hard-codes a pane. Each built-in
            addon declares what it contributes — panes, collections, actions, events and config —
            and third-party addons plug in the exact same way.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <Link href="/docs/server/panes" className={cn(buttonVariants(), 'max-sm:text-sm')}>
              Read the reference
            </Link>
            <Link
              href="/docs/server/panes"
              className={cn(buttonVariants({ variant: 'secondary' }), 'max-sm:text-sm')}
            >
              Addon API
            </Link>
          </div>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <FeatureCard
            image={<FeatureImage label="Terminal" />}
            icon={<Terminal className="size-6" />}
            title="Terminal"
          >
            <FeatureList
              items={[
                'Full PTY terminal with configurable scrollback, persisted and autosaved across reconnects.',
                'Shell integration for zsh / bash / fish — live CWD, dynamic titles, command exit codes.',
                'Launch mode runs a command straight into its own pane.',
              ]}
            />
          </FeatureCard>

          <FeatureCard
            image={<FeatureImage label="Coding agents" />}
            icon={<Bot className="size-6" />}
            title="Coding-agent detection"
            flip
          >
            <FeatureList
              items={[
                'Headlessly detects 21 coding agents running inside any terminal — no wrapper required.',
                'Reads live state — working / idle / blocked / error — from output, TUI screen and title spinners.',
                'Agents land in a live Agents collection plus a clickable status-bar list.',
              ]}
            />
          </FeatureCard>

          <FeatureCard
            image={<FeatureImage label="Version control" />}
            icon={<GitBranch className="size-6" />}
            title="Version Control"
          >
            <FeatureList
              items={[
                'Full git workflow — status, staging, discard, commit, log and per-file diffs.',
                'Branches and stashes — create, checkout, delete, pop, drop.',
                'GitHub integration — PRs, issues, reviews, and checking out a PR into a local branch.',
              ]}
            />
          </FeatureCard>

          <FeatureCard
            image={<FeatureImage label="Explorer" />}
            icon={<FolderTree className="size-6" />}
            title="Explorer"
            flip
          >
            <FeatureList
              items={[
                'Local file browsing with inline code and image viewers.',
                'SFTP connections — browse and edit remote files over SSH.',
                'S3 connections — read, write, delete, rename and create directories in any bucket.',
              ]}
            />
          </FeatureCard>

          <FeatureCard
            image={<FeatureImage label="Notes" />}
            icon={<FileText className="size-6" />}
            title="Notes"
          >
            <FeatureList
              items={[
                'Minimal Markdown notes stored in the database, with Vim editing.',
                'Organized into a Notes collection.',
                'An open-note picker surfaces every saved note in the command palette and status bar.',
              ]}
            />
          </FeatureCard>

          <FeatureCard
            image={<FeatureImage label="Stats" />}
            icon={<Gauge className="size-6" />}
            title="Stats &amp; system status"
            flip
          >
            <FeatureList
              items={[
                'Live system resource monitoring pane.',
                'Process management from the same pane.',
                'Status-bar items for current directory, server time and date.',
              ]}
            />
          </FeatureCard>
        </div>

        <SectionTitle>Extend it your way</SectionTitle>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <FeatureCard
            image={<FeatureImage label="Addons" />}
            icon={<Puzzle className="size-6" />}
            title="Server-side addons"
          >
            <FeatureList
              items={[
                'Install from a local manifest path or GitHub releases, with optional version pin.',
                'Declare panes, collections, actions, events and config fields in a manifest.',
                'Settings apply live without restarts; addons react to app events like cwd_changed and pane_*.',
              ]}
            />
          </FeatureCard>

          <FeatureCard
            image={<FeatureImage label="Extensions" />}
            icon={<Server className="size-6" />}
            title="Client-side extensions"
            flip
          >
            <FeatureList
              items={[
                'JavaScript pane bundles (plus optional CSS) declared in an extension-manifest.toml.',
                'Install from npm (via esm.sh) or GitHub.',
                'Served by the server so every client gets them without local setup.',
              ]}
            />
          </FeatureCard>
        </div>
      </div>
    </main>
  );
}
