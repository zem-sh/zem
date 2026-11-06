# zem

Headless terminal host with a plugin architecture. zem runs as a background server (daemon) exposing a JSON-RPC API over Unix sockets and HTTP/WebSocket. Clients — TUIs, web UIs, scripts — connect to it.

## Architecture

- **Server**: Rust daemon (`zem` crate) — manages workspaces, panes, addons, and state
- **Protocol**: `zem-addon-protocol` — JSON-over-Unix-socket wire protocol
- **SDK**: `zem-addon-sdk` — build addons (panes, actions, events, host services)
- **Clients**: Desktop app (`apps/app`), Web (`apps/web`), or any custom client

## Install

```sh
cargo install zem
```

Or download a release from [GitHub](https://github.com/zem-sh/zem/releases).

## Quickstart

```sh
# Start the daemon
zem serve

# In another terminal, connect a client (TUI)
zem tui

# Or use the HTTP API
curl --unix-socket /tmp/zem.sock http://localhost/v1/workspaces
```

## Configuration

Configuration lives in `~/.zem/config.toml`:

```toml
[server]
socket = "/tmp/zem.sock"
http_port = 0  # 0 = disabled

[database]
path = "~/.zem/zem.db"

[log]
level = "info"
```

## Addons

Addons extend zem with panes (terminal, file tree, editor), actions, and event handlers. They are standalone executables communicating over the `zem-addon-protocol`.

```sh
# Install an addon
mkdir -p ~/.zem/addon/my-addon
cp my-addon-binary ~/.zem/addon/my-addon/addon
cp manifest.toml ~/.zem/addon/my-addon/
```

Build addons with [`zem-addon-sdk`](https://crates.io/crates/zem-addon-sdk).

## HTTP API

When enabled, zem exposes a REST API at `http://localhost:<port>/v1/` and a WebSocket at `/v1/ws`.

Key endpoints:

- `GET /v1/workspaces` — list workspaces
- `POST /v1/workspaces` — create workspace
- `GET /v1/workspaces/{id}/panes` — list panes
- `POST /v1/workspaces/{id}/panes` — create pane
- `GET /v1/addons` — list installed addons

See [OpenAPI spec](https://github.com/zem-sh/zem/blob/main/docs/openapi.yaml) for full details.

## Development

```sh
# Build
cargo build --release

# Run tests
cargo test

# Run with debug logging
RUST_LOG=debug cargo run -- serve
```

## License

MIT

## Related

- [`zem-addon-protocol`](https://crates.io/crates/zem-addon-protocol) — wire protocol
- [`zem-addon-sdk`](https://crates.io/crates/zem-addon-sdk) — addon SDK