# Zem — Headless Remote Development Server

Zem is a **headless, client-agnostic remote development server**. The Rust server (`crates/zem`) owns all state and logic — workspaces, projects, panes, tasks, environments, addons — and exposes it through a clean REST + WebSocket API that any client can connect to: the desktop app, the web client, or the CLI. The server is deliberately client-agnostic (headless by design), so the same feature set is available from any interface.
