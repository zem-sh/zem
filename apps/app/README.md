# @zem/app

Tauri shell around the web client in `apps/web`. The built bundle (`../web/dist`)
is embedded into the app, pane extensions are served over `zem-ext://`, and the
system tray manages the local `zem` server when one is installed on the
machine. The app is client-only: no server binary is bundled.

## Development

```sh
pnpm install
pnpm app:dev
```

Server controls in the tray and settings work when a local `zem` server is
detected: either running (probed via `/api/info` on the loopback) or installed
(the CLI is resolved from `ZEM_SERVER_BIN`, then `~/.local/bin`, `/usr/local/bin`,
`/opt/homebrew/bin`, `~/.cargo/bin`, and `PATH`). With nothing local the app is
remote-only.

## Production build

```sh
pnpm app:bundle
```

`scripts/build-app.sh` runs the whole pipeline:

1. builds the web client through Tauri's `beforeBuildCommand`,
2. runs `tauri build`.

Artifacts are written to `target/release/bundle/` (`.app` and `.dmg` on macOS,
`.msi`/`.exe` on Windows, `.deb`/`.rpm`/`.AppImage` on Linux). Extra arguments
are forwarded to `tauri build`, e.g. `bash scripts/build-app.sh --no-bundle`.

### Signing and notarization (macOS)

`tauri build` signs with a Developer ID and notarizes when these are set:

| Variable | Purpose |
| --- | --- |
| `APPLE_SIGNING_IDENTITY` | Developer ID Application identity, e.g. `Developer ID Application: Zem (TEAMID)` |
| `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD` | Base64 `.p12` and its password, as an alternative to a local identity |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | Notarization credentials (`APPLE_PASSWORD` is an app-specific password) |

Without them the build still succeeds but produces an unsigned, unnotarized
bundle that other machines will refuse to open. The script warns when any of
these are missing.

## Layout

- `src/` — Tauri commands, extension gateway, local server detection and control, addons, tray.
- `src-tauri/tauri.conf.json` — window, bundle and macOS settings.
- `src-tauri/icons/` — app icon set; `tray.png` is the menu bar icon.
