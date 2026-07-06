use super::context::ServiceContext;
use super::helpers::internal_err;
use crate::zem::{
    CreateSessionRequest, CreateSessionResponse, DeleteSessionRequest, DeleteSessionResponse,
    GetSessionRequest, GetSessionResponse, ListSessionsRequest, ListSessionsResponse,
    RenameSessionRequest, RenameSessionResponse, SetSessionFocusRequest, SetSessionFocusResponse,
    LockSessionRequest, LockSessionResponse, UnlockSessionRequest, UnlockSessionResponse,
    AddSessionUserRequest, AddSessionUserResponse, RemoveSessionUserRequest, RemoveSessionUserResponse,
    ListSessionUsersRequest, ListSessionUsersResponse, Session as ProtoSession, SessionUser as ProtoSessionUser,
};
use connectrpc::error::{ConnectError, ErrorCode};
use connectrpc::response::Response;

pub(super) async fn create_session(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, CreateSessionRequest>,
) -> connectrpc::ServiceResult<CreateSessionResponse> {
    let req = request.view();
    let db = ctx.db();

    // Get the first user as owner
    let users = db.list_users().await.map_err(internal_err)?;
    let owner = users.first().ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "no users found".to_string()))?;

    let session = db.create_session(&req.name, &owner.uuid).await.map_err(internal_err)?;

    Response::ok(CreateSessionResponse {
        session: Some(session_to_proto(session)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn get_session(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, GetSessionRequest>,
) -> connectrpc::ServiceResult<GetSessionResponse> {
    let req = request.view();
    let db = ctx.db();

    let session = db.get_session(req.id).await.map_err(internal_err)?
        .ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "session not found".to_string()))?;

    Response::ok(GetSessionResponse {
        session: Some(session_to_proto(session)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn list_sessions(
    ctx: &dyn ServiceContext,
    _request: connectrpc::ServiceRequest<'_, ListSessionsRequest>,
) -> connectrpc::ServiceResult<ListSessionsResponse> {
    let db = ctx.db();

    let sessions = db.list_sessions().await.map_err(internal_err)?;
    let items = sessions.into_iter().map(session_to_proto).collect();

    Response::ok(ListSessionsResponse {
        sessions: items,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn delete_session(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, DeleteSessionRequest>,
) -> connectrpc::ServiceResult<DeleteSessionResponse> {
    let req = request.view();
    let db = ctx.db();

    db.delete_session(req.id).await.map_err(internal_err)?;

    Response::ok(DeleteSessionResponse {
        ok: true,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn rename_session(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, RenameSessionRequest>,
) -> connectrpc::ServiceResult<RenameSessionResponse> {
    let req = request.view();
    let db = ctx.db();

    db.rename_session(req.id, &req.name).await.map_err(internal_err)?;

    Response::ok(RenameSessionResponse {
        ok: true,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn set_session_focus(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, SetSessionFocusRequest>,
) -> connectrpc::ServiceResult<SetSessionFocusResponse> {
    let req = request.view();
    let db = ctx.db();

    // Get the current user's active session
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

    Response::ok(SetSessionFocusResponse {
        ok: true,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn lock_session(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, LockSessionRequest>,
) -> connectrpc::ServiceResult<LockSessionResponse> {
    let req = request.view();
    let db = ctx.db();

    db.lock_session(req.id).await.map_err(internal_err)?;

    Response::ok(LockSessionResponse {
        ok: true,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn unlock_session(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, UnlockSessionRequest>,
) -> connectrpc::ServiceResult<UnlockSessionResponse> {
    let req = request.view();
    let db = ctx.db();

    db.unlock_session(req.id).await.map_err(internal_err)?;

    Response::ok(UnlockSessionResponse {
        ok: true,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn add_session_user(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, AddSessionUserRequest>,
) -> connectrpc::ServiceResult<AddSessionUserResponse> {
    let req = request.view();
    let db = ctx.db();

    db.add_session_user(req.session_id, &req.user_id, &req.role).await.map_err(internal_err)?;

    Response::ok(AddSessionUserResponse {
        ok: true,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn remove_session_user(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, RemoveSessionUserRequest>,
) -> connectrpc::ServiceResult<RemoveSessionUserResponse> {
    let req = request.view();
    let db = ctx.db();

    db.remove_session_user(req.session_id, &req.user_id).await.map_err(internal_err)?;

    Response::ok(RemoveSessionUserResponse {
        ok: true,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn list_session_users(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, ListSessionUsersRequest>,
) -> connectrpc::ServiceResult<ListSessionUsersResponse> {
    let req = request.view();
    let db = ctx.db();

    let users = db.list_session_users(req.session_id).await.map_err(internal_err)?;
    let items = users.into_iter().map(session_user_to_proto).collect();

    Response::ok(ListSessionUsersResponse {
        users: items,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

// ── Helpers ──────────────────────────────────────────────────────────────

fn session_to_proto(session: crate::types::Session) -> ProtoSession {
    ProtoSession {
        id: session.id,
        name: session.name,
        owner_user_id: session.owner_user_id,
        focused_workspace_id: session.focused_workspace_id,
        focused_tab_id: session.focused_tab_id,
        focused_pane_id: session.focused_pane_id,
        locked: session.locked,
        created_at: session.created_at,
        last_active_at: session.last_active_at,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    }
}

fn session_user_to_proto(user: crate::types::SessionUser) -> ProtoSessionUser {
    ProtoSessionUser {
        session_id: user.session_id,
        user_id: user.user_id,
        role: user.role.as_str().to_string(),
        joined_at: user.joined_at,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    }
}
