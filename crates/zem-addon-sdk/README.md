# zem-addon-sdk

Build addons for [zem](https://github.com/zem-sh/zem): backend operations, panes,
status-bar statuses, app-event handlers, config fields, and access to host services
(settings, storage, notifications, pane control) — all over a JSON Unix-socket
protocol.

A pane is optional. An add-on can declare only pane-independent queries and
mutations, expose them to every Zem client over REST, and run them manually or on
Zem's task scheduler.

An addon is a normal executable. The zem host spawns it, talks to it over a Unix
socket, and owns its lifecycle: when the host exits, the addon exits with it.

## Install

```sh
cargo add zem-addon-sdk
cargo add tokio --features macros,rt-multi-thread
cargo add serde_json
```

Linux and macOS are supported.

## Backend-only add-on

The smallest useful add-on has **no panes**. See
[`examples/backend_addon.rs`](examples/backend_addon.rs) for the complete runnable
example:

```rust
use serde_json::json;
use zem_addon_sdk::{init, Addon, OperationScope};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addon = Addon::new()
        .id("com.example.backend")
        .name("backend")
        .version("0.1.0")
        .query("ping", OperationScope::Server, |_req, _ctx| async {
            Ok(json!({ "ok": true }))
        })
        .query("session_summary", OperationScope::Session, |req, _ctx| {
            let cwd = req.cwd.to_string();
            let session_id = req.context.session_id;
            async move { Ok(json!({ "cwd": cwd, "session_id": session_id })) }
        })
        .mutation("echo", OperationScope::Server, |req, _ctx| {
            let payload = req.payload.clone();
            async move { Ok(json!({ "echo": payload })) }
        });

    init(addon).await
}
```

`--generate-manifest` writes top-level declarations without any `[[pane]]`
section:

```toml
[[query]]
name = "ping"
scope = "server"

[[query]]
name = "session_summary"
scope = "session"

[[mutation]]
name = "echo"
scope = "server"
```

Call it from any client with an explicit target:

```json
POST /api/addon/com.example.backend/queries/ping
{"target":{"scope":"server"},"params":"{}"}

POST /api/addon/com.example.backend/queries/session_summary
{"target":{"scope":"session","session_id":1},"params":"{}"}

POST /api/addon/com.example.backend/mutations/echo
{"target":{"scope":"server"},"params":"{\"text\":\"hello\"}"}
```

Queries require read permission; mutations require write permission. Server
targets have no session context. Session targets must name an existing session;
the host resolves its effective `cwd` and injects the authenticated caller and
session metadata as trusted `ExecutionContext`, never by rewriting `params`.

## Pane quickstart

The addon binary should be named `addon` and call `init` with an `Addon`:

```rust
use serde_json::json;
use zem_addon_sdk::{init, Status, StatusExecuteResponse, Addon, Pane};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addon = Addon::new()
        .id("com.example.hello")
        .name("hello")
        .version("1.0.0")
        .description("A minimal zem addon")
        .author("you")
        .repository("https://github.com/you/hello")
        .pane(
            Pane::new("hello")
                .icon("nerd:hand-wave")
                .query("context", |req, _ctx| {
                    let cwd = req.cwd.to_string();
                    async move { Ok(json!({ "cwd": cwd })) }
                })
                .mutation("greet", |req, _ctx| {
                    let name = req
                        .payload
                        .get("name")
                        .and_then(|v| v.as_str())
                        .unwrap_or("world")
                        .to_string();
                    async move { Ok(json!({ "greeting": format!("hello {name}") })) }
                }),
        )
        .status(
            Status::new("hello_open")
                .read_only()
                .title("Open hello pane")
                .icon("nerd:hand-wave")
                .location("statusbar-right")
                .on_execute(|_req, _ctx| async move {
                    Ok(StatusExecuteResponse::open_pane("hello"))
                }),
        );

    init(addon).await
}
```

Build it, drop the binary and its manifest into `~/.zem/addon/<name>/`, and the
host picks it up:

```sh
cargo build --release
mkdir -p ~/.zem/addon/hello
cp target/release/addon ~/.zem/addon/hello/
./target/release/addon --generate-manifest > ~/.zem/addon/hello/manifest.toml
```

```
~/.zem/addon/hello/
├── addon          # the addon binary, spawned by the host
└── manifest.toml  # generated from the Addon builder by --generate-manifest
```

## The `Addon` builder

| Method | Purpose |
| --- | --- |
| `id`, `name`, `version`, `description`, `author` | Manifest identity |
| `min_zem_version`, `min_zem_protocol_version`, `platform` | Compatibility constraints |
| `require_zem_capability` | Require a host API capability; incompatible addons are rejected before activation |
| `query(name, scope, f)` | Declare a pane-independent query (`server` or `session` scope) |
| `mutation(name, scope, f)` | Declare a pane-independent mutation (`server` or `session` scope) |
| `operation(BackendOperation)` | Declare a pane-independent query/mutation with title, description, icon, and input parameter schema |
| `pane(Pane)` | Declare a pane type (optional) |
| `layout(Layout)` | Declare a layout engine (`layout_init` / `apply` / `place` / `remove` / `present`) |
| `status(Status)` | Declare a global status item (command palette / status bar) |
| `event(Event)` | Handle a host event (`cwd_changed`, `log_level_changed`, …) |
| `config(ConfigField)` | Expose a setting to the user |
| `collection(id, name)` | Register a pane collection (enabled by default) |
| `collection_with_default_enabled(id, name, bool)` | Register a pane collection with an initial enabled state |
| `on_startup(f)` | Run once when the addon starts |

## Panes

`Pane::new(name)` with optional `.icon(...)` and `.collection(...)`, plus handlers:

- `.query(name, f)` / `.mutation(name, f)` — pane operations the client calls
  with a pane target. They require an existing pane instance by default; use
  `.kind_only_query(name, f)` / `.kind_only_mutation(name, f)` for operations
  that only need the pane kind. Handlers receive `(OperationRequest, AddonContext)`
  and return `serde_json::Value`.
- `.on_input(f)` — raw user input bytes (a terminal, for example).
- `.on_create(f)` / `.on_destroy(f)` / `.on_resize(f)` — pane lifecycle.
- `.subscribe_output(f)` — return an `mpsc::Receiver<OutputEvent>` to stream
  process output to the pane.
- `.variant(PaneVariant)` — declare a named launch variant of the pane.

### Pane variants

A variant is a preset of launch parameters offered beside its pane:

```rust
Pane::new("terminal").variant(
    PaneVariant::new("claude", "Claude Code")
        .icon("nerd:sparkle")
        .description("Run Claude Code")
        .params(json!({ "command": "claude" })),
)
```

In the client, a pane with variants keeps its normal row (clicking creates the
plain pane) and gains a chevron that opens the variant submenu on hover; each
variant is also a command-palette entry. Picking a variant creates a pane of
the owning kind with the variant's `params` stored as `extra.launch`, the same
shape launch presets use, so the addon's own code handles them (`on_create`
receives `extra`, the pane component receives `params`). Panes that declare
variants ask for addon protocol version 4.

`OperationRequest` carries `pane_id: Option<i32>`, `pane`, `cwd` (resolved
through pane → tab → session), the parsed `payload`, the raw bytes, and trusted
`context` (authenticated caller and session metadata). Kind-only operations have
no pane instance, session, or cwd.

## Backend operations

Pane-independent operations are declared directly on `Addon`:

```rust
Addon::new()
    .query("repository_status", OperationScope::Session, |req, _ctx| {
        let cwd = req.cwd.to_string();
        async move { Ok(json!({ "cwd": cwd, "run_by": req.context.caller })) }
    })
    .mutation("refresh_index", OperationScope::Server, |req, _ctx| {
        let payload = req.payload.clone();
        async move { Ok(json!({ "seen": payload })) }
    });
```

### Declared input parameters

An operation can describe its JSON payload so clients render form inputs
instead of a raw JSON editor:

```rust
BackendOperation::mutation("create_worktree", OperationScope::Server, |req, ctx| {
    let payload = req.payload.clone();
    async move { Ok(json!({ "path": payload["path"] })) }
})
    .title("Create worktree")
    .description("Create a session for an existing worktree")
    .params(vec![
        OperationParam::string("path")
            .title("Worktree path")
            .placeholder("/Users/me/src/project-feature")
            .required(),
        OperationParam::select("mode", &[("worktree", "Worktree"), ("clone", "Clone")])
            .default_value("worktree"),
        OperationParam::boolean("reuse").default_value("false"),
    ])
```

Use it through `.operation(BackendOperation::mutation(...))` on `Addon`.
`OperationParam` supports `string`, `textarea`, `number`, `integer`,
`boolean`, `select` (with `(value, label)` choices), and `path` (a plain
string rendered with a directory picker), plus `title`, `description`,
`placeholder`, `default_value`, and `required`. The handler
still receives the payload as JSON; the schema is presentation metadata and is
validated by the host (non-empty unique names, select choices, and defaults
matching their type).

An operation may also return clickable follow-up actions in its result:

```json
{
  "actions": [
    {
      "label": "feature/x",
      "description": "feature/x · /src/project-feature-x",
      "operation": "open_worktree",
      "kind": "mutation",
      "params": { "path": "/src/project-feature-x" }
    }
  ]
}
```

`operation` names another operation of the same add-on, which the client runs
with the same target and the given `params` when the row is clicked.

The manifest exposes these under `[[query.params]]` / `[[mutation.params]]`
(and `[[pane.query.params]]` / `[[pane.mutation.params]]`), with
`[[…params.choice]]` entries for `select` parameters. Clients that do not
render forms can continue sending raw JSON params.

Backend handlers receive a `BackendRequest` with:

- `cwd` — host-resolved session working directory for `session` scope, empty for
  `server` scope;
- `payload` — parsed JSON payload; `raw` — original bytes;
- `context.caller` — host-authenticated user UUID and role (never payload data);
- `context.session_id` — present only for `session` scope.

Discovery through `GET /api/addon/{addon_id}/manifest` exposes `scope`,
`requires_instance` (pane operations only), and the qualified pane id. Operation
targets are explicit: `server`, `session { session_id }`, or `pane { pane, pane_id? }`.
The host validates manifest declarations, sessions, pane ownership/kind, and
kind-only vs instance requirements before dispatch. See
[`zem-backend-addon-contract.md`](../../zem-backend-addon-contract.md) for the
full request/response and error contract.

Add-on operations also run through Zem's existing task runner and scheduler via
a task executor stored with a task:

```json
{
  "session_id": 1,
  "name": "nightly-index",
  "script": "",
  "executor": {
    "type": "addon_operation",
    "addon_id": "com.example.backend",
    "operation": "refresh_index",
    "kind": "mutation",
    "scope": "server",
    "params": "{}"
  },
  "schedule": { "type": "interval", "every_seconds": 3600, "next_run_at": "2026-01-01T00:00:00Z" }
}
```

Scheduled runs keep the schedule owner's identity, enforce the same concurrency
limit and per-task active-run exclusion as script tasks, record output/status in
task run history, and can be cancelled through `POST /api/task/cancel`.

## Statuses

`Status::new(id)` with `.title(...)`, `.icon(...)`, `.description(...)`,
`.location(...)`, `.read_only()`, `.requires_write(bool)`, and
`.on_execute(f)`. Execute handlers return a `StatusExecuteResponse`:

- `StatusExecuteResponse::open_pane("hello")` — open a pane of that type
- `StatusExecuteResponse::open_pane_with_params("hello", json!({...}))`
- `.focus_existing()` / `.force_create()`

Statuses can be updated at runtime with `ctx.set_status_item(...)` — this is how the
notes addon pushes a live select of saved notes into its `open_note` status.

## Talking to the host: `AddonContext`

Handlers receive an `AddonContext` (`Clone`, cheap, safe to hold across awaits).
It talks to the host's internal service socket and offers:

| Method | Purpose |
| --- | --- |
| `get_settings` / `set_settings` | Panel values for this addon |
| `get_data` / `append_data` / `set_pane_data` | Per-pane byte storage |
| `get_global_data` / `set_global_data` | Per-addon global storage |
| `set_status`, `set_extra`, `set_temp_name`, `set_temp_icon`, `set_cwd` | Update the pane's frame |
| `set_status_item` | Push a runtime status item (with a `view` and an `action` command) |
| `set_pane_collection` | Move a pane between collections |
| `notify` | Show a host notification |
| `notify_if_unfocused` | Show a notification only while its pane is unfocused |
| `notify_status` | Replace the pane's single status notification (unfocused only; an empty title clears it; focusing the pane clears it too) |
| `broadcast_event(event, payload)` | Broadcast a custom event to every connected web client (relayed as `addon_event`) |
| `get_host_info` | Read the running Zem version, addon protocol version, and capabilities |
| `close_pane` | Close a pane through the host's layout engine |
| `validate_path_access` | Check a path against the authenticated caller's access rules |
| `create_session(name, cwd)` | Ask the host to create a session for an existing absolute directory (requires the `workspace.create_session` capability) |
| `create_tab(session_id, name, cwd, pane)` | Ask the host to open a tab in a session, rooted at an existing absolute cwd, optionally with an initial pane kind (requires the `workspace.create_tab` capability) |

Requests are serialized over one persistent connection. Each request has a
bounded deadline; transport failures reconnect on the next call, but an
in-flight request is never transparently replayed because the mutation may
already have executed.

Addons that use newer host APIs declare them with `.require_zem_capability(...)`.
Current host capabilities are `notification.unfocused`,
`workspace.create_session` and `workspace.create_tab` (narrow host-owned session
and tab creation for workspace and worktree workflows). Zem checks requirements and the manifest's minimum
Zem/protocol versions before install, update, startup, and hot load.
`ctx.get_host_info()` is also available for runtime decisions when behavior can
adapt to the host instead of requiring a fixed capability.

## Lifecycle and environment

The host spawns each addon with these variables:

| Variable | Purpose |
| --- | --- |
| `ADDON_SOCKET` | Path the addon must listen on for host → addon commands |
| `ADDON_DB_ENDPOINT` | Host service socket (`unix://…`) for addon → host calls |
| `ADDON_ID` | This addon's id |
| `ADDON_LOG_LEVEL` | Initial tracing filter; reloaded when the host broadcasts `log_level_changed` |

`init` also:

- exits early and prints the manifest when run with `--generate-manifest`;
- watches the parent process and terminates when the host dies (Linux `prctl`,
  macOS `kqueue`), so addons are never orphaned;
- forwards `tracing` output to the host's log stream;
- fires the `startup` event, then accepts connections.

## Related crates

- [`zem-addon-protocol`](https://crates.io/crates/zem-addon-protocol) — the
  underlying wire protocol (re-exported here as `AddonError` / `OutputEvent`).

## License

MIT
