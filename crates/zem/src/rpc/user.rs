use super::context::ServiceContext;
use super::helpers::internal_err;
use crate::zem::{
    GetUserInfoRequest, GetUserInfoResponse, SetFocusRequest, SetFocusResponse,
};
use connectrpc::error::{ConnectError, ErrorCode};
use connectrpc::response::Response;

pub(super) async fn get_user_info(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, GetUserInfoRequest>,
) -> connectrpc::ServiceResult<GetUserInfoResponse> {
    let req = request.view();
    let db = ctx.db();
    let user = if req.uuid.is_empty() {
        let users = db.list_users().await.map_err(internal_err)?;
        users.first().cloned()
    } else {
        db.get_user(&req.uuid).await.map_err(internal_err)?
    };
    let user = user.ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "no users found".to_string()))?;
    Response::ok(GetUserInfoResponse {
        uuid: user.uuid,
        username: user.username,
        active_session_id: user.active_session_id,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn set_focus(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, SetFocusRequest>,
) -> connectrpc::ServiceResult<SetFocusResponse> {
    let req = request.view();
    let db = ctx.db();

    // Get the current session (from request context or default)
    let users = db.list_users().await.map_err(internal_err)?;
    let user = users.first().ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "no users found".to_string()))?;

    let session_id = user.active_session_id
        .ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "no active session".to_string()))?;

    if let Some(ws_id) = req.focused_workspace_id {
        db.set_focused_workspace(session_id, Some(ws_id)).await.map_err(internal_err)?;
    }
    if let Some(tab_id) = req.focused_tab_id {
        db.set_focused_tab(session_id, Some(tab_id)).await.map_err(internal_err)?;
    }
    if let Some(pane_id) = req.focused_pane_id {
        db.set_focused_pane(session_id, Some(pane_id)).await.map_err(internal_err)?;
    }

    Response::ok(SetFocusResponse {
        ok: true,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}
