use super::context::ServiceContext;
use super::helpers::internal_err;
use serde_json::json;
use zem_common::proto::{
    GetUserInfoRequest, GetUserInfoResponse, SetFocusRequest, SetFocusResponse,
};
use tonic::{Request, Response, Status};

pub(super) async fn get_user_info(
    ctx: &dyn ServiceContext,
    request: Request<GetUserInfoRequest>,
) -> Result<Response<GetUserInfoResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let user = db
        .get_user(&req.uuid)
        .await
        .map_err(internal_err)?
        .ok_or_else(|| Status::not_found("user not found"))?;
    Ok(Response::new(GetUserInfoResponse {
        uuid: user.uuid,
        username: user.username,
        focused_workspace_id: user.focused_workspace_id,
        focused_tab_id: user.focused_tab_id,
        focused_pane_id: user.focused_pane_id,
    }))
}

pub(super) async fn set_focus(
    ctx: &dyn ServiceContext,
    request: Request<SetFocusRequest>,
) -> Result<Response<SetFocusResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let user_uuid = "00000000-0000-0000-0000-000000000000";

    db.ensure_user(user_uuid, "default").await.map_err(internal_err)?;

    let current = db
        .get_user(user_uuid)
        .await
        .map_err(internal_err)?;

    if let Some(ws_id) = req.focused_workspace_id {
        let changed = current.as_ref().and_then(|u| u.focused_workspace_id) != Some(ws_id);
        db.set_focused_workspace(user_uuid, Some(ws_id))
            .await
            .map_err(internal_err)?;
        if changed {
            ctx.broadcast_event("workspace_focused", &json!({"workspace_id": ws_id}));
        }
    }
    if let Some(tab_id) = req.focused_tab_id {
        let changed = current.as_ref().and_then(|u| u.focused_tab_id) != Some(tab_id);
        db.set_focused_tab(user_uuid, Some(tab_id))
            .await
            .map_err(internal_err)?;
        if changed {
            ctx.broadcast_event("tab_focused", &json!({"tab_id": tab_id}));
        }
    }
    if let Some(pane_id) = req.focused_pane_id {
        let changed = current.as_ref().and_then(|u| u.focused_pane_id) != Some(pane_id);
        db.set_focused_pane(user_uuid, Some(pane_id))
            .await
            .map_err(internal_err)?;
        if changed {
            ctx.broadcast_event("pane_focused", &json!({"pane_id": pane_id}));
        }
    }
    Ok(Response::new(SetFocusResponse { ok: true }))
}
