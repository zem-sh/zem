import Link from 'fumadocs-core/link';
import Image from 'next/image';
import ExplorerImage from './explorer.jpg';
import NoteImage from './note.jpg';
import VersionControlImage from './version-control.jpg';
import TerminalImage from './terminal.jpg';
import StatsImage from './stats.jpg';
import GeneralImage from './general.jpg';
import {
  ArrowRight,
  Bookmark,
  FileText,
  FolderTree,
  Gauge,
  GitBranch,
  Layers,
  ListChecks,
  MousePointerClick,
  Server,
  SplitSquareHorizontal,
  Terminal,
  Variable,
} from 'lucide-react';
import { ServerCodeBlock } from 'fumadocs-ui/components/codeblock.rsc';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { Feature, iconSize, MiniFeature, SectionHeader, Spotlight } from './landing';
import { Hero, Writing } from '@/app/(home)/page.client';
import { InstallCommand } from '@/app/(home)/install-command';

export default function Page() {
  return (
    <main className="text-landing-foreground pb-32 dark:text-landing-foreground-dark">
      <Hero install={<InstallCommand />} />

      <div className="mx-auto w-full max-w-6xl px-4">
        <TheIdea />
        <OneServerAnyClient />
        <BringYourOwn />
        <BasePanes />
        <ClosingCta />
      </div>
    </main>
  );
}

/** Code sample with the block's default vertical margin removed, so grid columns stay centred. */
function Code({ lang, code }: { lang: string; code: string }) {
  return (
    <ServerCodeBlock
      lang={lang}
      code={code}
      codeblock={{ className: 'my-0 max-w-full border-0 shadow-none' }}
    />
  );
}

function TheIdea() {
  return (
    <section className="mt-20">
      <div className="mx-auto max-w-3xl text-center">
        <p className="text-xs font-medium uppercase tracking-wider text-fd-muted-foreground">
          The idea
        </p>
        <h2 className="mt-2 text-3xl leading-tight font-medium tracking-tight text-brand sm:text-4xl lg:text-5xl">
          What Zem actually does
        </h2>
        <p className="mx-auto mt-4 max-w-2xl text-fd-muted-foreground md:text-lg">
          Zem doesn&apos;t know what a <span className="text-brand">terminal</span> is, or a coding
          agent, or a git branch. All of that comes from addons. The server handles sessions, layout,
          tasks, environments and the API, and it will run any addon you give it.
        </p>
      </div>

      <div className="mt-10 flex flex-col gap-4 md:flex-row md:items-stretch">
        <div className="min-w-0 flex-1 rounded-2xl bg-fd-card p-6">
          <h3 className="text-lg font-medium tracking-tight">What Zem knows</h3>
          <p className="mt-1 text-sm text-fd-muted-foreground">In the binary, server-side, in Rust.</p>
          <ul className="mt-4 space-y-2 text-sm text-fd-muted-foreground">
            {[
              'Sessions, tabs and panes. Each one can be cloned.',
              'The tiling layout, kept on the server so two clients never disagree about it',
              'Tasks, environments and variables, with variables filled in before a command runs',
              'Actions, collections, presets, notifications',
              'Who you are, worked out from the connection. Three roles. An OpenAPI spec built from the handlers.',
            ].map((item) => (
              <li key={item} className="flex gap-2">
                <span className="mt-2 size-1 shrink-0 rounded-full bg-fd-muted-foreground/60" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div
          aria-hidden
          className="flex shrink-0 items-center justify-center text-fd-muted-foreground"
        >
          <ArrowRight className="size-5 rotate-90 md:rotate-0" />
        </div>

        <div className="min-w-0 flex-1 rounded-2xl bg-fd-card p-6">
          <h3 className="text-lg font-medium tracking-tight">What you bring</h3>
          <p className="mt-1 text-sm text-fd-muted-foreground">
            Addons and client extensions. The core ones ship; yours install the same way.
          </p>
          <ul className="mt-4 space-y-2 text-sm text-fd-muted-foreground">
            {[
              'The terminal, explorer, version control, notes and stats, all from one addon',
              'Agent detection, which lives in the terminal addon',
              'A pane of your own, or a status-bar status, or an event handler',
              'The UI for it, as a small JS bundle',
            ].map((item) => (
              <li key={item} className="flex gap-2">
                <span className="mt-2 size-1 shrink-0 rounded-full bg-fd-muted-foreground/60" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-12 space-y-12 lg:mt-16 lg:space-y-16">
        <Spotlight
          icon={<ListChecks className="size-5" />}
          title="Tasks"
          description="A named command that belongs to a session. Start it from the app, the CLI or the API; the output comes back the same way in all three."
          items={[
            'Output streams over a WebSocket and ends with the exit code. One more frame cancels the run.',
            'You can restrict who may run it. The last 50 runs are kept.',
            'Eight can run at once, server-wide, and one task never runs twice at the same time.',
            'Schedules: once at a given time, or repeating anywhere from a minute to a year apart.',
          ]}
          media={
            <Code
              lang="bash"
              code={`# SID comes from: zem session ls -j
zem session task add -p $SID build "cargo build"
zem session task run -p $SID build

# every run, with its output and exit code
zem session task runs -p $SID build`}
            />
          }
        />

        <Spotlight
          flip
          icon={<Variable className="size-5" />}
          title="Environments and variables"
          description="A session can hold several environments, one of them active. Tasks run against the active one, and the server fills in variables before the command starts."
          items={[
            'Put [[KEY]] in a command and the server replaces it. [[SESSION_NAME]] and [[CWD]] work too.',
            'A variable can belong to one environment, so staging and production keep separate values.',
            '[[CWD]] resolves to the session’s working directory, falling back to its temporary one.',
            'You can resolve a command without running it, to see what would actually execute.',
          ]}
          media={
            <Code
              lang="bash"
              code={`# one environment is active at a time
zem session environment create $SID staging

# variables resolve server-side, per environment
zem session variable set $SID DATABASE_URL postgres://localhost/db -e staging
zem session task add -p $SID migrate "migrate [[DATABASE_URL]]"`}
            />
          }
        />

        <Spotlight
          icon={<MousePointerClick className="size-5" />}
          title="Statuses"
          description="The status items your addon puts in the status bar or the command palette. Each one has an icon, a title and a view the addon can redraw."
          items={[
            'A view is built from typed elements: text, colored labels, a dropdown. Add a click or select handler if it should do something.',
            'You choose where they sit and in what order. A new status stays hidden until you place it.',
            'A read_only status needs no write permission. The others ask for it.',
            'Clicking one can open a pane, or focus it.',
          ]}
          media={
            <Code
              lang="toml"
              code={`[[status]]
id         = "deploy"
title      = "Deploy"
icon       = "nerd:rocket"
location   = "statusbar-right"
executable = true`}
            />
          }
        />
      </div>

      <div className="mt-12 grid gap-4 md:grid-cols-2 lg:mt-16 lg:grid-cols-3">
        <Feature
          icon={<Bookmark className="size-5" />}
          title="Presets"
          description="Save a session, a tab or a selection of panes as a TOML file. A session preset carries the layout, environments, variables and tasks with it."
          items={[
            'Export it, then import it on another machine.',
            'Loading a preset creates a new session.',
            'Loading rejects any pane whose addon is not installed there, so both sides need the same addons.',
          ]}
        />
        <Feature
          icon={<Layers className="size-5" />}
          title="Collections"
          description="Collections group panes, and they are server-wide. Membership is worked out on every read, so a group is never stale."
          items={[
            'A pane gets in through the addon’s default, through your own rules, or by being pinned.',
            'A rule matches on kind, working directory, name, status, or a path into the pane’s extra JSON.',
            'An addon can move a pane to another collection while it runs.',
          ]}
        />
        <Feature
          icon={<SplitSquareHorizontal className="size-5" />}
          title="Sessions, tabs and panes"
          description="A session has a working directory, a tab holds a layout, and a pane is a box an addon draws in. Any of the three can be cloned."
          items={[
            'Columns, rows, sizes and focus are stored on the server, so clients do not have to guess.',
            'Every change goes out on one event stream, and presence tells you who is connected.',
            'Focus is shared: focus a session and the other clients follow.',
          ]}
        />
      </div>
    </section>
  );
}

const SDK_EXAMPLE = `use serde_json::json;
use zem_addon_sdk::{init, Status, StatusExecuteResponse, Addon, Pane};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addon = Addon::new()
        .id("com.example.hello")
        .name("hello")
        .version("1.0.0")
        .pane(Pane::new("hello").query("context", |req, _ctx| {
            let cwd = req.cwd.to_string();
            async move { Ok(json!({ "cwd": cwd })) }
        }))
        .status(
            Status::new("hello_open")
                .read_only()
                .title("Open hello pane")
                .on_execute(|_req, _ctx| async move {
                    Ok(StatusExecuteResponse::open_pane("hello"))
                }),
        );

    init(addon).await
}`;

function BringYourOwn() {
  return (
    <section className="mt-20">
      <SectionHeader
        eyebrow="Extend"
        title="Write an addon"
        description="An addon is a folder with a manifest and an executable next to it. The server starts it, talks to it over a socket, and renders whatever the manifest declares."
      />

      <div className="mt-10 grid gap-6 lg:grid-cols-2 lg:items-center lg:gap-8">
        <div className="min-w-0">
          <ul className="space-y-2 text-sm text-fd-muted-foreground">
            {[
              'The manifest declares panes, collections, statuses, events and settings. Unknown keys are rejected, so a typo stops the install.',
              'The Rust SDK takes care of the socket and the protocol: cargo add zem-addon-sdk.',
              'A pane’s UI is a JS bundle, so it needs no binary.',
              'Install from a GitHub release or a local folder. Update, reload and uninstall from the CLI.',
              'Changing a setting reaches the process while it runs, without a restart.',
            ].map((item) => (
              <li key={item} className="flex gap-2">
                <span className="mt-2 size-1 shrink-0 rounded-full bg-fd-muted-foreground/60" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-row flex-wrap gap-3">
            <Link href="/docs/server/panes/addons" className={cn(buttonVariants())}>
              Build an addon
            </Link>
            <Link
              href="/docs/server/panes/addons#client-bundles"
              className={cn(buttonVariants({ variant: 'secondary' }))}
            >
              Build an extension
            </Link>
            <Link
              href="https://github.com/zem-sh/base"
              className={cn(buttonVariants({ variant: 'outline' }))}
            >
              Read the core addon
            </Link>
          </div>
        </div>
        <div className="min-w-0">
          <Code lang="rust" code={SDK_EXAMPLE} />
        </div>
      </div>
    </section>
  );
}

function OneServerAnyClient() {
  return (
    <Writing
      eyebrow="Headless"
      title="One server. Any client."
      description="Start the server once. The browser, the desktop app and the CLI all use the same API, so nothing is only available in one of them."
      tabs={{
        clients: (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            <Code
              lang="bash"
              code={`# start the server once
zem server start

# then work from any client
zem session create my-app --cwd ~/code/my-app
zem session ls -j`}
            />
            <div className="max-lg:row-start-1">
              <h3 className="text-xl font-medium tracking-tight lg:text-2xl">
                Three front ends, one server.
              </h3>
              <p className="mt-2 text-fd-muted-foreground">
                A session you open on your laptop is the same session you attach to from a browser.
                Nothing is kept in a client.
              </p>
              <ul className="mt-4 space-y-2 text-sm text-fd-muted-foreground">
                {[
                  'Browser: nothing to install',
                  'Desktop app: the same client in a native window',
                  'CLI: the same commands, with -j for scripts',
                  'REST and WebSocket API, with an OpenAPI spec',
                ].map((item) => (
                  <li key={item} className="flex gap-2">
                    <span className="mt-2 size-1 shrink-0 rounded-full bg-fd-muted-foreground/60" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ),
        server: (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            <Code
              lang="bash"
              code={`# everything is state on the server
curl http://127.0.0.1:50051/api/session

# the spec it generates from its own handlers
curl http://127.0.0.1:50051/api-docs/openapi.json`}
            />
            <div className="max-lg:row-start-1">
              <h3 className="text-xl font-medium tracking-tight lg:text-2xl">
                The state lives on the server.
              </h3>
              <p className="mt-2 text-fd-muted-foreground">
                Sessions, tabs, panes, layout, tasks, environments and addons are all held in the
                Rust process. Clients read and write through the API.
              </p>
              <ul className="mt-4 space-y-2 text-sm text-fd-muted-foreground">
                {[
                  'REST and WebSocket API, with a generated OpenAPI spec',
                  'One-time tokens for the streaming endpoints',
                  'A live event stream, presence and file watching',
                  'Identity from the connection: loopback, tailnet, or a paired token',
                ].map((item) => (
                  <li key={item} className="flex gap-2">
                    <span className="mt-2 size-1 shrink-0 rounded-full bg-fd-muted-foreground/60" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ),
        remote: (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            <Code
              lang="bash"
              code={`# publish on your tailnet, then pair
zem server remote enable
# ✓ URL:  https://buildbox.<tailnet>.ts.net
# ✓ Code: ABCDE-FGHIJ

zem connection connect https://buildbox.<tailnet>.ts.net \\
  --code ABCDE-FGHIJ`}
            />
            <div className="max-lg:row-start-1">
              <h3 className="text-xl font-medium tracking-tight lg:text-2xl">
                No accounts, no logins.
              </h3>
              <p className="mt-2 text-fd-muted-foreground">
                The server works out who you are from the socket the request came in on. There is no
                user id to set up and no password.
              </p>
              <ul className="mt-4 space-y-2 text-sm text-fd-muted-foreground">
                {[
                  'On the server’s own machine you are the owner, with nothing to sign in with',
                  'Behind Tailscale it becomes per person: an unknown login is refused until you approve it',
                  'Anywhere else you pair with a code that works once and expires in minutes',
                  'Leave the port on 127.0.0.1 and put the tunnel in front of it. The API runs commands and edits files.',
                ].map((item) => (
                  <li key={item} className="flex gap-2">
                    <span className="mt-2 size-1 shrink-0 rounded-full bg-fd-muted-foreground/60" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ),
      }}
    />
  );
}

function BasePanes() {
  return (
    <section className="mt-20">
      <SectionHeader
        eyebrow="The base addon"
        title="The panes you get out of the box"
        description="Zem installs one addon for you, sh.zem.base, from GitHub on first start. It carries the panes below."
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
              sizes="(max-width: 639px) calc(100vw - 2rem), (max-width: 1151px) calc((100vw - 3.5rem) / 2), 548px"
            />
          }
          meta="sh.zem.base:terminal"
          description="A full PTY with shell integration. It also spots coding agents and puts them in an Agents collection."
        />
        <MiniFeature
          icon={<GitBranch className={iconSize.gitBranch} />}
          title="Version control"
          image={
            <Image
              src={VersionControlImage}
              alt="The Version control pane — Git, Commits and GitHub tabs over a changed-files tree on the dev branch, with a status bar counting modified, deleted and untracked files"
              className="aspect-[16/10] w-full rounded-xl object-cover"
              sizes="(max-width: 639px) calc(100vw - 2rem), (max-width: 1151px) calc((100vw - 3.5rem) / 2), 548px"
            />
          }
          meta="sh.zem.base:version-control"
          description="Git and GitHub in one pane: branches, changes, pull requests, issues and reviews, with status-bar statuses for branch, changes and remote status."
        />
        <MiniFeature
          icon={<FolderTree className={iconSize.folderTree} />}
          title="Explorer"
          image={
            <Image
              src={ExplorerImage}
              alt="The Explorer pane — a file tree of the zem repository with name, size, permissions and modified columns"
              className="aspect-[16/10] w-full rounded-xl object-cover"
              sizes="(max-width: 639px) calc(100vw - 2rem), (max-width: 1151px) calc((100vw - 3.5rem) / 2), 548px"
            />
          }
          meta="sh.zem.base:explorer"
          description="Browse files on disk, over SFTP or in S3."
        />
        <MiniFeature
          icon={<FileText className={iconSize.fileText} />}
          title="Notes"
          image={
            <Image
              src={NoteImage}
              alt="The Notes pane — a markdown note with a code block, a tag and a bullet list, above a status bar showing word count, characters, reading time and backlinks"
              className="aspect-[16/10] w-full rounded-xl object-cover"
              sizes="(max-width: 639px) calc(100vw - 2rem), (max-width: 1151px) calc((100vw - 3.5rem) / 2), 548px"
            />
          }
          meta="sh.zem.base:notes"
          description="Markdown notes kept in the database, with Vim editing and a picker for opening them."
        />
        <MiniFeature
          icon={<Gauge className={iconSize.gauge} />}
          title="Stats"
          image={
            <Image
              src={StatsImage}
              alt="The Stats pane — CPU, memory and disk, network throughput and battery panels above a sortable process list"
              className="aspect-[16/10] w-full rounded-xl object-cover"
              sizes="(max-width: 639px) calc(100vw - 2rem), (max-width: 1151px) calc((100vw - 3.5rem) / 2), 548px"
            />
          }
          meta="sh.zem.base:stats"
          description="Live system stats, and a process list you can manage."
        />
        <MiniFeature
          icon={<Server className={iconSize.server} />}
          title="General"
          image={
            <Image
              src={GeneralImage}
              alt="The General pane — an empty pane showing its number"
              className="aspect-[16/10] w-full rounded-xl object-cover"
              sizes="(max-width: 639px) calc(100vw - 2rem), (max-width: 1151px) calc((100vw - 3.5rem) / 2), 548px"
            />
          }
          meta="sh.zem.base:general"
          description="A health probe, plus the time, date and current directory for the status bar."
        />
      </div>
      <div className="mt-8 flex justify-center">
        <Link href="/panes" className={cn(buttonVariants({ variant: 'outline' }))}>
          Every pane in detail
        </Link>
      </div>
    </section>
  );
}

function ClosingCta() {
  return (
    <section className="mt-20">
      <div className="rounded-2xl bg-fd-card p-8 text-center md:p-12">
        <h2 className="text-3xl font-medium tracking-tight text-brand lg:text-4xl">Try it</h2>
        <div className="mx-auto mt-6 w-fit max-w-full">
          <InstallCommand />
        </div>
        <div className="mt-6 flex flex-row flex-wrap justify-center gap-3">
          <Link href="/download" className={cn(buttonVariants())}>
            Download
          </Link>
          <Link href="/docs" className={cn(buttonVariants({ variant: 'secondary' }))}>
            Read the docs
          </Link>
          <Link
            href="https://github.com/zem-sh/zem"
            className={cn(buttonVariants({ variant: 'outline' }))}
          >
            GitHub
          </Link>
        </div>
      </div>
    </section>
  );
}
