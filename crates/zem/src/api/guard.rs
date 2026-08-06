use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};

use crate::types::WorkspaceRole;

use super::context::AppContext;
use super::middleware::AuthUser;

#[derive(Clone, Debug)]
pub enum Permission {
    Read,
    Write,
    Manage,
}

#[derive(Clone, Debug)]
pub struct WorkspaceContext {
    pub workspace_id: i32,
    pub user_role: WorkspaceRole,
}

pub enum GuardError {
    Unauthorized,
    Forbidden,
    InternalError,
}

impl IntoResponse for GuardError {
    fn into_response(self) -> Response {
        match self {
            GuardError::Unauthorized => {
                (StatusCode::UNAUTHORIZED, "Missing user authentication").into_response()
            }
            GuardError::Forbidden => {
                (StatusCode::FORBIDDEN, "Not a workspace member").into_response()
            }
            GuardError::InternalError => (
                StatusCode::INTERNAL_SERVER_ERROR,
                "Failed to check permissions",
            )
                .into_response(),
        }
    }
}

pub async fn check_workspace_access(
    ctx: &AppContext,
    workspace_id: i32,
    auth: &AuthUser,
    required_permission: &Permission,
) -> Result<WorkspaceContext, GuardError> {
    let user_uuid = &auth.uuid;

    let role = ctx
        .db
        .get_user_workspace_role(workspace_id, user_uuid)
        .await
        .map_err(|_| GuardError::InternalError)?
        .ok_or(GuardError::Forbidden)?;

    if role_has_permission(&role, required_permission) {
        Ok(WorkspaceContext {
            workspace_id,
            user_role: role,
        })
    } else {
        Err(GuardError::Forbidden)
    }
}

pub fn role_has_permission(role: &WorkspaceRole, required: &Permission) -> bool {
    match (role, required) {
        (WorkspaceRole::Owner, _) => true,
        (WorkspaceRole::Editor, Permission::Manage) => false,
        (WorkspaceRole::Editor, _) => true,
        (WorkspaceRole::Viewer, Permission::Read) => true,
        (WorkspaceRole::Viewer, _) => false,
    }
}
