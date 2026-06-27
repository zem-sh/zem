use std::collections::HashMap;
use std::pin::Pin;
use std::sync::Arc;

use tokio::sync::mpsc;
use tonic::{Request, Response, Status, Streaming};

use maal_common::proto_addon_lifecycle::{
    addon_lifecycle_server::{AddonLifecycle, AddonLifecycleServer},
    AttachEvent, AttachResponse, BlurEvent, CommandRequest, CommandResponse, CreateEvent,
    CreateResponse, DestroyEvent, FocusEvent, OutputEvent, ResizeEvent, SubscribeRequest,
};

struct GeneralAddon {
    panes: Arc<tokio::sync::Mutex<HashMap<i32, ()>>>,
}

impl GeneralAddon {
    fn new() -> Self {
        Self {
            panes: Arc::new(tokio::sync::Mutex::new(HashMap::new())),
        }
    }
}

#[tonic::async_trait]
impl AddonLifecycle for GeneralAddon {
    async fn on_create(
        &self,
        request: Request<CreateEvent>,
    ) -> Result<Response<CreateResponse>, Status> {
        let req = request.into_inner();
        tracing::info!("General addon: on_create pane {}", req.pane_id);

        let mut panes = self.panes.lock().await;
        panes.insert(req.pane_id, ());

        Ok(Response::new(CreateResponse {
            extra: String::new(),
        }))
    }

    async fn on_attach(
        &self,
        _request: Request<AttachEvent>,
    ) -> Result<Response<AttachResponse>, Status> {
        Ok(Response::new(AttachResponse {
            extra: String::new(),
        }))
    }

    async fn on_destroy(
        &self,
        request: Request<DestroyEvent>,
    ) -> Result<Response<()>, Status> {
        let req = request.into_inner();
        tracing::info!("General addon: on_destroy pane {} ({})", req.pane_id, req.reason);

        let mut panes = self.panes.lock().await;
        panes.remove(&req.pane_id);

        Ok(Response::new(()))
    }

    async fn on_resize(
        &self,
        _request: Request<ResizeEvent>,
    ) -> Result<Response<()>, Status> {
        Ok(Response::new(()))
    }

    async fn on_focus(
        &self,
        _request: Request<FocusEvent>,
    ) -> Result<Response<()>, Status> {
        Ok(Response::new(()))
    }

    async fn on_blur(
        &self,
        _request: Request<BlurEvent>,
    ) -> Result<Response<()>, Status> {
        Ok(Response::new(()))
    }

    type ExecuteCommandStream = Pin<Box<dyn tokio_stream::Stream<Item = Result<CommandResponse, Status>> + Send>>;

    async fn execute_command(
        &self,
        request: Request<CommandRequest>,
    ) -> Result<Response<Self::ExecuteCommandStream>, Status> {
        let req = request.into_inner();
        let command = req.command.as_str();

        let result = match command {
            "server_time" => {
                serde_json::json!({
                    "success": true,
                    "data": { "server_time": true }
                })
            }
            "status" => {
                serde_json::json!({
                    "success": true,
                    "data": { "status": "ok" }
                })
            }
            "info" => {
                serde_json::json!({
                    "success": true,
                    "data": {
                        "name": "general",
                        "kind": "general",
                        "description": "General purpose pane"
                    }
                })
            }
            "clear" => {
                serde_json::json!({
                    "success": true,
                    "data": { "cleared": true }
                })
            }
            _ => {
                return Err(Status::invalid_argument(format!(
                    "unknown command: {}",
                    command
                )));
            }
        };

        let response = CommandResponse {
            is_final: true,
            payload: serde_json::to_vec(&result).unwrap_or_default(),
            error: String::new(),
        };

        let (tx, rx) = mpsc::channel(1);
        let _ = tx.send(Ok(response)).await;

        let stream = tokio_stream::wrappers::ReceiverStream::new(rx);
        Ok(Response::new(Box::pin(stream)))
    }

    type SubscribeOutputStream = Pin<Box<dyn tokio_stream::Stream<Item = Result<OutputEvent, Status>> + Send>>;

    async fn subscribe_output(
        &self,
        _request: Request<SubscribeRequest>,
    ) -> Result<Response<Self::SubscribeOutputStream>, Status> {
        // General addon has no PTY, return an empty stream
        let (_tx, rx) = mpsc::channel(1);
        // Drop tx immediately so stream ends
        drop(_tx);

        let stream = tokio_stream::wrappers::ReceiverStream::new(rx);
        Ok(Response::new(Box::pin(stream)))
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();

    let socket_path = std::env::var("ADDON_SOCKET").expect("ADDON_SOCKET not set");

    let addon = GeneralAddon::new();
    let svc = AddonLifecycleServer::new(addon);

    let listener = tokio::net::UnixListener::bind(&socket_path)?;
    let stream = tokio_stream::wrappers::UnixListenerStream::new(listener);

    tracing::info!("General addon listening on {}", socket_path);

    tonic::transport::Server::builder()
        .add_service(svc)
        .serve_with_incoming(stream)
        .await?;

    Ok(())
}
