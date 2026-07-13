use std::sync::Arc;
use axum::extract::{Extension, Path};
use axum::http::StatusCode;
use axum::routing::{delete, get};
use axum::{Json, Router};

use super::api_types::{AddUserBody, ApiResponse, ListResponse};
use super::context::AppContext;
use super::helpers::Result;

use crate::db::User;

pub fn router() -> Router<()> {
    Router::new()
        .route("/users", get(list_users).post(add_user))
        .route("/users/{identifier}", delete(remove_user))
}

#[utoipa::path(get, path = "/api/admin/users", tag = "admin",
    responses((status = 200, body = ApiResponse<ListResponse<User>>))
)]
async fn list_users(
    Extension(ctx): Extension<Arc<AppContext>>,
) -> Result<Json<ApiResponse<ListResponse<User>>>> {
    let users = ctx.db.list_users().await.unwrap_or_default();
    Ok(Json(ApiResponse { data: ListResponse { items: users } }))
}

#[utoipa::path(post, path = "/api/admin/users", tag = "admin",
    request_body = AddUserBody,
    responses((status = 201, body = ApiResponse<User>))
)]
async fn add_user(
    Extension(ctx): Extension<Arc<AppContext>>,
    Json(body): Json<AddUserBody>,
) -> Result<(StatusCode, Json<ApiResponse<User>>)> {
    let user = ctx.db.add_user(&body.username).await?;
    Ok((StatusCode::CREATED, Json(ApiResponse { data: user })))
}

#[utoipa::path(delete, path = "/api/admin/users/{identifier}", tag = "admin",
    responses((status = 200, body = ApiResponse<User>), (status = 404))
)]
async fn remove_user(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(identifier): Path<String>,
) -> Result<Json<ApiResponse<User>>> {
    let user = ctx.db.remove_user(&identifier).await?;
    Ok(Json(ApiResponse { data: user }))
}
