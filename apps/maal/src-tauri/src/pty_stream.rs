use std::collections::HashMap;
use std::sync::Arc;
use tauri::command;
use tauri::Emitter;
use tokio::sync::{mpsc, Mutex};

use maal_common::client::GrpcClient;
use maal_common::proto::*;

// PTY Stream State - manages gRPC streaming connections
pub struct PtyStreamState {
    pub streams: Arc<Mutex<HashMap<String, PtyStreamHandle>>>,
}

pub struct PtyStreamHandle {
    pub pane_uuid: String,
    pub input_tx: mpsc::Sender<PaneInput>,
}

// Initialize a PTY stream for a pane via gRPC
#[command]
pub async fn stream_pty_init(
    app: tauri::AppHandle,
    state: tauri::State<'_, PtyStreamState>,
    pane_uuid: String,
    cwd: Option<String>,
    server_addr: Option<String>,
    user_uuid: Option<String>,
) -> Result<String, String> {
    let grpc_addr = server_addr.unwrap_or_else(|| "http://127.0.0.1:50051".to_string());
    let user_uuid = user_uuid.unwrap_or_else(|| "system".to_string());

    // Close existing stream for this pane if any
    {
        let mut streams = state.streams.lock().await;
        if streams.remove(&pane_uuid).is_some() {
            tracing::info!("Closed existing stream for pane {}", pane_uuid);
        }
    }

    // Create input channel
    let (input_tx, input_rx) = mpsc::channel::<PaneInput>(64);
    let (output_tx, mut output_rx) = mpsc::channel::<PaneOutput>(64);

    // Store the stream handle first
    let handle = PtyStreamHandle {
        pane_uuid: pane_uuid.clone(),
        input_tx: input_tx.clone(),
    };
    state.streams.lock().await.insert(pane_uuid.clone(), handle);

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

    // Send init message through the stream
    let init_input = PaneInput {
        pane_uuid: pane_uuid.clone(),
        data: Some(pane_input::Data::Init(PaneInit { cwd })),
    };
    input_tx
        .send(init_input)
        .await
        .map_err(|e| format!("Failed to send init: {e}"))?;

    // Spawn output receiver task
    let event_pane_uuid = pane_uuid.clone();
    tokio::spawn(async move {
        while let Some(output) = grpc_rx.message().await.unwrap_or(None) {
            if let Some(data) = output.data {
                match data {
                    pane_output::Data::Output(bytes) => {
                        let _ = app.emit("pty-output", serde_json::json!({
                            "pane_uuid": event_pane_uuid,
                            "data": bytes,
                        }));
                    }
                    pane_output::Data::Exit(exit) => {
                        let _ = app.emit("pty-exit", serde_json::json!({
                            "pane_uuid": event_pane_uuid,
                            "code": exit.code,
                        }));
                        break;
                    }
                    pane_output::Data::Error(err) => {
                        let _ = app.emit("pty-error", serde_json::json!({
                            "pane_uuid": event_pane_uuid,
                            "message": err.message,
                        }));
                        break;
                    }
                    _ => {}
                }
            }
        }
    });

    Ok(pane_uuid)
}

// Send input data to the PTY stream
#[command]
pub async fn stream_pty_input(
    state: tauri::State<'_, PtyStreamState>,
    pane_uuid: String,
    data: Vec<u8>,
) -> Result<(), String> {
    let streams = state.streams.lock().await;
    let handle = streams.get(&pane_uuid).ok_or("Stream not found")?;

    let input = PaneInput {
        pane_uuid: pane_uuid.clone(),
        data: Some(pane_input::Data::Input(data)),
    };

    handle.input_tx.send(input).await.map_err(|e| e.to_string())
}

// Resize the PTY
#[command]
pub async fn stream_pty_resize(
    state: tauri::State<'_, PtyStreamState>,
    pane_uuid: String,
    cols: u32,
    rows: u32,
    width_px: u32,
    height_px: u32,
) -> Result<(), String> {
    let streams = state.streams.lock().await;
    let handle = streams.get(&pane_uuid).ok_or("Stream not found")?;

    let input = PaneInput {
        pane_uuid: pane_uuid.clone(),
        data: Some(pane_input::Data::Resize(PaneResize {
            cols,
            rows,
            width_px,
            height_px,
        })),
    };

    handle.input_tx.send(input).await.map_err(|e| e.to_string())
}

// Close the PTY stream
#[command]
pub async fn stream_pty_close(
    state: tauri::State<'_, PtyStreamState>,
    pane_uuid: String,
) -> Result<(), String> {
    let mut streams = state.streams.lock().await;
    if let Some(_handle) = streams.remove(&pane_uuid) {
        // Channel will be dropped, causing the stream task to exit
    }
    Ok(())
}
