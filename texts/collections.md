# Collections (auto-organizing panes)

- Panes are automatically grouped into **collections** — e.g. every detected agent into *Agents*, explorer panes into *Explorer*, notes into *Notes*
- Addons declare default collections; admins can create user collections, attach **rules** (match pane kind, CWD, name, status, extra) with priorities and workspace scoping, and override collection visibility per workspace
- Pane membership is resolved server-side on every read, so collections always reflect current state
