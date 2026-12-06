# Zem

Zem is split into a headless Rust server (`crates/zem`) and a React web client (`apps/web`). The Tauri desktop app (`apps/app`) and the web client are client-only: they never bundle the server. The desktop app detects a local `zem` server and manages it (start/stop/restart) when one is installed, and otherwise connects to a remote server. The browser build is served by `zem-web` (`crates/zem-web`), which also answers the host duties a browser cannot do itself — config, connections, pane bundles, and local server detection and control — for a browser on its own machine, and connects to remote servers directly.

## Production builds

GitHub Actions runs Rust compile and Clippy checks, builds the web client, and produces an unsigned Linux desktop bundle for each branch and pull request. Version tags (`v*`) also publish multi-architecture server and web images to GitHub Container Registry. The existing signed macOS and Windows release workflow still builds installers on version tags.

Images:

- `ghcr.io/zem-sh/zem-server`
- `ghcr.io/zem-sh/zem-web`

Each image receives the branch or version tag and an immutable `sha-<commit>` tag. The default branch also updates `latest`.

## Run containers

Persist `/data` for the server database, addons and configuration:

```sh
docker run -d --name zem-server \
  -p 50051:50051 \
  -v zem-data:/data \
  ghcr.io/zem-sh/zem-server:latest
```

Serve the web client on port 8080:

```sh
docker run -d --name zem-web -p 8080:8080 ghcr.io/zem-sh/zem-web:latest
```

Open the web client and add the server using its reachable address, such as `http://localhost:50051`. The server accepts connections from independent clients; the web container only serves static files and does not proxy or own server state.

The server listens on loopback and trusts that socket: a client on the same machine connects with no credential at all. Nothing else is admitted without one, so do not expose the port directly. To reach it from another machine, publish it on your Tailscale network with `zem server remote enable` (which runs `tailscale serve`) — that gives you TLS, a certificate, and the caller's tailnet identity — then pair with a code. See the [remote access docs](apps/docs/content/docs/server/remote-access.mdx).

## Local builds

```sh
pnpm install --frozen-lockfile
pnpm --filter zem build
cargo build --release --locked -p zem
bash scripts/build-app.sh
```
