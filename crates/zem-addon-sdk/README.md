# zem-addon-sdk

Build addons for [zem](https://github.com/zem-sh/zem): panes, status-bar actions,
app-event handlers, config fields, and access to host services (settings, storage,
notifications, pane control) — all over a JSON Unix-socket protocol.

An addon is a normal executable. The zem host spawns it, talks to it over a Unix
socket, and owns its lifecycle: when the host exits, the addon exits with it.

## Install

```sh
cargo add zem-addon-sdk
cargo add tokio --features macros,rt-multi-thread
cargo add serde_json
```

Linux and macOS are supported.

## Quickstart

The addon binary should be named `addon` and call `init` with an `Addon`:

```rust
use serde_json::json;
use zem_addon_sdk::{init, Action, ActionExecuteResponse, Addon, Pane};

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
        .action(
            Action::new("hello_open")
                .read_only()
                .title("Open hello pane")
                .icon("nerd:hand-wave")
                .location("statusbar-right")
                .on_execute(|_req, _ctx| async move {
                    Ok(ActionExecuteResponse::open_pane("hello"))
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
| `pane(Pane)` | Declare a pane type |
| `layout(Layout)` | Declare a layout engine (`layout_init` / `apply` / `place` / `remove` / `present`) |
| `action(Action)` | Declare a global action (command palette / status bar) |
| `event(Event)` | Handle a host event (`cwd_changed`, `log_level_changed`, …) |
| `config(ConfigField)` | Expose a setting to the user |
| `collection(id, name)` | Register a pane collection (enabled by default) |
| `collection_with_default_enabled(id, name, bool)` | Register a pane collection with an initial enabled state |
| `on_startup(f)` | Run once when the addon starts |

## Panes

`Pane::new(name)` with optional `.icon(...)` and `.collection(...)`, plus handlers:

- `.query(name, f)` / `.mutation(name, f)` — request/response operations the
  client calls; handlers receive `(OperationRequest, AddonContext)` and return
  `serde_json::Value`. The host injects `session_id` into the
  payload of every operation.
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

`OperationRequest` carries `pane_id`, `pane`, `cwd` (resolved through
pane → tab → session), the parsed `payload`, and the raw bytes.

## Actions

`Action::new(id)` with `.title(...)`, `.icon(...)`, `.description(...)`,
`.location(...)`, `.read_only()`, `.requires_write(bool)`, and
`.on_execute(f)`. Execute handlers return an `ActionExecuteResponse`:

- `ActionExecuteResponse::open_pane("hello")` — open a pane of that type
- `ActionExecuteResponse::open_pane_with_params("hello", json!({...}))`
- `.focus_existing()` / `.force_create()`

Actions can be updated at runtime with `ctx.set_action(...)` — this is how the
notes addon pushes a live select of saved notes into its `open_note` action.

## Talking to the host: `AddonContext`

Handlers receive an `AddonContext` (`Clone`, cheap, safe to hold across awaits).
It talks to the host's internal service socket and offers:

| Method | Purpose |
| --- | --- |
| `get_settings` / `set_settings` | Panel values for this addon |
| `get_data` / `append_data` / `set_pane_data` | Per-pane byte storage |
| `get_global_data` / `set_global_data` | Per-addon global storage |
| `set_status`, `set_extra`, `set_temp_name`, `set_temp_icon`, `set_cwd` | Update the pane's frame |
| `set_action` | Push a runtime action (with a `view` and an `action` command) |
| `set_pane_collection` | Move a pane between collections |
| `notify` | Show a host notification |
| `notify_if_unfocused` | Show a notification only while its pane is unfocused |
| `notify_status` | Replace the pane's single status notification (unfocused only; an empty title clears it; focusing the pane clears it too) |
| `get_host_info` | Read the running Zem version, addon protocol version, and capabilities |
| `close_pane` | Close a pane through the host's layout engine |
| `validate_path_access` | Check a path against the server's sandbox rules |

Requests are serialized over one persistent connection and reconnected
transparently on failure.

Addons that use newer host APIs should declare them with
`.require_zem_capability("notification.unfocused")`. Zem checks those
requirements and the manifest's minimum Zem/protocol versions before install,
update, startup, and hot load. `ctx.get_host_info()` is also available for
runtime decisions when behavior can adapt to the host instead of requiring a
capability.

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
