use base64::Engine;
use futures_util::FutureExt;
use std::collections::HashMap;
use std::future::Future;
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader as AsyncBufReader};
use tokio::net::UnixStream;

use zem_addon_protocol::framing::{
    read_input_request, read_message, write_message, write_output_event, INPUT_FRAME_KIND,
};
use zem_addon_protocol::{AddonError, BinaryInputRequest, ExecutionContext, JsonMessage};

use crate::builders::{
    AppEventHandler, BackendOperationHandler, BackendRequest, StatusHandler, StatusRequest,
    OnCreate, OnDestroy, OnResize, OperationHandler, OperationRequest, SubscribeOutput,
};
use crate::context::AddonContext;

// ---------------------------------------------------------------------------
// Panic isolation
//
// Handlers run user-supplied add-on code. A panic must never abort the add-on
// process (release profile uses `panic = "abort"`, which would kill every
// other pane served by this add-on). Every dispatched future is therefore
// caught at the boundary and converted into a structured `AddonError` so only
// the offending request fails.
// ---------------------------------------------------------------------------

/// Await `fut`, converting any panic inside it into `AddonError::handler_panic`.
async fn catch_panic<F, T>(fut: F) -> Result<T, AddonError>
where
    F: Future<Output = Result<T, AddonError>> + Send,
{
    let out = std::panic::AssertUnwindSafe(fut).catch_unwind().await;
    match out {
        Ok(result) => result,
        Err(payload) => {
            let detail = if let Some(s) = payload.downcast_ref::<&str>() {
                s.to_string()
            } else if let Some(s) = payload.downcast_ref::<String>() {
                s.clone()
            } else {
                "addon handler panicked".to_string()
            };
            tracing::error!("addon handler panicked: {}", detail);
            Err(AddonError::code(
                zem_addon_protocol::ERR_HANDLER_PANIC,
                format!("addon handler panicked: {}", detail),
            ))
        }
    }
}

// ---------------------------------------------------------------------------
// JSON helpers
// ---------------------------------------------------------------------------

fn decode_execution_request(
    v: &serde_json::Value,
) -> Result<
    (
        Vec<u8>,
        serde_json::Value,
        zem_addon_protocol::ExecutionContext,
    ),
    AddonError,
> {
    let context = json_execution_context(v)?;
    let raw = base64::engine::general_purpose::STANDARD
        .decode(v.get("payload").and_then(|v| v.as_str()).unwrap_or(""))
        .map_err(|e| AddonError::invalid_payload(format!("invalid payload encoding: {e}")))?;
    let payload = serde_json::from_slice(&raw).unwrap_or(serde_json::Value::Null);
    Ok((raw, payload, context))
}

fn json_execution_context(
    v: &serde_json::Value,
) -> Result<zem_addon_protocol::ExecutionContext, AddonError> {
    serde_json::from_value(
        v.get("context")
            .cloned()
            .ok_or_else(|| AddonError::invalid_payload("host execution context is required"))?,
    )
    .map_err(|e| AddonError::invalid_payload(format!("invalid host execution context: {e}")))
}

fn json_pane_id(v: &serde_json::Value) -> i32 {
    v.get("pane_id").and_then(|x| x.as_i64()).unwrap_or(0) as i32
}

fn json_optional_pane_id(v: &serde_json::Value) -> Option<i32> {
    v.get("pane_id")
        .and_then(|x| x.as_i64())
        .filter(|id| *id > 0)
        .map(|id| id as i32)
}

fn operation_response(
    result: Result<serde_json::Value, AddonError>,
) -> Result<serde_json::Value, AddonError> {
    match result {
        Ok(v) => {
            let out = serde_json::to_vec(&v).map_err(|e| {
                AddonError::internal(format!("failed to serialize response: {}", e))
            })?;
            Ok(serde_json::json!({
                "is_final": true,
                "payload": base64::engine::general_purpose::STANDARD.encode(&out),
                "error": "",
            }))
        }
        Err(e) => Ok(serde_json::json!({
            "is_final": true,
            "payload": "",
            "error": serde_json::to_value(&e).unwrap_or(serde_json::Value::Null),
        })),
    }
}

fn json_str(v: &serde_json::Value, key: &str) -> String {
    v.get(key)
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string()
}

fn json_extra(v: &serde_json::Value) -> serde_json::Value {
    v.get("extra")
        .and_then(|x| {
            if x.is_string() {
                serde_json::from_str(x.as_str()?).ok()
            } else {
                Some(x.clone())
            }
        })
        .unwrap_or(serde_json::Value::Object(serde_json::Map::new()))
}

#[cfg(test)]
mod caller_context_tests {
    use super::*;
    use zem_addon_protocol::{CallerContext, CallerRole, ExecutionContext};

    #[test]
    fn payload_cannot_spoof_host_context_and_raw_json_is_preserved() {
        let raw = b" { \"user_uuid\": \"spoof\", \"role\": \"admin\", \"session_id\": 999, \"context\": {\"caller\":null} }\n";
        let trusted = ExecutionContext {
            caller: Some(CallerContext {
                user_uuid: "authenticated".into(),
                role: CallerRole::ReadOnly,
            }),
            session_id: Some(42),
        };
        let wire = serde_json::json!({
            "payload": base64::engine::general_purpose::STANDARD.encode(raw),
            "context": trusted,
        });
        let (decoded, payload, context) = decode_execution_request(&wire).unwrap();
        assert_eq!(decoded, raw);
        assert_eq!(payload["user_uuid"], "spoof");
        assert_eq!(payload["session_id"], 999);
        assert_eq!(context, trusted);
    }

    #[test]
    fn binary_input_preserves_bytes_and_internal_call_has_no_caller() {
        let raw = [0, 255, 27, 13, 10];
        let wire = serde_json::json!({
            "payload": base64::engine::general_purpose::STANDARD.encode(raw),
            "context": { "caller": null, "session_id": 42 },
        });
        let (decoded, payload, context) = decode_execution_request(&wire).unwrap();
        assert_eq!(decoded, raw);
        assert!(payload.is_null());
        assert!(context.caller.is_none());
        assert_eq!(context.session_id, Some(42));
    }

    #[tokio::test]
    async fn path_authorization_rejects_internal_calls_without_contacting_host() {
        let ctx = AddonContext::new("/nonexistent-caller-context-test.sock", "base");
        let error = ctx.validate_path_access("/", None).await.unwrap_err();
        assert_eq!(error.to_string(), "authenticated caller is required");
    }

    #[test]
    fn payload_context_does_not_substitute_for_missing_host_metadata() {
        let wire = serde_json::json!({
            "payload": base64::engine::general_purpose::STANDARD.encode(b"{\"caller\":{\"user_uuid\":\"spoof\",\"role\":\"admin\"}}"),
        });
        assert_eq!(
            decode_execution_request(&wire).unwrap_err().code,
            zem_addon_protocol::ERR_INVALID_PAYLOAD
        );
    }
}

// ---------------------------------------------------------------------------
// PaneLifecycle (internal)
// ---------------------------------------------------------------------------

pub(crate) struct PaneLifecycle {
    pub on_create: Option<OnCreate>,
    pub on_destroy: Option<OnDestroy>,
    pub on_resize: Option<OnResize>,
    pub subscribe_output: Option<SubscribeOutput>,
}

impl Clone for PaneLifecycle {
    fn clone(&self) -> Self {
        Self {
            on_create: self.on_create.clone(),
            on_destroy: self.on_destroy.clone(),
            on_resize: self.on_resize.clone(),
            subscribe_output: self.subscribe_output.clone(),
        }
    }
}

// ---------------------------------------------------------------------------
// JsonServer (internal)
// ---------------------------------------------------------------------------

pub(crate) struct JsonServer {
    pub queries: HashMap<String, OperationHandler>,
    pub mutations: HashMap<String, OperationHandler>,
    pub backend_queries: HashMap<String, BackendOperationHandler>,
    pub backend_mutations: HashMap<String, BackendOperationHandler>,
    pub statuses: HashMap<String, StatusHandler>,
    pub input_handlers: HashMap<String, crate::builders::InputHandler>,
    pub pane_lifecycle: HashMap<String, PaneLifecycle>,
    pub pane_collections: HashMap<String, String>,
    pub app_events: HashMap<String, AppEventHandler>,
    pub layouts: HashMap<String, crate::builders::Layout>,
    pub ctx: AddonContext,
    pub panes: Arc<Mutex<HashMap<i32, String>>>,
    pub log_level_handle: tracing_subscriber::reload::Handle<
        tracing_subscriber::EnvFilter,
        tracing_subscriber::Registry,
    >,
}

impl JsonServer {
    pub async fn handle_message(&self, msg: JsonMessage) -> JsonMessage {
        let method = match &msg.method {
            Some(m) => m.as_str(),
            None => return JsonMessage::error(msg.id, AddonError::internal("missing method")),
        };

        let params = msg.params.unwrap_or(serde_json::Value::Null);
        let result = match method {
            "on_create" => self.handle_on_create(&params).await,
            "on_destroy" => self.handle_on_destroy(&params).await,
            "on_resize" => self.handle_on_resize(&params).await,
            "on_app_event" => self.handle_on_app_event(&params).await,
            "layout_init" | "layout_apply" | "layout_place" | "layout_remove"
            | "layout_present" => self.handle_layout(method, &params).await,
            "execute_pane_operation" => self.handle_execute_pane_operation(&params).await,
            "execute_backend_operation" => self.handle_execute_backend_operation(&params).await,
            "execute_status" => self.handle_execute_status(&params).await,
            "write_input" => self.handle_write_input(&params).await,
            _ => Err(AddonError::code(
                zem_addon_protocol::ERR_UNKNOWN_METHOD,
                format!("unknown method: {}", method),
            )),
        };

        match result {
            Ok(r) => JsonMessage::response(msg.id, r),
            Err(e) => JsonMessage::error(msg.id, e),
        }
    }

    async fn handle_on_create(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, AddonError> {
        let pane_id = json_pane_id(params);
        let pane = json_str(params, "pane");
        let cwd = json_str(params, "cwd");
        let extra = json_extra(params);

        tracing::info!("on_create pane {}", pane_id);

        let collection = self
            .pane_collections
            .get(&pane)
            .cloned()
            .unwrap_or_default();
        self.panes.lock().unwrap().insert(pane_id, pane.clone());

        // The handler is awaited before responding so the host only continues to
        // `subscribe_output` once the pane is fully initialized.
        if let Some(lc) = self.pane_lifecycle.get(&pane) {
            if let Some(on_create) = &lc.on_create {
                catch_panic(on_create(pane_id, &cwd, &extra, &self.ctx)).await?;
            }
        }

        Ok(serde_json::json!({ "extra": "", "collection": collection }))
    }

    async fn handle_on_destroy(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, AddonError> {
        let pane_id = json_pane_id(params);
        let pane = json_str(params, "pane");
        let reason = json_str(params, "reason");

        tracing::info!("on_destroy pane {} ({})", pane_id, reason);

        self.panes.lock().unwrap().remove(&pane_id);
        if let Some(lc) = self.pane_lifecycle.get(&pane) {
            if let Some(on_destroy) = &lc.on_destroy {
                catch_panic(on_destroy(pane_id, &reason, &self.ctx)).await?;
            }
        }

        Ok(serde_json::Value::Null)
    }

    async fn handle_on_resize(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, AddonError> {
        let pane_id = json_pane_id(params);
        let pane = json_str(params, "pane");
        let cols = params.get("cols").and_then(|v| v.as_u64()).unwrap_or(0) as u16;
        let rows = params.get("rows").and_then(|v| v.as_u64()).unwrap_or(0) as u16;
        let width_px = params.get("width_px").and_then(|v| v.as_u64()).unwrap_or(0) as u16;
        let height_px = params
            .get("height_px")
            .and_then(|v| v.as_u64())
            .unwrap_or(0) as u16;

        tracing::info!("on_resize pane {} -> {}x{}", pane_id, cols, rows);

        if let Some(lc) = self.pane_lifecycle.get(&pane) {
            if let Some(on_resize) = &lc.on_resize {
                catch_panic(on_resize(
                    pane_id, cols, rows, width_px, height_px, &self.ctx,
                ))
                .await?;
            }
        }

        Ok(serde_json::Value::Null)
    }

    async fn handle_on_app_event(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, AddonError> {
        let event_type = json_str(params, "event_type");
        let payload = params
            .get("payload")
            .cloned()
            .unwrap_or(serde_json::Value::Null);

        // Built-in handling for the host log level so this add-on's verbosity
        // follows the host. Runs before user handlers so they see the new level.
        if event_type == "log_level_changed" {
            if let Some(level) = payload.get("level").and_then(|v| v.as_str()) {
                if let Ok(filter) = tracing_subscriber::EnvFilter::try_new(level) {
                    let _ = self.log_level_handle.reload(filter);
                }
            }
        }

        if let Some(handler) = self.app_events.get(&event_type) {
            if let Err(e) = catch_panic(handler(&payload, &self.ctx)).await {
                tracing::warn!(event_type = %event_type, error = %e, "app event handler failed");
                return Err(e);
            }
        }

        Ok(serde_json::Value::Null)
    }

    async fn handle_layout(
        &self,
        method: &str,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, AddonError> {
        let name = json_str(params, "layout");
        let layout = self.layouts.get(&name).ok_or_else(|| {
            AddonError::not_supported(format!("layout engine '{name}' is not registered"))
        })?;
        let handler = match method {
            "layout_init" => layout.on_init.clone(),
            "layout_apply" => layout.on_apply.clone(),
            "layout_place" => layout.on_place.clone(),
            "layout_remove" => layout.on_remove.clone(),
            "layout_present" => layout.on_present.clone(),
            _ => None,
        };
        let handler = handler.ok_or_else(|| {
            AddonError::not_supported(format!("{method} is not implemented for layout '{name}'"))
        })?;
        catch_panic(handler(params, &self.ctx)).await
    }

    async fn handle_execute_pane_operation(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, AddonError> {
        let pane_id = json_optional_pane_id(params);
        let pane = json_str(params, "pane");
        let operation = json_str(params, "operation");
        let kind = json_str(params, "kind");
        let cwd = json_str(params, "cwd");
        let (raw, payload, context) = decode_execution_request(params)?;

        if pane.is_empty() {
            return Err(AddonError::invalid_payload(
                "pane is required for pane operations",
            ));
        }
        let key = format!("{}.{}", pane, operation);
        let handler = match kind.as_str() {
            "query" => self.queries.get(&key).cloned(),
            "mutation" => self.mutations.get(&key).cloned(),
            _ => None,
        };
        let handler = handler.ok_or_else(|| AddonError::unknown_operation(&key))?;

        let req = OperationRequest {
            pane_id,
            pane: &pane,
            cwd: &cwd,
            payload: &payload,
            raw: &raw,
            context: &context,
        };

        operation_response(catch_panic(handler(&req, &self.ctx)).await)
    }

    async fn handle_execute_backend_operation(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, AddonError> {
        let operation = json_str(params, "operation");
        let kind = json_str(params, "kind");
        let scope = json_str(params, "scope");
        let cwd = json_str(params, "cwd");
        let (raw, payload, context) = decode_execution_request(params)?;

        if scope != "server" && scope != "session" {
            return Err(AddonError::invalid_payload(
                "scope must be 'server' or 'session'",
            ));
        }
        let key = format!("{}.{}", scope, operation);
        let handler = match kind.as_str() {
            "query" => self.backend_queries.get(&key).cloned(),
            "mutation" => self.backend_mutations.get(&key).cloned(),
            _ => None,
        };
        let handler = handler.ok_or_else(|| AddonError::unknown_operation(&key))?;
        let request = BackendRequest {
            cwd: &cwd,
            payload: &payload,
            raw: &raw,
            context: &context,
        };

        operation_response(catch_panic(handler(&request, &self.ctx)).await)
    }

    async fn handle_execute_status(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, AddonError> {
        let cwd = json_str(params, "cwd");
        let (raw, payload, context) = decode_execution_request(params)?;
        let status = json_str(params, "status");
        let handler = self
            .statuses
            .get(&status)
            .cloned()
            .ok_or_else(|| AddonError::unknown_status(&status))?;
        let request = StatusRequest {
            pane_id: json_optional_pane_id(params),
            cwd: &cwd,
            payload: &payload,
            raw: &raw,
            context: &context,
        };
        let response = catch_panic(handler(&request, &self.ctx)).await?;
        Ok(serde_json::to_value(response).map_err(|e| AddonError::internal(e.to_string()))?)
    }

    async fn handle_write_input(
        &self,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, AddonError> {
        let pane_id = json_optional_pane_id(params);
        let pane = json_str(params, "pane");
        let cwd = json_str(params, "cwd");
        let (raw, payload, context) = decode_execution_request(params)?;
        self.dispatch_write_input(pane_id, &pane, &cwd, &raw, &payload, &context)
            .await
    }

    async fn handle_binary_input(
        &self,
        request: BinaryInputRequest,
    ) -> JsonMessage {
        let result = async {
            let meta = request.meta;
            self.dispatch_write_input(
                Some(meta.pane_id),
                &meta.pane,
                &meta.cwd,
                &request.data,
                &serde_json::Value::Null,
                &meta.context,
            )
            .await
        }
        .await;
        match result {
            Ok(result) => JsonMessage::response(Some(request.id), result),
            Err(error) => JsonMessage::error(Some(request.id), error),
        }
    }

    async fn dispatch_write_input(
        &self,
        pane_id: Option<i32>,
        pane: &str,
        cwd: &str,
        raw: &[u8],
        payload: &serde_json::Value,
        context: &ExecutionContext,
    ) -> Result<serde_json::Value, AddonError> {
        let pane_id = pane_id
            .ok_or_else(|| AddonError::invalid_payload("pane_id is required for input"))?;
        let handler = self.input_handlers.get(pane).cloned().ok_or_else(|| {
            AddonError::not_supported(format!("input is not supported for pane '{}'", pane))
        })?;
        let request = OperationRequest {
            pane_id: Some(pane_id),
            pane,
            cwd,
            payload,
            raw,
            context,
        };
        catch_panic(handler(&request, &self.ctx)).await?;
        Ok(serde_json::json!({ "ok": true }))
    }

    async fn forward_output_events(
        &self,
        params: serde_json::Value,
        writer: &mut (impl AsyncWriteExt + Unpin),
    ) -> Result<(), AddonError> {
        let pane_id = json_pane_id(&params);

        let pane_name = {
            let panes = self.panes.lock().unwrap();
            panes.get(&pane_id).cloned().unwrap_or_default()
        };

        let subscribe = self
            .pane_lifecycle
            .get(&pane_name)
            .and_then(|lc| lc.subscribe_output.clone())
            .ok_or_else(|| AddonError::not_supported("subscribe_output not implemented"))?;

        let mut rx = subscribe(pane_id, &self.ctx).await?;

        while let Some(event) = rx.recv().await {
            // Output streams as binary frames, not line-delimited JSON arrays —
            // terminal PTY chunks are much cheaper as raw bytes.
            write_output_event(writer, &event)
                .await
                .map_err(|e| AddonError::internal(e.to_string()))?;
        }

        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Connection handler (internal)
// ---------------------------------------------------------------------------

pub(crate) async fn handle_connection(
    stream: UnixStream,
    server: Arc<JsonServer>,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let (reader, mut writer) = stream.into_split();
    let mut reader = AsyncBufReader::new(reader);

    loop {
        // Control messages are newline JSON (`{...}`); hot pane input uses
        // binary frames beginning with `INPUT_FRAME_KIND`. Peek without
        // consuming so the buffered reader handles both on the same connection.
        let first = {
            let buffered = reader.fill_buf().await?;
            if buffered.is_empty() {
                break;
            }
            buffered[0]
        };
        if first == INPUT_FRAME_KIND {
            let Some(request) = read_input_request(&mut reader).await? else {
                break;
            };
            let response = server.handle_binary_input(request).await;
            write_message(&mut writer, &response).await?;
            continue;
        }

        let msg = match read_message(&mut reader).await? {
            Some(m) => m,
            None => break,
        };

        if msg.method.as_deref() == Some("subscribe_output") {
            let params = msg.params.unwrap_or(serde_json::Value::Null);
            let response = JsonMessage::response(msg.id, serde_json::json!({}));
            write_message(&mut writer, &response).await?;

            if let Err(e) = server.forward_output_events(params, &mut writer).await {
                tracing::warn!("output forwarding failed: {}", e);
            }
            break;
        }

        let response = server.handle_message(msg).await;
        write_message(&mut writer, &response).await?;
    }

    Ok(())
}

#[cfg(test)]
mod backend_operation_tests {
    use super::*;
    use serde_json::json;
    use zem_addon_protocol::ExecutionContext;

    fn test_server(
        queries: HashMap<String, OperationHandler>,
        backend_queries: HashMap<String, BackendOperationHandler>,
    ) -> JsonServer {
        let (_layer, handle) =
            tracing_subscriber::reload::Layer::new(tracing_subscriber::EnvFilter::new("info"));
        JsonServer {
            queries,
            mutations: HashMap::new(),
            backend_queries,
            backend_mutations: HashMap::new(),
            statuses: HashMap::new(),
            input_handlers: HashMap::new(),
            pane_lifecycle: HashMap::new(),
            pane_collections: HashMap::new(),
            app_events: HashMap::new(),
            layouts: HashMap::new(),
            ctx: AddonContext::new("/nonexistent-backend-test.sock", "test"),
            panes: Arc::new(Mutex::new(HashMap::new())),
            log_level_handle: handle,
        }
    }

    fn encoded_payload(raw: &[u8]) -> serde_json::Value {
        serde_json::Value::String(base64::engine::general_purpose::STANDARD.encode(raw))
    }

    fn decoded_result(response: &JsonMessage) -> serde_json::Value {
        assert!(
            response.error.is_none(),
            "unexpected error: {:?}",
            response.error
        );
        let payload = response
            .result
            .as_ref()
            .and_then(|result| result.get("payload"))
            .and_then(|payload| payload.as_str())
            .expect("response payload");
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(payload)
            .expect("base64 payload");
        serde_json::from_slice(&bytes).expect("json payload")
    }

    #[tokio::test]
    async fn backend_operation_runs_without_pane_fields() {
        let handler: BackendOperationHandler = Arc::new(|req, _ctx| {
            let cwd = req.cwd.to_string();
            let payload = req.payload.clone();
            let raw = req.raw.to_vec();
            let session_id = req.context.session_id;
            Box::pin(async move {
                Ok(json!({
                    "cwd": cwd,
                    "payload": payload,
                    "raw": raw,
                    "session_id": session_id,
                }))
            })
        });
        let mut queries = HashMap::new();
        queries.insert("session.repository_status".to_string(), handler);
        let server = test_server(HashMap::new(), queries);
        let raw = b"{ \"untrusted\": true }";
        let response = server
            .handle_message(JsonMessage::request(
                1,
                "execute_backend_operation",
                json!({
                    "operation": "repository_status",
                    "kind": "query",
                    "scope": "session",
                    "cwd": "/tmp/repo",
                    "payload": encoded_payload(raw),
                    "context": ExecutionContext {
                        caller: None,
                        session_id: Some(42),
                    },
                }),
            ))
            .await;
        let result = decoded_result(&response);
        assert_eq!(result["cwd"], "/tmp/repo");
        assert_eq!(result["session_id"], 42);
        assert_eq!(result["payload"], json!({ "untrusted": true }));
        assert_eq!(
            result["raw"].as_array().unwrap(),
            &raw.iter().map(|b| json!(b)).collect::<Vec<_>>()
        );
    }

    #[tokio::test]
    async fn kind_only_pane_operation_has_no_instance_id() {
        let handler: OperationHandler = Arc::new(|req, _ctx| {
            let pane_id = req.pane_id;
            let pane = req.pane.to_string();
            let cwd = req.cwd.to_string();
            Box::pin(async move { Ok(json!({ "pane_id": pane_id, "pane": pane, "cwd": cwd })) })
        });
        let mut queries = HashMap::new();
        queries.insert("repo.kind_only".to_string(), handler);
        let server = test_server(queries, HashMap::new());
        let response = server
            .handle_message(JsonMessage::request(
                2,
                "execute_pane_operation",
                json!({
                    "pane": "repo",
                    "operation": "kind_only",
                    "kind": "query",
                    "cwd": "",
                    "payload": encoded_payload(b"{}"),
                    "context": ExecutionContext {
                        caller: None,
                        session_id: None,
                    },
                }),
            ))
            .await;
        let result = decoded_result(&response);
        assert_eq!(result["pane_id"], serde_json::Value::Null);
        assert_eq!(result["pane"], "repo");
        assert_eq!(result["cwd"], "");
    }

    #[tokio::test]
    async fn backend_operation_requires_host_context_and_known_scope() {
        let server = test_server(HashMap::new(), HashMap::new());
        let response = server
            .handle_message(JsonMessage::request(
                3,
                "execute_backend_operation",
                json!({
                    "operation": "status",
                    "kind": "query",
                    "scope": "pane",
                    "cwd": "",
                    "payload": encoded_payload(b"{}"),
                    "context": ExecutionContext {
                        caller: None,
                        session_id: None,
                    },
                }),
            ))
            .await;
        assert_eq!(
            response.error.unwrap().code,
            zem_addon_protocol::ERR_INVALID_PAYLOAD
        );

        let response = server
            .handle_message(JsonMessage::request(
                4,
                "execute_backend_operation",
                json!({
                    "operation": "status",
                    "kind": "query",
                    "scope": "server",
                    "cwd": "",
                    "payload": encoded_payload(b"{}"),
                }),
            ))
            .await;
        assert_eq!(
            response.error.unwrap().code,
            zem_addon_protocol::ERR_INVALID_PAYLOAD
        );
    }
}
