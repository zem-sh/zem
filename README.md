# Zem

Zem is split into a headless Rust server (`crates/zem`) and a React web client (`apps/web`). The Tauri desktop app is in `apps/app` and bundles the server as a sidecar.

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

The server listens on loopback by default and its only credential is a user UUID, so do not expose the port directly. To reach it from another machine, put an encrypted tunnel in front of it — [tailcat](https://tailscale.com/tailcat) or `tailscale serve` — as described in the [remote access docs](apps/docs-ai/content/docs/server/remote-access.mdx).

## Local builds

```sh
pnpm install --frozen-lockfile
pnpm --filter zem build
cargo build --release --locked -p zem
bash scripts/build-app.sh
```
