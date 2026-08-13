# Zem — Headless Remote Development Server

## What it is

Zem is a **headless, client-agnostic remote development server**. The Rust server (`crates/zem`) owns all state and logic — workspaces, projects, panes, tasks, environments, addons — and exposes it through a clean REST + WebSocket API that any client can connect to: the desktop app, the web client, or the CLI. The server is deliberately client-agnostic (headless by design), so the same feature set is available from any interface.

---

## Core workspace model

**Workspaces → Projects → Tabs → Panes**

- **Workspaces** — multi-user shared environments with a base directory, focus tracking (focused project / tab / pane), and lock/unlock. Cloneable end-to-end.
- **Projects** — working directories with manual or auto-resolved CWD (falls back to base directory), icons, pinning, and per-project environments. Cloneable with everything inside.
- **Tabs** — named, pinned, icon'd layouts within a project, each with its own layout engine type.
- **Panes** — the unit of work: terminal, explorer, version control, notes, stats, and any extension-registered kind. Panes carry status, CWD, dynamic names/icons, collections, pinning, and arbitrary `extra` state.

### Tiling layout engine
A real server-side layout engine with columns and rows:
- Create panes, **split** columns, **resize** panes/columns
- **Move** panes in any direction, drag-and-drop between zones
- Smart focus management — focusing a pane clears its "done" state; closing a focused pane refocuses the spatially-nearest neighbor
- Full `layout_changed` broadcasts so every connected client stays in sync

---

## Real-time everything

- **WebSocket event stream** — every mutation (pane created/updated/deleted, focus changes, collections changed, notifications, presence, layout) is pushed live to connected clients, workspace-scoped
- **Presence** — live online/offline status for workspace members
- **Server-side file watcher** — watches the focused project directory, ignores noise (`node_modules`, `target`, `.next`, caches), reacts to meaningful git state changes, debounces write storms, and fires `file_changed` to clients and addons. Watchers start/stop with presence and are shared across workspaces on the same directory
- **Low-latency PTY streaming** — terminal output travels as raw binary WebSocket frames (not JSON), eliminating the serialization overhead that causes input latency
- **Task streaming** — run tasks over WebSocket with live output, exit codes, and cancel support

---

## Built-in panes & addons

### Terminal
- Full PTY terminal with configurable scrollback (default 10 MB), **scrollback persistence & autosave** to the database — a pane keeps its history across reconnects and restarts
- **Shell integration** (zsh / bash / fish, auto-injected) using OSC 7 + OSC 133: live CWD tracking, dynamic pane titles (current directory or running command), command start/end detection, exit codes, and "running / idle / error" pane status
- Command completion **notifications** (configurable duration threshold, opt-in for successes, failures always notify)
- **Launch mode** — a pane can run a command directly (`launch.command`), with the running program as its title and its process lifecycle handled headlessly
- Replay of the last command after reconnect

### Coding-agent detection (headless)
Zem watches every terminal pane and **detects coding agents running inside it** — no wrapper, no plugin, works with whatever agent you run in the shell:

- **21 agents supported out of the box**: Pi, Claude Code, Codex, Gemini CLI, Cursor, Devin, Antigravity, Cline, OMP, Mastra Code, OpenCode, GitHub Copilot, Kimi Code, Kiro, Droid, Amp, Grok, Hermes, Kilo Code, Qoder, Maki
- Detects agents by process tree + command line (aliases and path fragments handle `npx`/node-wrapped installs)
- Reads the agent's **live status** — `working` / `idle` / `blocked` (waiting on a permission prompt, y/n, select) / `error` — from terminal output, on-screen TUI state, and title spinners (including braille spinners), with full-screen TUI support and stale-screen staleness heuristics
- Pane status reflects the agent: an agent pane shows `working`, `blocked`, or `done` (finished while unfocused, awaiting review) instead of a generic command status
- Detected agents land in a live **Agents collection** in the sidebar, and a status-bar **Agents action** lists every running agent (agent name · colored status, clickable to jump to the pane)
- Per-agent toggles and custom status markers, applied live without restarts; agent errors surface as notifications with the failure message

### Explorer
- Local file browsing with inline code and image viewing, directory search, read/write
- **SFTP** connections — browse and edit remote files over SSH (password or key auth)
- **S3** connections — browse, read, write, delete, rename, and create directories in any S3-compatible bucket (custom endpoints supported)
- Saved connection management, path-access validation on the server

### Version Control
- Full git workflow: status, **staging/unstaging**, discard, commit, log, diff (per-file and diff stats)
- Branches: list, create, checkout, delete — plus branch switching straight from the status bar
- **Stashes**: create, list, pop, drop
- **Conflict resolution**: read conflicted files, resolve inline with an interactive conflict resolver
- **GitHub integration**: repo info, PR list/detail/reviews, issues, **create / merge / update PRs**, checkout a PR into a local branch (`pr-<number>`) — token stored in addon settings, rate-limit awareness
- Live status bar items: current branch, uncommitted-change count, ahead/behind vs upstream — all reactive to file changes and CWD changes via the server file watcher

### Notes
- Minimal **Markdown notes** stored in the database, with Vim editing
- Notes are organized into a Notes collection; an "Open note" picker surfaces every saved note in the command palette and status bar, scoped per workspace/project

### Stats
- Live system resource monitoring pane (server-side process inspection)

### General
- Status bar items: **current directory** (shortened path, per-workspace), **server time** (12/24h, configurable), **server date** (configurable format, selectable from the status bar), auto-refreshing

---

## Status bar & command palette

- Addons declare **actions** that land in the status bar and command palette — with icons, colors, click handlers, dropdowns/selects, and live badges
- Actions are **placeable**: global placement and per-workspace overrides, hidden by default until you place them, reorderable

## Collections (auto-organizing panes)

- Panes are automatically grouped into **collections** — e.g. every detected agent into *Agents*, explorer panes into *Explorer*, notes into *Notes*
- Addons declare default collections; admins can create user collections, attach **rules** (match pane kind, CWD, name, status, extra) with priorities and workspace scoping, and override collection visibility per workspace
- Pane membership is resolved server-side on every read, so collections always reflect current state

## Tasks, environments & variables

- **Tasks**: named commands with descriptions, dependencies, per-task allowed runners, status + last exit code + output history, task-run history, and cancellation
- **Environments**: per-project environment sets (development, staging, …), switchable per project
- **Variables**: key/value pairs per environment with server-side **variable resolution** in task commands (`[[KEY]]`, plus built-ins `[[PROJECT_NAME]]`, `[[CWD]]`)

## Notifications

- Server-pushed notifications with title/body/level/source, scoped (global, workspace, user-targeted), read/read-all state, silent mode, and optional action payloads — delivered live over the event stream

## Multi-user & permissions

- Server user roles: **admin / user / read_only** (CLI + admin API for add/remove/list)
- Workspace membership with roles: **owner / editor / viewer**, manage/unlock/lock, per-endpoint permission enforcement (read vs write vs manage), online presence per workspace
- Auth: `X-User-UUID` header for REST, **one-time WebSocket tokens** for streaming endpoints, validated against workspace membership per resource

## Admin

- User management
- Live **log streaming** over WebSocket (with buffered history on connect) and runtime **log-level switching**
- Server info (version, uptime, data dir, platform, PID), base-directory config
- Database inspection (table row counts, size), **one-click export/backup**, and stale-data cleanup

## Presets

- Save any workspace, project, tab, or pane selection as a **shareable TOML preset** and re-load it anywhere — panes, layout, environments, variables, and tasks included; unknown pane kinds are validated on load

## Extensibility

- **Addons** (server-side): install from local path or GitHub releases, update, uninstall (core addons protected). Each addon declares panes, collections, actions, events, and config fields, and communicates over a private socket (queries/mutations with base64 payloads, streaming output, `open_pane` RPCs)
- **Extensions** (client-side panes): install from **npm (via esm.sh) or GitHub**, each declaring pane manifests with entry bundles and styles, served by the server with directory-traversal protection
- Addons are **settings-aware live** (`settings_changed` events apply without restarts) and react to app events (`cwd_changed`, `file_changed`, `project_*`, `pane_*`, `server_started/stopped`, …)

## CLI

Full command-line interface for the same features: connection management (add/list/delete/status, focus switching), `server start/stop/status/restart/logs` (daemonize, force-restart), workspace/project/notification/addon/preset/user management, event streaming, and `--json` output for scripting.

---

## Quick feature list (for hero/bullets)

- **Headless by design** — one Rust server, any client: desktop, web, CLI
- **Workspaces with real-time collaboration** — presence, roles, live sync
- **Tiling layout engine** — split, resize, drag-drop, smart focus
- **Full PTY terminal** — persistent scrollback, shell integration (zsh/bash/fish), launch mode
- **Headless coding-agent detection** — 21 agents, live working/idle/blocked/error states, Agents sidebar + status bar
- **Version control** — git everything + GitHub PRs/issues + conflict resolution
- **Multi-protocol explorer** — local, SFTP, S3
- **Markdown notes** with Vim editing
- **Tasks with environments & variables** — dependencies, cancellation, live output
- **Addons & extensions** — install from GitHub or npm, custom panes/actions/collections
- **Auto-organizing collections** with rule-based grouping
- **Presets** — save & restore entire workspaces as TOML
- **Notifications, admin tools, live logs, database backup**
- **REST + WebSocket API with OpenAPI docs**
