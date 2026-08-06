# zem-tray

`zem-tray` is the standalone desktop companion for the Zem server. It owns the system tray and talks to a running Zem server over HTTP.

## Run

```sh
cargo run -p zem-tray -- run
cargo run -p zem-tray -- status
cargo run -p zem-tray -- server status
cargo run -p zem-tray -- server info
cargo run -p zem-tray -- server open
cargo run -p zem-tray -- web start
cargo run -p zem-tray -- web status
cargo run -p zem-tray -- web open
cargo run -p zem-tray -- web stop

# Development-only Vite server (requires pnpm/Node)
cargo run -p zem-tray -- web dev-start --project-dir /path/to/zem
cargo run -p zem-tray -- web dev-status
cargo run -p zem-tray -- web dev-open --project-dir /path/to/zem
cargo run -p zem-tray -- web dev-stop
```

The tray preserves the server controls previously exposed by the embedded tray: start,
stop, restart, logs, configuration, and base-directory opening. It manages the built
`apps/web/dist` bundle with a Rust-native production server, so tray web serving does
not require Node or pnpm. The addon status/update checks, hide/quit, and macOS login
autostart remain available.

The tray resolves remote/local server connections from `~/.zem/connections.json` (or the directory passed to `server --dir`)
and authenticates HTTP requests with the configured `user` UUID using the
server's existing `X-User-UUID` header.

Build the bundle once with `pnpm --filter zem build`. The production server uses
`http://127.0.0.1:1420`; pass `web start --bundle-dir /path/to/apps/web/dist` when the
bundle cannot be auto-detected. Installed builds may place the bundle in a `web-dist`
directory beside `zem-tray`, or set `ZEM_WEB_DIST`. Pass `web --dir <dir>` to isolate
web PID/log state.

The `web serve` subcommand is the internal foreground server used by the launcher.

When the server binary is not next to `zem-tray`, set `ZEM_SERVER_BIN` to its
path so tray lifecycle controls can launch it.
