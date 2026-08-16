import Image from 'next/image';
import { cn } from '@/lib/cn';
import Link from 'next/link';
import { cva } from 'class-variance-authority';
import type { ReactNode } from 'react';
import {
  Activity,
  Bell,
  Bookmark,
  Bot,
  Boxes,
  Command,
  Database,
  FileText,
  FolderTree,
  Gauge,
  GitBranch,
  ImageIcon,
  Layers,
  LayoutGrid,
  ListChecks,
  Lock,
  Network,
  Puzzle,
  Radio,
  Server,
  ShieldCheck,
  SplitSquareHorizontal,
  Terminal,
  Users,
  Zap,
} from 'lucide-react';
import { ServerCodeBlock } from 'fumadocs-ui/components/codeblock.rsc';
import {
  Hero,
  CreateAppAnimation,
  Writing,
} from '@/app/(home)/page.client';
import CLIImage from './ascii-landscape.png';

const headingVariants = cva('font-medium tracking-tight', {
  variants: {
    variant: {
      h2: 'text-3xl lg:text-4xl',
      h3: 'text-xl lg:text-2xl',
    },
  },
});

const buttonVariants = cva(
  'inline-flex justify-center px-6 py-1.5 rounded-2xl  tracking-tight transition-colors',
  {
    variants: {
      variant: {
        primary: 'bg-brand text-brand-foreground hover:bg-brand-200',
        secondary: 'bg-fd-secondary text-fd-secondary-foreground hover:bg-fd-accent',
      },
    },
    defaultVariants: {
      variant: 'primary',
    },
  },
);

const cardVariants = cva('rounded-2xl text-sm p-6 bg-origin-border shadow-lg', {
  variants: {
    variant: {
      secondary: 'bg-brand-secondary text-brand-secondary-foreground',
      default: 'border bg-fd-card',
    },
  },
  defaultVariants: {
    variant: 'default',
  },
});

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2
      className={cn(
        headingVariants({
          variant: 'h2',
          className: 'mt-8 text-brand text-center mb-4 col-span-full',
        }),
      )}
    >
      {children}
    </h2>
  );
}

function FeatureList({ items }: { items: string[] }) {
  return (
    <ul className="text-xs list-disc list-inside space-y-1.5">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

function FeatureCard({
  icon,
  title,
  children,
  variant,
  image,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  variant?: 'default' | 'secondary';
  /** Screenshot slot — replace the placeholder with a real feature image. */
  image?: ReactNode;
}) {
  return (
    <div className={cn(cardVariants({ variant, className: 'flex flex-col' }))}>
      {image}
      <div className="text-brand mb-4">{icon}</div>
      <h3 className={cn(headingVariants({ variant: 'h3', className: 'mb-6' }))}>{title}</h3>
      <div className="flex flex-col gap-2">{children}</div>
    </div>
  );
}

/**
 * Placeholder frame for a feature screenshot. Swap the dashed box for a real
 * `<Image src={...} />` when the artwork is ready — keep the same aspect ratio.
 */
function FeatureImage({ label }: { label: string }) {
  return (
    <div
      aria-hidden
      className="relative mb-6 flex aspect-[16/10] items-center justify-center overflow-hidden rounded-xl border border-dashed border-fd-border bg-fd-secondary/40"
    >
      <div className="flex flex-col items-center gap-1.5 text-fd-muted-foreground">
        <ImageIcon className="size-5" />
        <p className="text-xs font-medium tracking-wide uppercase">{label}</p>
        <p className="text-[10px] text-fd-muted-foreground/70">screenshot placeholder</p>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <main className="text-landing-foreground pb-6 dark:text-landing-foreground-dark md:pb-12">
      <Hero />
      <div className="grid grid-cols-1 p-2 md:p-0  mx-auto w-full max-w-[1400px]  lg:grid-cols-2">
        <p className="text-lg tracking-tight m-4 leading-snug font-light col-span-full md:text-3xl xl:text-2xl">
          Zem is a <span className="text-brand font-medium">remote</span> workspace managment system
          for <span className="text-brand font-medium">Developers</span>, nerds and anyone who wants to
          have a configurable, extendable place to work.
        </p>
        <div className="relative p-4 rounded-2xl col-span-full z-2 overflow-hidden md:px-8">
          <Image
            src={CLIImage}
            alt=""
            className="absolute inset-0 size-full object-top object-cover -z-1"
          />
          <div className="mx-auto w-full max-w-[800px] p-2 bg-fd-card text-fd-card-foreground border rounded-2xl shadow-lg">
            <div className="flex flex-row gap-2">
              <ServerCodeBlock
                code="curl -fsSL https://zem.sh/install.sh | sh"
                lang="bash"
                codeblock={{
                  className: 'bg-fd-secondary flex-1',
                }}
              />
            </div>
            <div className="relative">
              <CreateAppAnimation className="p-2 text-fd-secondary-foreground/80" />
            </div>
          </div>
        </div>

        <HeadlessByDesign />

        <SectionTitle>Workspaces, projects, tabs &amp; panes</SectionTitle>
        <FeatureCard
          image={<FeatureImage label="Workspace model" />}
          icon={<Boxes className="size-6" />}
          title="The workspace model"
        >
          <p>
            Everything lives in a clean hierarchy: <b>workspaces → projects → tabs → panes</b>.
          </p>
          <FeatureList
            items={[
              'Workspaces — multi-user shared environments with a base directory, focus tracking and lock/unlock. Cloneable end-to-end.',
              'Projects — working directories with auto-resolved CWD, icons, pinning and per-project environments.',
              'Tabs — named, pinned layouts within a project, each with its own layout engine.',
              'Panes — the unit of work: terminal, explorer, version control, notes, stats and any extension-registered kind.',
            ]}
          />
        </FeatureCard>
        <FeatureCard
          image={<FeatureImage label="Tiling layout" />}
          icon={<SplitSquareHorizontal className="size-6" />}
          title="Tiling layout engine"
        >
          <p>A real server-side layout engine with columns and rows.</p>
          <FeatureList
            items={[
              'Create panes, split columns, resize panes and columns.',
              'Move panes in any direction or drag-and-drop them between zones.',
              'Smart focus — focusing a pane clears its "done" state; closing a focused pane refocuses the nearest neighbor.',
              'Every mutation is broadcast live to all connected clients.',
            ]}
          />
        </FeatureCard>

        <SectionTitle>Real-time everything</SectionTitle>
        <FeatureCard
          image={<FeatureImage label="Event stream" />}
          icon={<Radio className="size-6" />}
          title="Event stream & presence"
        >
          <FeatureList
            items={[
              'WebSocket event stream pushes every mutation — panes, focus, layout, collections, notifications — live to connected clients, workspace-scoped.',
              'Presence shows who is online in each workspace.',
              'PTY output travels as raw binary WebSocket frames — no JSON serialization overhead, so terminal input stays low-latency.',
              'Tasks stream live output, exit codes and cancellation over WebSocket.',
            ]}
          />
        </FeatureCard>
        <FeatureCard
          image={<FeatureImage label="File watcher" />}
          icon={<Activity className="size-6" />}
          title="Server-side file watcher"
        >
          <FeatureList
            items={[
              'Watches the focused project directory and reacts to meaningful git state changes (commits, stashes, branch switches).',
              'Ignores noise — node_modules, target, .next, caches.',
              'Debounces write storms into a single file_changed event.',
              'Watchers start and stop with presence, shared across workspaces on the same directory.',
            ]}
          />
        </FeatureCard>

        <SectionTitle>Built-in panes &amp; addons</SectionTitle>
        <FeatureCard image={<FeatureImage label="Terminal" />} icon={<Terminal className="size-6" />} title="Terminal">
          <FeatureList
            items={[
              'Full PTY terminal with configurable scrollback, persisted and autosaved to the database across reconnects and restarts.',
              'Shell integration for zsh / bash / fish — live CWD tracking, dynamic pane titles, command start/end detection and exit codes.',
              'Command completion notifications with configurable threshold.',
              'Launch mode runs a command directly in its own pane.',
            ]}
          />
        </FeatureCard>
        <FeatureCard
          image={<FeatureImage label="Coding agents" />}
          icon={<Bot className="size-6" />}
          title="Coding-agent detection"
        >
          <FeatureList
            items={[
              'Headlessly detects 21 coding agents running inside any terminal pane — no wrapper or plugin required.',
              'Pi, Claude Code, Codex, Gemini, Cursor, Devin, OpenCode, GitHub Copilot and more.',
              'Reads live agent state — working / idle / blocked on a permission prompt / error — from output, TUI screen and title spinners.',
              'Agents land in a live Agents collection plus a clickable status-bar list; agent errors surface as notifications.',
            ]}
          />
        </FeatureCard>
        <FeatureCard image={<FeatureImage label="Explorer" />} icon={<FolderTree className="size-6" />} title="Explorer">
          <FeatureList
            items={[
              'Local file browsing with inline code and image viewers.',
              'SFTP connections — browse and edit remote files over SSH.',
              'S3 connections — read, write, delete, rename and create directories in any S3-compatible bucket.',
              'Path-access validation on the server.',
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
              'Full git workflow — status, staging, discard, commit, log, per-file diffs.',
              'Branches and stashes — create, checkout, delete, pop, drop.',
              'Inline conflict resolution.',
              'GitHub integration — PRs, issues, reviews, create / merge / update PRs, and checkout a PR into a local branch.',
            ]}
          />
        </FeatureCard>
        <FeatureCard image={<FeatureImage label="Notes" />} icon={<FileText className="size-6" />} title="Notes">
          <FeatureList
            items={[
              'Minimal Markdown notes stored in the database, with Vim editing.',
              'Organized into a Notes collection; an Open note picker surfaces every saved note in the command palette and status bar.',
            ]}
          />
        </FeatureCard>
        <FeatureCard
          image={<FeatureImage label="Stats" />}
          icon={<Gauge className="size-6" />}
          title="Stats & system status"
        >
          <FeatureList
            items={[
              'Live system resource monitoring pane.',
              'Status bar items for the current directory, server time (12/24h) and date, auto-refreshing.',
            ]}
          />
        </FeatureCard>

        <SectionTitle>Tasks, collections &amp; presets</SectionTitle>
        <FeatureCard
          image={<FeatureImage label="Tasks" />}
          icon={<ListChecks className="size-6" />}
          title="Tasks, environments & variables"
        >
          <FeatureList
            items={[
              'Named tasks with descriptions, dependencies, per-task allowed runners, output history and cancellation.',
              'Per-project environments — development, staging and more, switchable per project.',
              'Server-side variable resolution in task commands: [[KEY]], [[PROJECT_NAME]], [[CWD]].',
            ]}
          />
        </FeatureCard>
        <FeatureCard image={<FeatureImage label="Collections" />} icon={<Layers className="size-6" />} title="Collections">
          <FeatureList
            items={[
              'Panes are automatically grouped — agents into Agents, explorer panes into Explorer, notes into Notes.',
              'User collections with rule-based membership (kind, CWD, name, status, extra), priorities and workspace scoping.',
              'Membership is resolved server-side on every read, so groups always reflect current state.',
            ]}
          />
        </FeatureCard>
        <FeatureCard image={<FeatureImage label="Presets" />} icon={<Bookmark className="size-6" />} title="Presets">
          <FeatureList
            items={[
              'Save any workspace, project, tab or pane selection as a shareable TOML preset.',
              'Reload it anywhere — panes, layout, environments, variables and tasks included.',
            ]}
          />
        </FeatureCard>
        <FeatureCard
          image={<FeatureImage label="Status bar" />}
          icon={<LayoutGrid className="size-6" />}
          title="Status bar & command palette"
        >
          <FeatureList
            items={[
              'Addons declare actions that land in the status bar and command palette with icons, colors, dropdowns and live badges.',
              'Place actions globally or per workspace — reorderable, hidden until placed.',
            ]}
          />
        </FeatureCard>

        <SectionTitle>Multi-user, admin &amp; notifications</SectionTitle>
        <FeatureCard
          image={<FeatureImage label="Multi-user" />}
          icon={<Users className="size-6" />}
          title="Multi-user & permissions"
        >
          <FeatureList
            items={[
              'Server roles: admin / user / read_only.',
              'Workspace membership roles: owner / editor / viewer, with per-endpoint enforcement.',
              'Auth via X-User-UUID header for REST and one-time WebSocket tokens for streaming.',
            ]}
          />
        </FeatureCard>
        <FeatureCard image={<FeatureImage label="Admin" />} icon={<ShieldCheck className="size-6" />} title="Admin">
          <FeatureList
            items={[
              'User management.',
              'Live log streaming over WebSocket with runtime log-level switching.',
              'Server info, base-directory config, database inspection, one-click backup and stale-data cleanup.',
            ]}
          />
        </FeatureCard>
        <FeatureCard image={<FeatureImage label="Notifications" />} icon={<Bell className="size-6" />} title="Notifications">
          <FeatureList
            items={[
              'Server-pushed notifications with title, body, level and source.',
              'Scoped globally, per workspace or per user, with read state and silent mode.',
              'Delivered live over the event stream.',
            ]}
          />
        </FeatureCard>
        <FeatureCard
          image={<FeatureImage label="Security" />}
          icon={<Lock className="size-6" />}
          title="Security by default"
        >
          <FeatureList
            items={[
              'HSTS, X-Content-Type-Options, frame denial and a strict content-security policy.',
              'OpenAPI-documented REST + WebSocket API.',
              'One-time WebSocket tokens scoped to the resources they access.',
            ]}
          />
        </FeatureCard>

        <SectionTitle>Extensible to the core</SectionTitle>
        <FeatureCard
          image={<FeatureImage label="Addons" />}
          icon={<Puzzle className="size-6" />}
          title="Addons & extensions"
        >
          <FeatureList
            items={[
              'Server-side addons install from a local path or GitHub releases — panes, collections, actions, events and config fields declared in a manifest.',
              'Client-side extensions install from npm or GitHub as pane bundles served by the server.',
              'Settings apply live without restarts; addons react to app events like cwd_changed, file_changed and pane_* updates.',
            ]}
          />
        </FeatureCard>
        <FeatureCard
          image={<FeatureImage label="CLI" />}
          icon={<Command className="size-6" />}
          title="Headless CLI"
        >
          <p>The same feature set from your terminal:</p>
          <ServerCodeBlock
            code={`zem server start
zem connection add -n prod -a 203.0.113.5:50051 -u <uuid>
zem workspace create my-app
zem workspace ls
zem addon install owner/repo`}
            lang="bash"
          />
        </FeatureCard>

        <Multiplayer />

        <Footer />
      </div>
    </main>
  );
}

function HeadlessByDesign() {
  return (
    <Writing
      tabs={{
        clients: (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            <ServerCodeBlock
              code={`# one headless server, every client
zem server start
zem workspace create my-app
zem workspace ls
zem addon install owner/repo`}
              lang="bash"
            />
            <div className="max-lg:row-start-1">
              <h3 className={cn(headingVariants({ variant: 'h3', className: 'my-4' }))}>
                One server. Any client.
              </h3>
              <p>
                The desktop app, the web client and the CLI all talk to the same headless server —
                every feature is available from any interface.
              </p>
              <FeatureList
                items={[
                  'Desktop app (Tauri)',
                  'Web client',
                  'Headless CLI with --json output for scripting',
                  'REST + WebSocket API, documented with OpenAPI',
                ]}
              />
            </div>
          </div>
        ),
        server: (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            <ServerCodeBlock
              code={`curl -H "X-User-UUID: <uuid>" \\
  http://127.0.0.1:50051/api/workspace

# stream live events with a one-time ws token
wscat -c "ws://127.0.0.1:50051/ws/events?token=<ws-token>"`}
              lang="bash"
            />
            <div className="max-lg:row-start-1">
              <h3 className={cn(headingVariants({ variant: 'h3', className: 'my-4' }))}>
                A real server, not a wrapper.
              </h3>
              <p>
                All state and logic lives server-side in Rust: workspaces, projects, panes, tasks,
                environments, addons — exposed through a clean API any client can connect to.
              </p>
              <FeatureList
                items={[
                  'REST + WebSocket API with OpenAPI docs',
                  'One-time WebSocket tokens for streaming endpoints',
                  'Live event stream, presence and file watching',
                  'Server-side permission enforcement for every resource',
                ]}
              />
            </div>
          </div>
        ),
        addons: (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            <ServerCodeBlock
              code={`# server-side addons from GitHub or a local path
zem addon install owner/repo
zem addon install ./path/to/manifest.toml

# client-side panes from npm (via esm.sh) or GitHub
POST /api/extension/install {"source": "npm:my-pane"}`}
              lang="bash"
            />
            <div className="max-lg:row-start-1">
              <h3 className={cn(headingVariants({ variant: 'h3', className: 'my-4' }))}>
                Extend everything.
              </h3>
              <p>
                Addons declare panes, collections, actions, events and config fields in a manifest.
                Install them from GitHub releases or a local path, update them, uninstall them.
              </p>
              <FeatureList
                items={[
                  'Addons: install from GitHub or local path',
                  'Extensions: client-side panes from npm or GitHub',
                  'Declare panes, collections, actions, events and config',
                  'Settings apply live — no restarts',
                ]}
              />
            </div>
          </div>
        ),
      }}
    />
  );
}

function Multiplayer() {
  return (
    <>
      <SectionTitle>Built for teams</SectionTitle>
      <div className={cn(cardVariants({ variant: 'secondary', className: 'col-span-full' }))}>
        <div className="flex flex-row items-center gap-3 mb-4">
          <Network className="text-brand" />
          <h3 className={cn(headingVariants({ variant: 'h3' }))}>Share a workspace, not a screen.</h3>
        </div>
        <p className="mb-6">
          Invite teammates as owner, editor or viewer. Everyone sees the same panes, layout and
          terminal output in real time — with presence, live focus tracking and a server-side file
          watcher keeping every client in sync.
        </p>
        <ServerCodeBlock
          code={`zem workspace user add --id 1 --user <uuid> --role editor
zem workspace focus --id 1 --project my-app --pane 3
zem workspace ls`}
          lang="bash"
        />
      </div>
      <div className={cn(cardVariants({ className: 'col-span-full' }))}>
        <div className="flex flex-row items-center gap-3 mb-4">
          <Zap className="text-brand" />
          <h3 className={cn(headingVariants({ variant: 'h3' }))}>One install, everything built-in.</h3>
        </div>
        <p className="mb-4">
          Terminal, explorer (local / SFTP / S3), version control with GitHub, notes, stats, tasks
          with environments and variables, notifications, admin tools and presets — plus the
          headless coding-agent detection watching every pane.
        </p>
        <div className="flex flex-row gap-2 flex-wrap items-center text-xs text-fd-muted-foreground">
          <Server className="size-4" />
          <span>Rust server</span>
          <Database className="size-4" />
          <span>SQLite state</span>
          <Command className="size-4" />
          <span>OpenAPI-documented API</span>
        </div>
      </div>
    </>
  );
}

function Footer() {
  return (
    <h2
      className={cn(
        headingVariants({
          variant: 'h2',
          className: 'mt-8 text-brand text-center mb-4 col-span-full',
        }),
      )}
    >
      Zem — your workspace, everywhere.
    </h2>
  );
}
