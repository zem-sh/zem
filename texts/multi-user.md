# Multi-user & permissions

- Server user roles: **admin / user / read_only** (CLI + admin API for add/remove/list)
- Workspace membership with roles: **owner / editor / viewer**, manage/unlock/lock, per-endpoint permission enforcement (read vs write vs manage), online presence per workspace
- Auth: `X-User-UUID` header for REST, **one-time WebSocket tokens** for streaming endpoints, validated against workspace membership per resource
