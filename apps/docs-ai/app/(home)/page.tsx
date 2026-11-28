import Image from 'next/image';
import { cn } from '@/lib/cn';
import Link from 'next/link';
import { headingVariants, cardVariants, SectionTitle, FeatureCard, FeatureList, FeatureImage } from './landing';
import {
  Activity,
  Bell,
  Bookmark,
  Boxes,
  Command,
  Database,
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
  Users,
  Zap,
} from 'lucide-react';
import { ServerCodeBlock } from 'fumadocs-ui/components/codeblock.rsc';
import {
  Hero,
  CreateAppAnimation,
  Writing,
} from '@/app/(home)/page.client';

export default function Page() {
  return (
    <main className="text-landing-foreground pb-6 dark:text-landing-foreground-dark md:pb-12">
      <Hero />
      <div className="grid grid-cols-1 p-2 md:p-0  mx-auto w-full max-w-350 gap-4">
        <p className="text-lg tracking-tight my-4 leading-snug font-light col-span-full md:text-3xl xl:text-2xl">
          Zem is a <span className="text-brand font-medium">remote</span> workspace managment system
          for <span className="text-brand font-medium">Developers</span>, nerds and anyone who wants to
          have a configurable, extendable place to work.
        </p>
        <div className="relative p-4 rounded-2xl col-span-full z-2 overflow-hidden md:px-8">
          <div
            className="absolute bg-blue-600 inset-0 size-full object-top object-cover -z-1"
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

        <SectionTitle>Workspaces, sessions, tabs &amp; panes</SectionTitle>
        <FeatureCard
          image={<FeatureImage label="Workspace model" />}
          icon={<Boxes className="size-6" />}
          title="The workspace model"
        >
          <p>
            Everything lives in a clean hierarchy: <b>workspaces → sessions → tabs → panes</b>.
          </p>
          <FeatureList
            items={[
              'Workspaces — multi-user shared environments with a base directory, focus tracking and lock/unlock. Cloneable end-to-end.',
              'Sessions — working directories with auto-resolved CWD, icons, pinning and per-session environments.',
              'Tabs — named, pinned layouts within a session, each with its own layout engine.',
              'Panes — the unit of work: terminal, explorer, version control, notes, stats and any extension-registered kind.',
            ]}
          />
        </FeatureCard>
        <FeatureCard
          image={<FeatureImage label="Tiling layout" />}
          icon={<SplitSquareHorizontal className="size-6" />}
          title="Tiling layout engine"
          flip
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
          flip
        >
          <FeatureList
            items={[
              'Watches the focused session directory and reacts to meaningful git state changes (commits, stashes, branch switches).',
              'Ignores noise — node_modules, target, .next, caches.',
              'Debounces write storms into a single file_changed event.',
              'Watchers start and stop with presence, shared across workspaces on the same directory.',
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
              'Per-session environments — development, staging and more, switchable per session.',
              'Server-side variable resolution in task commands: [[KEY]], [[SESSION_NAME]], [[CWD]].',
            ]}
          />
        </FeatureCard>
        <FeatureCard image={<FeatureImage label="Collections" />} icon={<Layers className="size-6" />} title="Collections" flip>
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
              'Save any workspace, session, tab or pane selection as a shareable TOML preset.',
              'Reload it anywhere — panes, layout, environments, variables and tasks included.',
            ]}
          />
        </FeatureCard>
        <FeatureCard
          image={<FeatureImage label="Status bar" />}
          icon={<LayoutGrid className="size-6" />}
          title="Status bar & command palette"
          flip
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
              'Identity from the connection: no credential locally, Tailscale for the tailnet, revocable tokens elsewhere.',
            ]}
          />
        </FeatureCard>
        <FeatureCard image={<FeatureImage label="Admin" />} icon={<ShieldCheck className="size-6" />} title="Admin" flip>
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
          flip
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
          flip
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
              code={`# local: the connection is the credential
curl http://127.0.0.1:50051/api/session

# remote: a token from a pairing code
curl -H "Authorization: Bearer zem_…" \\
  https://host.tailnet.ts.net/api/session`}
              lang="bash"
            />
            <div className="max-lg:row-start-1">
              <h3 className={cn(headingVariants({ variant: 'h3', className: 'my-4' }))}>
                A real server, not a wrapper.
              </h3>
              <p>
                All state and logic lives server-side in Rust: workspaces, sessions, panes, tasks,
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

# client-side panes are loaded by the web client from ~/.zem/extensions`}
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
                  'Extensions: client-side panes loaded by the web client',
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
zem workspace focus --id 1 --session my-app --pane 3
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
