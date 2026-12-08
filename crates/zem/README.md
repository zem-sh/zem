# zem

Headless terminal host with a plugin architecture. zem runs as a background server (daemon) exposing a JSON-RPC API over Unix sockets and HTTP/WebSocket. Clients — TUIs, web UIs, scripts — connect to it.

## Architecture

- **Server**: Rust daemon (`zem` crate) — manages sessions, tabs, panes, addons, and state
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
# Start the daemon (defaults: 127.0.0.1:50051, data dir ~/.zem/)
zem server start

# Check on it
zem server status

# Or use the HTTP API
curl http://127.0.0.1:50051/api/info
```

## Configuration

There is no config file for host/port — pass them to `zem server start`:

```sh
zem server start --host 127.0.0.1 --port 50051 --dir ~/.zem
```

The data directory (default `~/.zem/`) holds `zem.db`, `server.log`, `server.pid`,
`server.info`, `admin.sock`, `presets/`, `shell-integration/` and the installed
addons. The one server-side setting that is persisted there is `server.json`,
which stores the admin `base_directory`.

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

zem exposes a REST API under `/api/` and a WebSocket at `/ws`.

Key endpoints:

- `GET /api/info` — server name and version
- `GET /api/session` / `POST /api/session` — list / create sessions
- `GET /api/tab` / `POST /api/tab` — list / create tabs
- `GET /api/pane` — list panes
- `GET /api/addon` — list installed addons
- `GET /api-docs/openapi.json` — the generated OpenAPI spec

## Development

```sh
# Build
cargo build --release

# Run tests
cargo test

# Run with debug logging
RUST_LOG=debug cargo run -- server start --foreground
```

## License

MIT

## Related

- [`zem-addon-protocol`](https://crates.io/crates/zem-addon-protocol) — wire protocol
- [`zem-addon-sdk`](https://crates.io/crates/zem-addon-sdk) — addon SDK