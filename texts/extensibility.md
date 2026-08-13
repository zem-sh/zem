# Extensibility

- **Addons** (server-side): install from local path or GitHub releases, update, uninstall (core addons protected). Each addon declares panes, collections, actions, events, and config fields, and communicates over a private socket (queries/mutations with base64 payloads, streaming output, `open_pane` RPCs)
- **Extensions** (client-side panes): install from **npm (via esm.sh) or GitHub**, each declaring pane manifests with entry bundles and styles, served by the server with directory-traversal protection
- Addons are **settings-aware live** (`settings_changed` events apply without restarts) and react to app events (`cwd_changed`, `file_changed`, `project_*`, `pane_*`, `server_started/stopped`, …)
