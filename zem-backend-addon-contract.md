# Zem backend add-on contract — Phase 1

Status: design contract for subsequent implementation; no runtime changes in Phase 1.

## Goal and boundaries

An installed add-on can contribute server features callable by any Zem client without defining or opening a pane. Use the existing add-on package, native process runtime, manifest, SDK, and REST API.

Zem owns authentication, permissions, core database invariants, session/tab/pane identities, transport, and task execution. Add-ons own feature logic, integrations, and their own data. Panes, layouts, and actions remain optional contributions. Installed add-ons remain trusted native code running as the server user; scope and metadata are not a sandbox or tenant-isolation mechanism.

No new plugin runtime, arbitrary HTTP routes, core SQL access, marketplace, payload-schema framework, or scheduler is introduced by this contract.

## 1. Operation declarations

Add top-level `query` and `mutation` lists to the add-on manifest and matching SDK registration methods. Each top-level operation declares one scope: `server` or `session`. Existing pane queries/mutations remain genuinely pane-scoped, not compatibility aliases.

Illustrative manifest syntax for implementation:

```toml
[[query]]
name = "repository_status"
description = "Read the repository status for a session"
scope = "session"

[[mutation]]
name = "refresh_index"
description = "Refresh this add-on's index"
scope = "server"
```

An operation's identity is `(addon_id, kind, scope, pane_kind_if_applicable, name)`. Reject duplicate identities during manifest validation and SDK registration. The same name may exist in different scopes or kinds. Pane identities remain qualified as `<addon_id>:<pane_name>`.

For pane declarations, add a required `requires_instance` boolean: true for instance-state operations; false for operations that legitimately need only a pane kind. Update all maintained declarations explicitly rather than introducing legacy defaults or fallback dispatch.

Queries require Read permission; mutations require Write. A query declaration is a behavioral promise from trusted add-on code, not enforcement against filesystem/network side effects. Scope does not automatically imply Admin permission.

## 2. Client request: explicit target

Reuse:

- `POST /api/addon/{addon_id}/queries/{operation}`
- `POST /api/addon/{addon_id}/mutations/{operation}`

Replace independent optional `pane`/`pane_id` fields with a required tagged `target`. Retain the current optional string `params` channel to avoid an unrelated payload conversion.

```json
{"target":{"scope":"server"},"params":"{}"}
```

```json
{"target":{"scope":"session","session_id":42},"params":"{}"}
```

```json
{"target":{"scope":"pane","pane":"sh.zem.base:terminal","pane_id":7},"params":"{}"}
```

A kind-only pane operation omits `pane_id`; it is accepted only when the declaration has `requires_instance = false`. No zero-ID sentinel. Reject unknown target fields, invalid/nonpositive IDs, contradictory target fields, undeclared operations, and scope mismatch before dispatch.

Resolve the URL's add-on ID exactly. Never fall back from an unknown add-on to a pane provider. Never infer the requested session from server/client focus.

## 3. Host-resolved execution context

The host validates the target and builds metadata separately from user payload:

- `caller`: authenticated user UUID and role, constructed from `AuthUser`; never a credential or client-selected identity.
- `target`: validated scope and qualified pane identity where applicable.
- `session_id`: present for session and pane-instance targets; absent for server and kind-only pane targets.
- `pane_id`: present only for a validated pane-instance target.
- `cwd`: optional host-resolved effective session directory; absent for server and kind-only pane targets.

For a pane instance, verify the stored pane belongs to the exact add-on and matches the declared pane kind, then derive its session through pane → tab → session. Scope does not add session ownership ACLs to Zem's existing shared-state model.

For a session, require an existing record. Resolve cwd using manual cwd → temporary cwd → base directory. Preserve the distinction between a missing record, a database failure, and an existing session with no cwd. An operation needing a repository may reject absent cwd with an add-on-specific error.

Do not inject `session_id` or identity into `params`. A payload containing `user_uuid`, `role`, `cwd`, or `session_id` remains untrusted feature input; it cannot override execution context. Pass metadata alongside the existing encoded raw payload on the socket and expose it as typed request context in the SDK. Preserve raw bytes and current JSON interpretation behavior without lossy rewriting.

Never forward bearer tokens or other authentication secrets. Any host authorization helper used by a handler must rely on host-bound caller context, not a payload-selected UUID. This reduces confused-deputy risk; it does not restrict malicious trusted native add-ons.

## 4. Discovery and responses

Extend operation records returned by the existing add-on manifest API with `scope` and, for pane operations, `requires_instance` and qualified pane identity. Top-level operation records have no pane. Discovery, manifest validation, manager dispatch, and SDK registration must agree on identities.

Keep the existing operation response envelope and coded `AddonError` system. Use HTTP authentication/authorization failures and request/target validation errors before dispatch; preserve coded add-on/transport failures once dispatched. Reuse existing codes for unknown operation, invalid payload, unavailable process, unsupported operation, permission denial, and timeout rather than creating a parallel error framework.

Malformed response encoding must not become an empty successful result. A timeout means the outcome may be unknown; it does not prove that a mutation stopped or had no effects. Do not transparently replay a non-idempotent mutation after a lost reply.

## 5. Actions, events, and lifecycle

Backend operations return feature results; they are not UI actions. Existing pane lifecycle, terminal input/output, and serving contracts are outside this change.

Global actions remain separate optional UI-facing contributions. When implementing shared execution context, update actions to use explicit targets and trusted caller metadata too; remove focused-session fallback rather than retaining a legacy path. Action result presentation remains unchanged.

Startup workers and observational event handlers remain available. Events are not durable workflow jobs and do not inherit an interactive caller merely because they contain user-like fields. Phase 2 must bound request execution and observational event delivery; it must not silently turn synchronous layout/lifecycle calls into best-effort events.

Scheduled add-on operations and narrow workspace host commands are future phases, not prerequisites for a basic backend query.

## 6. Implementation map

| Area | Required follow-up |
| --- | --- |
| `crates/zem/src/addon_manager/manifest.rs` | Top-level operations, explicit scopes, pane instance requirement, identity validation |
| `crates/zem-addon-sdk/src/builders.rs` and `manifest.rs` | Registration methods, typed context, matching generated declarations |
| `crates/zem/src/api/api_types.rs` and `addon.rs` | Tagged targets, trusted metadata, exact target resolution, discovery |
| `crates/zem/src/addon_manager/commands.rs` | Typed identity dispatch; remove pane-provider fallback |
| `crates/zem-addon-sdk/src/init.rs` and `server.rs` | Matching registrations and backend dispatch without fake pane values |
| `crates/zem-addon-protocol` | Shared wire context and coordinated protocol version change |
| Maintained operation/action clients and base add-on | Explicit targets and declarations; use trusted context instead of payload identity/session fields |

Implement the contract as one coordinated protocol change, updating maintained consumers. Do not add backward-compatibility shims. Request deadlines, transport replay policy, and event bounds are Phase 2 work; backend registration and invocation are Phase 3 work.

## 7. Acceptance criteria for implementation

- A server-scoped query runs in an add-on declaring no panes.
- A session-scoped query works with an explicit session and no open pane.
- Pane-instance and explicitly kind-only operations both work without zero-ID sentinels.
- Read-only callers cannot invoke mutations; payload identity cannot override authenticated context.
- Missing sessions, foreign/mismatched panes, scope mismatch, and duplicate declarations fail clearly.
- Existing sessions without cwd remain distinguishable from missing sessions or database errors.
- Identical names across distinct scopes/kinds dispatch correctly and match discovery.
- Raw payload bytes survive dispatch; host metadata never rewrites feature payloads.
- Slow/crashed add-ons produce bounded outcomes after Phase 2; lost replies never silently duplicate mutations.
- Maintained callers compile and tests cover the coordinated protocol change; no reload or rebuild is implied by Phase 1.

## Current-source anchors

- Pane-only declarations: `crates/zem/src/addon_manager/manifest.rs:110`; SDK requires a pane name at `crates/zem-addon-sdk/src/server.rs:299`.
- Current optional request fields: `crates/zem/src/api/api_types.rs:197`.
- Existing operation endpoints and shared dispatcher: `crates/zem/src/api/addon.rs:474`, `:496`, `:520`.
- Current session injection: `crates/zem/src/api/addon.rs:541`, `:643`; focused action fallback at `:340`.
- Effective cwd precedence: `crates/zem/src/api/helpers.rs:124`.
- SDK add-on definition lacks top-level operations: `crates/zem-addon-sdk/src/builders.rs:734`.
- Existing error codes: `crates/zem-addon-protocol/src/message.rs:14`.
