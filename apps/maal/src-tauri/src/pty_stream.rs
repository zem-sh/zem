use std::collections::HashMap;
use std::sync::Arc;
use tauri::command;
use tauri::Emitter;
use tokio::sync::{mpsc, Mutex};

use maal_common::client::GrpcClient;
use maal_common::proto::*;

// PTY Stream State - manages gRPC streaming connections
pub struct PtyStreamState {
    pub streams: Arc<Mutex<HashMap<i32, PtyStreamHandle>>>,
}

pub struct PtyStreamHandle {
    pub pane_id: i32,
    pub input_tx: mpsc::Sender<PaneInput>,
}

// Initialize a PTY stream for a pane via gRPC
#[command]
pub async fn stream_pty_init(
    app: tauri::AppHandle,
    state: tauri::State<'_, PtyStreamState>,
    pane_id: i32,
    cwd: Option<String>,
    server_addr: Option<String>,
    user_uuid: Option<String>,
) -> Result<i32, String> {
    let grpc_addr = server_addr.unwrap_or_else(|| "http://127.0.0.1:50051".to_string());
    let user_uuid = user_uuid.unwrap_or_else(|| "system".to_string());

    // Close existing stream for this pane if any
    {
        let mut streams = state.streams.lock().await;
        if streams.remove(&pane_id).is_some() {
            tracing::info!("Closed existing stream for pane {}", pane_id);
        }
    }

    // Create input channel
    let (input_tx, input_rx) = mpsc::channel::<PaneInput>(64);

    // Store the stream handle first
    let handle = PtyStreamHandle {
        pane_id,
        input_tx: input_tx.clone(),
    };
    state.streams.lock().await.insert(pane_id, handle);

    // Connect to gRPC server
    let mut client = GrpcClient::connect(&grpc_addr, &user_uuid)
        .await
        .map_err(|e| format!("Failed to connect to server: {e}"))?;

    // Create bidirectional stream
    let inner = client.inner_mut().map_err(|e| e.to_string())?;
    let input_stream = tokio_stream::wrappers::ReceiverStream::new(input_rx);
    let resp = inner
        .stream_pane(input_stream)
        .await
        .map_err(|e| format!("Failed to create stream: {e}"))?;
    let mut grpc_rx = resp.into_inner();

    // Send init message through the stream (addon-specific JSON)
    let init_data = serde_json::json!({ "cwd": cwd });
    let init_input = PaneInput {
        pane_id,
        data: serde_json::to_vec(&init_data).unwrap_or_default(),
        kind: "init".to_string(),
    };
    input_tx
        .send(init_input)
        .await
        .map_err(|e| format!("Failed to send init: {e}"))?;

    // Spawn output receiver task
    let event_pane_id = pane_id;
    tokio::spawn(async move {
        while let Some(output) = grpc_rx.message().await.unwrap_or(None) {
            let kind = output.kind.as_str();
            let data = &output.data;

            match kind {
                "output" => {
                    let _ = app.emit("pty-output", serde_json::json!({
                        "pane_id": event_pane_id,
                        "data": data,
                    }));
                }
                "exit" => {
                    // Parse addon-specific exit data
                    let code = serde_json::from_slice::<serde_json::Value>(data)
                        .ok()
                        .and_then(|v| v.get("code").and_then(|c| c.as_i64()))
                        .unwrap_or(0) as i32;
                    let _ = app.emit("pty-exit", serde_json::json!({
                        "pane_id": event_pane_id,
                        "code": code,
                    }));
                    break;
                }
                "error" => {
                    let message = serde_json::from_slice::<serde_json::Value>(data)
                        .ok()
                        .and_then(|v| v.get("message").and_then(|m| m.as_str()).map(|s| s.to_string()))
                        .unwrap_or_else(|| "unknown error".to_string());
                    let _ = app.emit("pty-error", serde_json::json!({
                        "pane_id": event_pane_id,
                        "message": message,
                    }));
                    break;
                }
                _ => {}
            }
        }
    });

    Ok(pane_id)
}

// Send input data to the PTY stream
#[command]
pub async fn stream_pty_input(
    state: tauri::State<'_, PtyStreamState>,
    pane_id: i32,
    data: Vec<u8>,
) -> Result<(), String> {
    let streams = state.streams.lock().await;
    let handle = streams.get(&pane_id).ok_or("Stream not found")?;

    let input = PaneInput {
        pane_id,
        data,
        kind: "input".to_string(),
    };

    handle.input_tx.send(input).await.map_err(|e| e.to_string())
}

// Resize the PTY
#[command]
pub async fn stream_pty_resize(
    state: tauri::State<'_, PtyStreamState>,
    pane_id: i32,
    cols: u32,
    rows: u32,
    width_px: u32,
    height_px: u32,
) -> Result<(), String> {
    let streams = state.streams.lock().await;
    let handle = streams.get(&pane_id).ok_or("Stream not found")?;

    let resize_data = serde_json::json!({
        "cols": cols,
        "rows": rows,
        "width_px": width_px,
        "height_px": height_px,
    });

    let input = PaneInput {
        pane_id,
        data: serde_json::to_vec(&resize_data).unwrap_or_default(),
        kind: "resize".to_string(),
    };

    handle.input_tx.send(input).await.map_err(|e| e.to_string())
}

// Close the PTY stream
#[command]
pub async fn stream_pty_close(
    state: tauri::State<'_, PtyStreamState>,
    pane_id: i32,
) -> Result<(), String> {
    let mut streams = state.streams.lock().await;
    if let Some(_handle) = streams.remove(&pane_id) {
        // Channel will be dropped, causing the stream task to exit
    }
    Ok(())
}
