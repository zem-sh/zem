use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Mutex;
use tokio_tungstenite::accept_async;
use tokio_tungstenite::tungstenite::Message;

use maal_common::client::GrpcClient;
use maal_common::proto::*;

#[derive(Deserialize)]
struct InitMessage {
    #[serde(rename = "type")]
    message_type: String,
    cwd: Option<String>,
    #[serde(rename = "sessionId")]
    session_id: Option<String>,
    #[serde(rename = "paneId")]
    pane_id: Option<String>,
    cols: Option<u32>,
    rows: Option<u32>,
}

#[derive(Deserialize)]
struct ClientControl {
    #[serde(rename = "type")]
    message_type: String,
    data: Option<String>,
    cols: Option<u32>,
    rows: Option<u32>,
    #[serde(rename = "widthPx")]
    width_px: Option<u32>,
    #[serde(rename = "heightPx")]
    height_px: Option<u32>,
}

#[derive(Serialize)]
struct StatusMessage<'a> {
    #[serde(rename = "type")]
    message_type: &'a str,
    shell: &'a str,
    #[serde(rename = "sessionId")]
    session_id: &'a str,
    #[serde(rename = "paneId")]
    pane_id: &'a str,
}

#[derive(Serialize)]
struct ErrorMessage<'a> {
    #[serde(rename = "type")]
    message_type: &'a str,
    message: &'a str,
}

#[derive(Serialize)]
struct ExitMessage {
    #[serde(rename = "type")]
    message_type: &'static str,
    code: i32,
}

pub async fn serve_ws(
    grpc_addr: &str,
    ws_addr: &str,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let listener = TcpListener::bind(ws_addr).await?;
    let actual_addr = listener.local_addr()?;
    println!("WebSocket PTY server listening on ws://{actual_addr}");

    let grpc_addr = grpc_addr.to_string();

    loop {
        let (stream, _) = listener.accept().await?;
        let addr = grpc_addr.clone();
        tokio::spawn(async move {
            if let Err(e) = handle_connection(stream, &addr).await {
                eprintln!("Connection error: {e}");
            }
        });
    }
}

async fn handle_connection(
    stream: TcpStream,
    grpc_addr: &str,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let ws = accept_async(stream).await?;
    let (mut ws_tx, mut ws_rx) = ws.split();

    // Read init message
    let init = loop {
        match ws_rx.next().await {
            Some(Ok(Message::Text(text))) => {
                if let Ok(init) = serde_json::from_str::<InitMessage>(&text) {
                    if init.message_type == "init" {
                        break init;
                    }
                }
            }
            _ => return Ok(()),
        }
    };

    let session_id = init.session_id.unwrap_or_else(|| "default".to_string());
    let pane_id = init.pane_id.unwrap_or_else(|| "pane".to_string());
    let cwd = init.cwd.clone();
    let cols = init.cols.unwrap_or(80);
    let rows = init.rows.unwrap_or(24);

    // Connect to gRPC server
    let mut client = match GrpcClient::connect(grpc_addr, "system").await {
        Ok(c) => c,
        Err(e) => {
            send_json(&mut ws_tx, &ErrorMessage {
                message_type: "error",
                message: &format!("Failed to connect to server: {e}"),
            }).await;
            return Ok(());
        }
    };

    // Create bidirectional stream
    let (mut grpc_tx, mut grpc_rx) = {
        let inner = client.inner_mut()?;
        let (tx, rx) = tokio::sync::mpsc::channel(64);

        // Send init message to gRPC
        let init_msg = PaneInput {
            pane_uuid: format!("{session_id}/{pane_id}"),
            data: Some(pane_input::Data::Init(PaneInit {
                cwd: cwd.clone(),
            })),
        };
        tx.send(init_msg).await?;

        let input_stream = tokio_stream::wrappers::ReceiverStream::new(rx);
        let resp = inner.stream_pane(input_stream).await?;
        (tx, resp.into_inner())
    };

    // Send status to WebSocket client
    send_json(&mut ws_tx, &StatusMessage {
        message_type: "status",
        shell: "zsh",
        session_id: &session_id,
        pane_id: &pane_id,
    }).await;

    // Bidirectional proxy loop
    loop {
        tokio::select! {
            // Read from gRPC stream, send to WebSocket
            msg = grpc_rx.message() => {
                match msg {
                    Ok(Some(output)) => {
                        if let Some(data) = output.data {
                            match data {
                                pane_output::Data::Output(bytes) => {
                                    if ws_tx.send(Message::Binary(bytes.into())).await.is_err() {
                                        break;
                                    }
                                }
                                pane_output::Data::Exit(exit) => {
                                    let _ = send_json(&mut ws_tx, &ExitMessage {
                                        message_type: "exit",
                                        code: exit.code,
                                    }).await;
                                    break;
                                }
                                pane_output::Data::Error(err) => {
                                    let _ = send_json(&mut ws_tx, &ErrorMessage {
                                        message_type: "error",
                                        message: &err.message,
                                    }).await;
                                    break;
                                }
                                _ => {}
                            }
                        }
                    }
                    Ok(None) => break,
                    Err(e) => {
                        let _ = send_json(&mut ws_tx, &ErrorMessage {
                            message_type: "error",
                            message: &e.to_string(),
                        }).await;
                        break;
                    }
                }
            }

            // Read from WebSocket, send to gRPC
            msg = ws_rx.next() => {
                match msg {
                    Some(Ok(Message::Text(text))) => {
                        // Try to parse as control message
                        if let Ok(ctrl) = serde_json::from_str::<ClientControl>(&text) {
                            match ctrl.message_type.as_str() {
                                "input" => {
                                    if let Some(data) = ctrl.data {
                                        let _ = grpc_tx.send(PaneInput {
                                            pane_uuid: format!("{session_id}/{pane_id}"),
                                            data: Some(pane_input::Data::Input(data.into_bytes())),
                                        }).await;
                                    }
                                }
                                "resize" => {
                                    if let (Some(cols), Some(rows)) = (ctrl.cols, ctrl.rows) {
                                        let _ = grpc_tx.send(PaneInput {
                                            pane_uuid: format!("{session_id}/{pane_id}"),
                                            data: Some(pane_input::Data::Resize(PaneResize {
                                                cols,
                                                rows,
                                                width_px: ctrl.width_px.unwrap_or(0),
                                                height_px: ctrl.height_px.unwrap_or(0),
                                            })),
                                        }).await;
                                    }
                                }
                                _ => {}
                            }
                        } else {
                            // Raw text input
                            let _ = grpc_tx.send(PaneInput {
                                pane_uuid: format!("{session_id}/{pane_id}"),
                                data: Some(pane_input::Data::Input(text.into_bytes())),
                            }).await;
                        }
                    }
                    Some(Ok(Message::Binary(data))) => {
                        let _ = grpc_tx.send(PaneInput {
                            pane_uuid: format!("{session_id}/{pane_id}"),
                            data: Some(pane_input::Data::Input(data)),
                        }).await;
                    }
                    Some(Ok(Message::Close(_))) | None => break,
                    _ => {}
                }
            }
        }
    }

    Ok(())
}

async fn send_json<T>(
    ws_tx: &mut futures_util::stream::SplitSink<
        tokio_tungstenite::WebSocketStream<TcpStream>,
        Message,
    >,
    value: &T,
) -> bool
where
    T: Serialize,
{
    let Ok(text) = serde_json::to_string(value) else {
        return false;
    };
    ws_tx.send(Message::Text(text.into())).await.is_ok()
}
