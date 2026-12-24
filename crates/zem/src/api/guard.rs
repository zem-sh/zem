use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};

use crate::types::UserRole;

use super::middleware::AuthUser;

#[derive(Clone, Debug)]
pub enum Permission {
    Read,
    Write,
    Manage,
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
                (StatusCode::FORBIDDEN, "Insufficient permissions").into_response()
            }
            GuardError::InternalError => (
                StatusCode::INTERNAL_SERVER_ERROR,
                "Failed to check permissions",
            )
                .into_response(),
        }
    }
}

/// Check the user's server-wide role against the required permission.
pub fn check_access(auth: &AuthUser, required_permission: &Permission) -> Result<(), GuardError> {
    let role = auth.role.clone();
    if role_has_permission(&role, required_permission) {
        Ok(())
    } else {
        Err(GuardError::Forbidden)
    }
}

pub fn role_has_permission(role: &UserRole, required: &Permission) -> bool {
    match (role, required) {
        (UserRole::Admin, _) => true,
        (UserRole::User, Permission::Manage) => false,
        (UserRole::User, _) => true,
        (UserRole::ReadOnly, Permission::Read) => true,
        (UserRole::ReadOnly, _) => false,
    }
}
