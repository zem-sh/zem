# Real-time everything

- **WebSocket event stream** — every mutation (pane created/updated/deleted, focus changes, collections changed, notifications, presence, layout) is pushed live to connected clients, workspace-scoped
- **Presence** — live online/offline status for workspace members
- **Server-side file watcher** — watches the focused project directory, ignores noise (`node_modules`, `target`, `.next`, caches), reacts to meaningful git state changes, debounces write storms, and fires `file_changed` to clients and addons. Watchers start/stop with presence and are shared across workspaces on the same directory
- **Low-latency PTY streaming** — terminal output travels as raw binary WebSocket frames (not JSON), eliminating the serialization overhead that causes input latency
- **Task streaming** — run tasks over WebSocket with live output, exit codes, and cancel support
