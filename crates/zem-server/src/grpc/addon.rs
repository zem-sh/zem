use std::pin::Pin;

use futures_util::Stream;
use tokio::sync::mpsc;
use zem_common::proto::{
    AddonInfo, ExecuteAddonCommandRequest, ExecuteAddonCommandResponse, ListAddonsRequest,
    ListAddonsResponse,
};

use tonic::{Request, Response, Status};

use super::context::ServiceContext;

pub(super) type ExecuteAddonCommandStream =
    Pin<Box<dyn Stream<Item = Result<ExecuteAddonCommandResponse, Status>> + Send>>;

pub(super) async fn execute_addon_command(
    ctx: &dyn ServiceContext,
    request: Request<ExecuteAddonCommandRequest>,
) -> Result<Response<ExecuteAddonCommandStream>, Status> {
    let req = request.into_inner();
    let pane_id = req.pane_id.unwrap_or(0);

    let mut stream = ctx
        .addon_manager()
        .execute_addon_command(
            &req.addon_id,
            &req.command,
            req.params.as_bytes(),
            if req.pane.is_empty() {
                None
            } else {
                Some(req.pane.as_str())
            },
            if pane_id == 0 { None } else { Some(pane_id) },
        )
        .await
        .map_err(|e| Status::internal(e.to_string()))?;

    let (tx, rx) = mpsc::channel(64);

    tokio::spawn(async move {
        while let Some(result) = stream.message().await.transpose() {
            match result {
                Ok(cmd_resp) => {
                    let resp = ExecuteAddonCommandResponse {
                        is_final: cmd_resp.is_final,
                        result: String::from_utf8_lossy(&cmd_resp.payload).to_string(),
                        error: cmd_resp.error,
                    };
                    if tx.send(Ok(resp)).await.is_err() {
                        break;
                    }
                    if cmd_resp.is_final {
                        break;
                    }
                }
                Err(e) => {
                    let _ = tx.send(Err(e)).await;
                    break;
                }
            }
        }
    });

    let stream = tokio_stream::wrappers::ReceiverStream::new(rx);
    Ok(Response::new(Box::pin(stream)))
}

pub(super) async fn list_addons(
    ctx: &dyn ServiceContext,
    _request: Request<ListAddonsRequest>,
) -> Result<Response<ListAddonsResponse>, Status> {
    let addons = ctx
        .addon_manager()
        .list_addons()
        .into_iter()
        .map(|a| {
            let commands = a
                .commands
                .into_iter()
                .map(|c| zem_common::proto::CommandInfo {
                    name: c.name,
                    description: c.description,
                    pane: c.pane,
                })
                .collect();
            let collections = a
                .collections
                .into_iter()
                .map(|(id, name)| zem_common::proto::CollectionInfo { id, name })
                .collect();
            AddonInfo {
                id: a.id,
                name: a.name,
                version: a.version,
                description: a.description,
                author: a.author,
                commands,
                collections,
                panes: a.panes,
                events: a
                    .events
                    .into_iter()
                    .map(|e| zem_common::proto::EventInfo {
                        r#type: e.event_type,
                    })
                    .collect(),
            }
        })
        .collect();

    Ok(Response::new(ListAddonsResponse { addons }))
}
