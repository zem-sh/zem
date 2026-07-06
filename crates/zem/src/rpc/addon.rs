use std::pin::Pin;

use connectrpc::error::{ConnectError, ErrorCode};
use connectrpc::response::Response;
use futures_util::Stream;

use crate::addon_manager::StatusElement as AddonStatusElement;
use crate::zem::{
    AddonInfo, ExecuteAddonCommandRequest, ExecuteAddonCommandResponse, ListAddonsRequest,
    ListAddonsResponse, CommandInfo, CommandOption, CommandOptionChoice, CollectionInfo, EventInfo,
    AddonStatusInfo, StatusElement, StatusBadge, UpdateAddonStatusRequest, UpdateAddonStatusResponse,
};

use super::context::ServiceContext;

type ExecAddonStream = Pin<Box<dyn Stream<Item = Result<ExecuteAddonCommandResponse, ConnectError>> + Send>>;

pub(super) async fn execute_addon_command(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, ExecuteAddonCommandRequest>,
) -> Result<Response<ExecAddonStream>, ConnectError> {
    let req = request.view();
    let pane_id = req.pane_id.unwrap_or(0);

    let result = ctx
        .addon_manager()
        .execute_addon_command(
            &req.addon_id,
            &req.command,
            req.params.as_bytes(),
            if req.pane.is_empty() {
                None
            } else {
                Some(req.pane.as_ref())
            },
            if pane_id == 0 { None } else { Some(pane_id) },
        )
        .await
        .map_err(|e| ConnectError::new(ErrorCode::Internal, e.to_string()))?;

    let (tx, rx) = tokio::sync::mpsc::channel(64);

    tokio::spawn(async move {
        // Extract fields from the JSON response
        let is_final = result.get("is_final").and_then(|v| v.as_bool()).unwrap_or(true);
        let payload_str = result.get("payload").and_then(|v| v.as_str()).unwrap_or("");
        let error = result.get("error").and_then(|v| v.as_str()).unwrap_or("");

        let payload = if payload_str.is_empty() {
            Vec::new()
        } else {
            use base64::Engine;
            base64::engine::general_purpose::STANDARD.decode(payload_str).unwrap_or_default()
        };

        let resp = ExecuteAddonCommandResponse {
            is_final,
            result: String::from_utf8_lossy(&payload).to_string(),
            error: error.to_string(),
            __buffa_unknown_fields: ::buffa::UnknownFields::default(),
        };
        let _ = tx.send(Ok(resp)).await;
    });

    let stream = tokio_stream::wrappers::ReceiverStream::new(rx);
    Response::ok(Box::pin(stream))
}

pub(super) async fn list_addons(
    ctx: &dyn ServiceContext,
    _request: connectrpc::ServiceRequest<'_, ListAddonsRequest>,
) -> connectrpc::ServiceResult<ListAddonsResponse> {
    use connectrpc::response::Response;

    let addons = ctx
        .addon_manager()
        .list_addons()
        .await
        .into_iter()
        .map(|a| {
            let commands = a
                .commands
                .into_iter()
                .map(|c| {
                    let options = c.options.into_iter().map(|o| CommandOption {
                        name: o.name,
                        label: o.label,
                        r#type: o.r#type,
                        default_value: o.default_value,
                        choices: o.choices.into_iter().map(|ch| CommandOptionChoice {
                            value: ch.value,
                            label: ch.label,
                            __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                        }).collect(),
                        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                    }).collect();
                    CommandInfo {
                        name: c.name,
                        description: c.description,
                        pane: c.pane,
                        title: c.title,
                        icon: c.icon,
                        options,
                        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                    }
                })
                .collect();
            let collections = a
                .collections
                .into_iter()
                .map(|(id, name)| CollectionInfo {
                    id,
                    name,
                    __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                })
                .collect();
            let statuses = a
                .statuses
                .into_iter()
                .map(|s| {
                    let view = s.view.into_iter().map(|e| StatusElement {
                        r#type: e.element_type,
                        value: e.value,
                        color: e.color,
                        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                    }).collect();
                    let badge = s.badge.map(|b| StatusBadge {
                        value: b.value,
                        color: b.color,
                        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                    });
                    AddonStatusInfo {
                        id: s.id,
                        action: s.action,
                        view,
                        options_json: s.options_json,
                        badge: badge.into(),
                        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                    }
                })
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
                    .map(|e| EventInfo {
                        r#type: e.event_type,
                        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                    })
                    .collect(),
                statuses,
                __buffa_unknown_fields: ::buffa::UnknownFields::default(),
            }
        })
        .collect();

    Response::ok(ListAddonsResponse {
        addons,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn update_addon_status(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, UpdateAddonStatusRequest>,
) -> connectrpc::ServiceResult<UpdateAddonStatusResponse> {
    use connectrpc::response::Response;

    let req = request.view();
    let view: Vec<AddonStatusElement> = req.view.iter().map(|e| AddonStatusElement {
        element_type: e.r#type.to_string(),
        value: e.value.to_string(),
        color: e.color.to_string(),
    }).collect();

    ctx.addon_manager()
        .update_status(&req.addon_id, &req.status_id, view, &req.options_json)
        .await
        .map_err(|e| connectrpc::error::ConnectError::new(
            connectrpc::error::ErrorCode::Internal,
            e.to_string(),
        ))?;

    Response::ok(UpdateAddonStatusResponse {
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}
