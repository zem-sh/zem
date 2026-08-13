# Core workspace model

**Workspaces → Projects → Tabs → Panes**

- **Workspaces** — multi-user shared environments with a base directory, focus tracking (focused project / tab / pane), and lock/unlock. Cloneable end-to-end.
- **Projects** — working directories with manual or auto-resolved CWD (falls back to base directory), icons, pinning, and per-project environments. Cloneable with everything inside.
- **Tabs** — named, pinned, icon'd layouts within a project, each with its own layout engine type.
- **Panes** — the unit of work: terminal, explorer, version control, notes, stats, and any extension-registered kind. Panes carry status, CWD, dynamic names/icons, collections, pinning, and arbitrary `extra` state.

## Tiling layout engine

A real server-side layout engine with columns and rows:

- Create panes, **split** columns, **resize** panes/columns
- **Move** panes in any direction, drag-and-drop between zones
- Smart focus management — focusing a pane clears its "done" state; closing a focused pane refocuses the spatially-nearest neighbor
- Full `layout_changed` broadcasts so every connected client stays in sync
