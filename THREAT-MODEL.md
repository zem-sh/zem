# Threat model: zem server
<!-- threat-model-format: 1 -->

## System
`crates/zem` is the headless zem server: one Rust binary that owns a SQLite database, spawns addon
processes, runs shell tasks, and serves a REST + WebSocket API on one TCP listener (axum). It is
operated by one person on their own machine; the desktop app, the web client and the CLI are clients
of it and are not part of this scope. The audit scope is `crates/zem` only: `apps/**`, `packages/**`,
`crates/zem-web`, `crates/zem-addon-sdk` and `crates/zem-addon-protocol` are out of scope, as are the
`#[cfg(test)]` modules, which do not ship.

Deployment facts:
- Default bind is `127.0.0.1:50051` (`crates/zem/src/constant/defaults.rs` `DEFAULT_HOST`, `DEFAULT_PORT`).
- The published container image starts with `--host 0.0.0.0`, so in a container every caller is
  non-loopback and must present a bearer token (`Dockerfile.server`).
- Remote access is `tailscale serve` publishing the loopback listener; it terminates TLS and adds
  `Tailscale-User-Login`. The server itself never opens a non-loopback socket for remote access.
- Operator environment: `ZEM_ALLOWED_HOSTS`, `ZEM_ALLOWED_ORIGINS`, `ZEM_ALLOW_INSECURE_PAIRING`
  (`crates/zem/src/api/trust.rs` `AccessPolicy::new`, `crates/zem/src/api/auth.rs`
  `pairing_allowed_for_external`). All unset by default (assumed).
- Single machine, single tenant. There is no per-user data partitioning: every authenticated caller
  sees the same sessions, panes and tasks.

## Principals
- P1 Remote network caller: anyone who can reach the listener from a non-loopback address. Controls:
  every header, the request body, the query string, WebSocket frames. Trusted for: nothing.
- P2 Foreign web page: a page the user opens in their browser, including one that rebinds a hostname
  to `127.0.0.1`. Controls: `Origin`, `Host`, and the request content the browser will send.
  Trusted for: nothing.
- P3 Tailnet member: a device on the same tailnet whose login the owner has not approved. Controls:
  request content. Trusted for: nothing.
- P4 Paired device: a remote device holding a bearer token from `/api/auth/pair`. Controls: every
  request it sends. Trusted for: the role of the user the token was minted for, nothing more.
- P5 Approved tailnet user: a tailnet login an admin approved. Controls: request content.
  Trusted for: the role of the user it was approved onto.
- P6 Local process: anything on the machine that can open a loopback socket (CLI, desktop shell,
  a page served from a loopback origin). Controls: request content. Trusted for: the owner identity,
  which is admin. This is the design: the socket is the credential.
- P7 Addon process: a binary the server spawns from the addons directory. Controls: its manifest, its
  RPC responses, pane output, and the internal addon DB socket. Trusted for: running as the server
  user, because an admin installed it.
- P8 Operator: the person with shell access to the machine. Controls: argv, environment, the data
  directory, `connections.json`, `server.json`. Trusted for: everything.

## Assets
- A1 Command execution on the host: task scripts run through `bash -c`, terminal panes are PTYs.
- A2 Files on disk: session working directories, the data directory, `zem.db`.
- A3 Credentials: bearer tokens and pairing codes (plaintext only at minting, digests in the database).
- A4 Server state and streams: sessions, tabs, panes, terminal input and output, task output, logs.
- A5 Identity mappings: the owner identity, approved tailnet logins, token-to-user rows.
- A6 Availability of the server for its owner.

## Wanted
- W1 A caller that is not P6, P7 or P8 reaching command execution, a PTY stream, or file content.
  Where: S3, S4, S5. Why: running shells on the host is the product.
- W2 Obtaining a bearer token or a pairing code, or raising a role, without already holding the
  owner's credential or an admin's. Where: S1, S2.
- W3 Transport confusion: a request classified `Local` that a browser page the user did not intend
  sent (DNS rebinding), or tailnet identity headers accepted from a non-loopback peer. Where: S1.
- W4 A WebSocket token used for another resource, another kind, or another identity than it was
  minted for, or replayed. Where: S3.
- W5 A route that mutates state or reads credentials without the role check its peers have.
  Where: S2, S4, S5.
- W6 Addon-supplied data (manifest fields, action results, base64 payloads, pane output) crossing
  back into the server or a client in a way that lets an addon act beyond its own panes (assumed).
  Where: S4.
- W7 A working directory or path that escapes the configured base directory (assumed). Where: S5.

## Not wanted
- N1 "The loopback socket accepts requests with no credential." Reason: accepted design; a local
  caller is the owner, and remote callers are separated by transport classification, a bearer token
  or an approved tailnet login. Source: `README.md` ("The server listens on loopback and trusts that
  socket"), owner decision. The Host and Origin guards that bound this decision are invariants I2 and
  I3 of S1 and are in scope.

## Validation
- V1 A finding names the request (method and path), the principal that sends it, and the handler path
  to the operation, with a file and symbol for each step.
- V2 A finding about authentication or authorization names the check that is missing or bypassed and
  shows that no other layer rejects the same request (middleware, `check_access`, `require_admin`,
  Host policy, Origin policy, token binding).
- V3 A denial-of-service finding counts only when one request from P1, P2 or P3 causes it, or when a
  P4 or P5 caller degrades the server for other users.
- V4 Nothing is executed during the review. A claim that needs a running server (PTY behaviour,
  timing, whether `tailscale serve` strips headers, socket permissions) stays `needs_validation` with
  the exact unresolved fact.
- V5 Where a module has unit tests, the claim must be consistent with them; `cargo test -p zem --lib`
  covers `api::trust`, `api::middleware`, `api::token`, `db::auth`, `util::path`, `util::secret` and
  `remote`.

## Surfaces

### S1 Transport trust and authentication
- paths: `crates/zem/src/api/mod.rs`, `crates/zem/src/api/middleware.rs`, `crates/zem/src/api/trust.rs`, `crates/zem/src/api/auth.rs`, `crates/zem/src/api/token.rs`
- reached by: P1, P2, P3, P4, P5, P6
- input: peer address, `Host`, `Origin`, `Authorization`, `Tailscale-User-Login`, `Tailscale-User-Name`, the body of `/api/auth/pair`, the `token` query parameter
- invariants:
  - I1 A request from a non-loopback peer is `External` and its `Tailscale-*` headers are discarded. Enforced: `crates/zem/src/api/trust.rs` `ClientInfo::classify`.
  - I2 A loopback-classified request whose `Host` is not a name the server answers for is rejected with 421. Enforced: `crates/zem/src/api/middleware.rs` `authenticate`, `crates/zem/src/api/trust.rs` `HostPolicy::allows`.
  - I3 A request carrying an `Origin` the policy does not accept is rejected with 403, including on the public routes. Enforced: `crates/zem/src/api/middleware.rs` `authenticate`, `crates/zem/src/api/trust.rs` `OriginPolicy::allows_for`.
  - I4 Only `/api/info` and `/api/auth/pair` are reachable without an identity. Enforced: `crates/zem/src/api/middleware.rs` `PUBLIC_PATHS`, `is_public`.
  - I5 Pairing over an `External` transport is refused unless `ZEM_ALLOW_INSECURE_PAIRING` is set. Enforced: `crates/zem/src/api/auth.rs` `pair`, `pairing_allowed_for_external`.
  - I6 An `External` caller needs a bearer token that is unrevoked and unexpired. Enforced: `crates/zem/src/api/middleware.rs` `resolve_identity`, `crates/zem/src/db/auth.rs` `principal_for_token`.
  - I7 A tailnet login is admitted only after an admin approved it. Enforced: `crates/zem/src/api/middleware.rs` `resolve_identity`, `crates/zem/src/db/auth.rs` `user_for_tailnet_login`.
  - I8 `/api/info` returns no workspace or user data. Enforced: `crates/zem/src/api/auth.rs` `server_info`.
- sinks: identity resolution, token minting, event broadcast, every handler behind the middleware

### S2 Admin and credential lifecycle
- paths: `crates/zem/src/api/admin.rs`, `crates/zem/src/db/auth.rs`, `crates/zem/src/db/user.rs`, `crates/zem/src/remote.rs`, `crates/zem/src/commands/remote.rs`
- reached by: P4, P5, P6
- input: usernames and roles, token label and TTL, pairing code TTL, note and `user_uuid`, tailnet logins, `base_directory`, log level, the remote port
- invariants:
  - I1 Every handler calls `require_admin` before acting, except `create_pairing_code`, which requires admin only when the requested `user_uuid` is not the caller's. Enforced: `crates/zem/src/api/admin.rs` `require_admin`, `create_pairing_code`.
  - I2 A token secret or pairing code leaves the server only in the response that mints it; the database stores a SHA-256 digest. Enforced: `crates/zem/src/db/auth.rs` `create_token`, `create_pairing_code`, `crates/zem/src/util/secret.rs` `digest`.
  - I3 A pairing code is single-use and expires, 10 minutes by default. Enforced: `crates/zem/src/db/auth.rs` `redeem_pairing_code`, `DEFAULT_PAIRING_TTL_MINUTES`.
  - I4 Removing a user removes their tokens, pairing codes and tailnet mapping. Enforced: `crates/zem/src/db/auth.rs` `remove_user` cascade.
  - I5 Enabling remote access publishes the loopback listener through `tailscale serve` and does not change the bind address. Enforced: `crates/zem/src/remote.rs` `enable_serve`, `proxy_target_host`.
- sinks: `create_token`, `approve_tailnet_login`, `set_base_directory` (writes `server.json`), `export_database` (copies `zem.db`), `remote_enable` (runs `tailscale serve`), `set_log_level` (reloads the tracing filter)

### S3 WebSocket streams
- paths: `crates/zem/src/api/ws.rs`, `crates/zem/src/api/token.rs`, `crates/zem/src/api/admin.rs`
- reached by: P4, P5, P6
- input: the `token` query parameter, the init message, `input`, `resize` and `close` frames, the task name and session id of a run message
- invariants:
  - I1 Every `/ws/*` upgrade carries a one-time token minted by an authenticated `POST /api/auth/ws-token`. Enforced: `crates/zem/src/api/middleware.rs` `authenticate`, `verify_ws_token`, `remote_ws_identity`.
  - I2 A token is consumed on first use and expires after 60 seconds. Enforced: `crates/zem/src/api/token.rs` `TokenRegistry::consume`, `WsToken::lifetime`.
  - I3 A pane stream, a task stream and the events feed each refuse a token minted for another resource or another kind. Enforced: `crates/zem/src/api/ws.rs` `ws_pane_stream`, `ws_task_stream`, `ws_events`, `crates/zem/src/api/token.rs` `WsToken::for_resource`.
  - I4 The token's identity must match the identity resolved from the transport. Enforced: `crates/zem/src/api/middleware.rs` `verify_ws_token`.
  - I5 The admin log stream requires the admin role. Enforced: `crates/zem/src/api/admin.rs` `ws_admin_logs`.
- sinks: `write_input` into a pane (keystrokes into a PTY), `on_create` (starts the pane's addon), `TaskRunner::run_task`, the server-wide event broadcast

### S4 Addons
- paths: `crates/zem/src/api/addon.rs`, `crates/zem/src/api/addon_db.rs`, `crates/zem/src/addon_manager/**`, `crates/zem/src/registry/**`, `crates/zem/src/pane_addon.rs`, `crates/zem/src/bootstrap.rs`
- reached by: P4, P5, P6 over HTTP; P7 over its own socket and the internal addon DB socket
- input: the addon source string, operation and action names, operation params, addon manifests, addon RPC responses
- invariants:
  - I1 Install, update, uninstall, reload and settings changes require the admin role. Enforced: `crates/zem/src/api/addon.rs` `install_addon`, `update_addon`, `uninstall_addon`, `reload_addons`, `update_addon_settings`.
  - I2 An addon operation is dispatched only after `check_access`: Read for queries, Write for mutations. Enforced: `crates/zem/src/api/addon.rs` `execute_addon_operation`, `execute_addon_action`, `crates/zem/src/api/guard.rs` `check_access`.
  - I3 An addon source must be a GitHub repository URL or a local manifest path; other hosts are rejected. Enforced: `crates/zem/src/registry/types.rs` `AddonSource::parse`.
  - I4 An addon is staged and swapped into the addons directory only after its manifest loads and passes compatibility validation. Enforced: `crates/zem/src/registry/mod.rs` `install_from_github`, `install_from_local`, `StagingDir::activate`.
  - I5 The working directory sent to an addon is resolved by the server from the pane's session, not taken from the request body. Enforced: `crates/zem/src/api/addon.rs` `execute_addon_operation`, `crates/zem/src/api/helpers.rs` `resolve_pane_cwd`.
- sinks: spawning the addon binary (`crates/zem/src/addon_manager/mod.rs`), writes into the addons directory, the internal addon DB socket

### S5 Tasks and working directories
- paths: `crates/zem/src/task_runner.rs`, `crates/zem/src/api/task.rs`, `crates/zem/src/api/session.rs`, `crates/zem/src/api/helpers.rs`, `crates/zem/src/util/path.rs`, `crates/zem/src/file_watcher.rs`
- reached by: P4, P5, P6
- input: task name and script, session `cwd`, `base_directory` and `temp_cwd`, variable values, run ids
- invariants:
  - I1 A task runs only when the caller is in its `allowed_runners`, when that list is set. Enforced: `crates/zem/src/task_runner.rs` `run_task`.
  - I2 A manually configured task working directory must resolve inside the session's base directory. Enforced: `crates/zem/src/task_runner.rs` `run_task`, `crates/zem/src/util/path.rs` `validate_task_cwd`.
  - I3 One run of a task per session is active at a time. Enforced: `crates/zem/src/task_runner.rs` `run_task`.
- sinks: `bash -c` with the variable-substituted script, `current_dir`, variable values interpolated into the script text

### S6 CLI and local configuration
- paths: `crates/zem/src/commands/**`, `crates/zem/src/constant/**`
- reached by: P8, P6
- input: argv, `--host`, `--port`, `--force`, `connections.json`, `server.json`
- invariants:
  - I1 `server start --force` terminates the process in the pid file, or the processes `lsof -ti :<port>` reports, before binding. Enforced: `crates/zem/src/commands/start.rs` `daemonize`.
- sinks: `libc::kill`, daemonizing, writes to the data directory

## Global invariants
- G1 No handler learns the caller from a client-supplied value; `AuthUser` is inserted only by the auth middleware. Enforced: `crates/zem/src/api/middleware.rs` `authenticate`, `AuthUser::from_request_parts`.
- G2 The listener binds the address the operator passed, loopback by default. Enforced: `crates/zem/src/constant/defaults.rs` `DEFAULT_HOST`, `crates/zem/src/commands/mod.rs`.
- G3 Token and pairing-code secrets come from the OS generator and are stored as SHA-256 digests. Enforced: `crates/zem/src/util/secret.rs` `new_token`, `new_pairing_code`, `digest`.
- G4 Every response carries the security headers set in `serve`. Enforced: `crates/zem/src/api/mod.rs` `serve`.
- G5 Request bodies are capped at 64 MB. Enforced: `crates/zem/src/api/mod.rs` `serve`.
