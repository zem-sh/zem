# zem-addon-protocol

The wire protocol shared by the [zem](https://github.com/zem-sh/zem) host and its
addons: request/response JSON messages over line-delimited Unix sockets.

This crate is the single implementation of that protocol, used by both sides:

- the **zem host** (`JsonClient`) to send commands to addon processes, and
- **addons** (`JsonClient`, via `zem-addon-sdk`'s `AddonContext`) to call host
  services.

Addon authors normally do not depend on this crate directly — use
[`zem-addon-sdk`](https://crates.io/crates/zem-addon-sdk), which builds this
protocol into a pane/action/event framework and re-exports `AddonError` and
`OutputEvent`.

## Contents

| Module | Purpose |
| --- | --- |
| `message` | The `JsonMessage` envelope, `AddonError`, the host error-code constants, and `OutputEvent` |
| `framing` | Line-delimited framing: `read_message`, `write_message`, `read_output_event`, `write_output_event` |
| `client` | `JsonClient`: a reconnecting request/response client with request-id matching and output-event subscriptions |

## Envelope

Every request and response is one JSON object per line:

```json
{"id": 1, "method": "on_create", "params": {"pane_id": 7}}
{"id": 1, "result": {"ok": true}}
{"id": 2, "error": {"code": 3, "message": "unknown operation"}}
```

Notifications leave the request id unset. Pane output uses its own framing on a
dedicated connection: `OutputEvent { data: Vec<u8>, exited: bool }` frames
carrying raw bytes plus a process-exit marker.

## Error codes

Codes `1`–`9` (`ERR_INTERNAL` … `ERR_PERMISSION_DENIED`) are reserved for the host
and SDK. Addons start their own codes at `ERR_ADDON_BASE` (`100`), so a client can
switch on a numeric code instead of parsing free-form text.

## License

MIT
