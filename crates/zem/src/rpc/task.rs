use std::sync::Arc;
use axum::extract::{Extension, Path};
use axum::http::StatusCode;
use axum::{Json, Router};
use axum::routing::{get, post};

use super::api_types::{AddTaskBody, ApiResponse, ListResponse, RunTaskBody, UpdateTaskBody};
use super::context::AppContext;
use super::helpers::{not_found, Result};

use crate::task_runner::TaskRunner;
use crate::types::{Task, TaskRun};

pub fn router() -> Router<()> {
    Router::new()
        .route("/by-workspace/{workspace_id}", get(list_tasks))
        .route("/", post(add_task))
        .route("/{workspace_id}/{name}", get(get_task).put(update_task).delete(remove_task))
        .route("/{workspace_id}/{name}/run", post(run_task))
        .route("/{workspace_id}/{name}/runs", get(list_task_runs))
        .route("/runs/{run_id}", get(get_task_run))
}

#[utoipa::path(get, path = "/api/tasks/by-workspace/{workspace_id}", tag = "tasks",
    responses((status = 200, body = ApiResponse<ListResponse<Task>>))
)]
async fn list_tasks(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(workspace_id): Path<i32>,
) -> Result<Json<ApiResponse<ListResponse<Task>>>> {
    let tasks = ctx.db.list_tasks(workspace_id).await?;
    Ok(Json(ApiResponse { data: ListResponse { items: tasks } }))
}

#[utoipa::path(post, path = "/api/tasks", tag = "tasks",
    request_body = AddTaskBody,
    responses((status = 201, body = ApiResponse<Task>))
)]
async fn add_task(
    Extension(ctx): Extension<Arc<AppContext>>,
    Json(body): Json<AddTaskBody>,
) -> Result<(StatusCode, Json<ApiResponse<Task>>)> {
    let deps = body.depends.unwrap_or_default();
    let runners = body.allowed_runners.unwrap_or_default();
    let task = ctx.db.upsert_task(0, &body.name, &body.command, body.description.as_deref().unwrap_or(""), &deps, &runners).await?;

    let event_payload = serde_json::json!({ "task_name": task.name });
    ctx.addon_manager.fire_app_event("task_created", &event_payload).await;
    ctx.broadcast_event("task_created", &event_payload);

    Ok((StatusCode::CREATED, Json(ApiResponse { data: task })))
}

#[utoipa::path(get, path = "/api/tasks/{workspace_id}/{name}", tag = "tasks",
    responses((status = 200, body = ApiResponse<Task>), (status = 404))
)]
async fn get_task(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((workspace_id, name)): Path<(i32, String)>,
) -> Result<Json<ApiResponse<Task>>> {
    let task = ctx.db.get_task(workspace_id, &name).await?
        .ok_or_else(|| not_found("task not found"))?;
    Ok(Json(ApiResponse { data: task }))
}

#[utoipa::path(put, path = "/api/tasks/{workspace_id}/{name}", tag = "tasks",
    request_body = UpdateTaskBody,
    responses((status = 200, body = ApiResponse<Task>), (status = 404))
)]
async fn update_task(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((workspace_id, name)): Path<(i32, String)>,
    Json(body): Json<UpdateTaskBody>,
) -> Result<Json<ApiResponse<Task>>> {
    let existing = ctx.db.get_task(workspace_id, &name).await?
        .ok_or_else(|| not_found("task not found"))?;

    let command = body.command.as_deref().unwrap_or(&existing.command);
    let description = body.description.as_deref().unwrap_or(&existing.description);
    let depends = body.depends.unwrap_or(existing.depends);
    let runners = body.allowed_runners.unwrap_or(existing.allowed_runners);

    let task = ctx.db.upsert_task(workspace_id, &name, command, description, &depends, &runners).await?;

    let event_payload = serde_json::json!({ "task_name": task.name, "workspace_id": workspace_id });
    ctx.addon_manager.fire_app_event("task_updated", &event_payload).await;
    ctx.broadcast_event("task_updated", &event_payload);

    Ok(Json(ApiResponse { data: task }))
}

#[utoipa::path(delete, path = "/api/tasks/{workspace_id}/{name}", tag = "tasks",
    responses((status = 204), (status = 404))
)]
async fn remove_task(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((workspace_id, name)): Path<(i32, String)>,
) -> Result<StatusCode> {
    ctx.db.remove_task(workspace_id, &name).await?;

    let event_payload = serde_json::json!({ "task_name": name, "workspace_id": workspace_id });
    ctx.addon_manager.fire_app_event("task_deleted", &event_payload).await;
    ctx.broadcast_event("task_deleted", &event_payload);

    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(post, path = "/api/tasks/{workspace_id}/{name}/run", tag = "tasks",
    request_body = RunTaskBody,
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
async fn run_task(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((workspace_id, name)): Path<(i32, String)>,
    Json(body): Json<RunTaskBody>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let runner = TaskRunner::new();
    let (tx, mut rx) = tokio::sync::mpsc::channel(256);

    let run = runner.run_task(&ctx.db, workspace_id, &name, &body.user_id, tx).await?;
    while let Some(_line) = rx.recv().await {}

    let task = ctx.db.get_task(workspace_id, &name).await?
        .ok_or_else(|| not_found("task not found"))?;

    Ok(Json(ApiResponse {
        data: serde_json::json!({
            "exit_code": task.last_exit_code.unwrap_or(0),
            "output": task.last_output,
            "run_id": run.id,
        }),
    }))
}

#[utoipa::path(get, path = "/api/tasks/{workspace_id}/{name}/runs", tag = "tasks",
    responses((status = 200, body = ApiResponse<ListResponse<TaskRun>>))
)]
async fn list_task_runs(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((workspace_id, name)): Path<(i32, String)>,
) -> Result<Json<ApiResponse<ListResponse<TaskRun>>>> {
    let runs = ctx.db.list_task_runs(workspace_id, Some(&name), 50).await?;
    Ok(Json(ApiResponse { data: ListResponse { items: runs } }))
}

#[utoipa::path(get, path = "/api/tasks/runs/{run_id}", tag = "tasks",
    responses((status = 200, body = ApiResponse<TaskRun>), (status = 404))
)]
async fn get_task_run(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(run_id): Path<i32>,
) -> Result<Json<ApiResponse<TaskRun>>> {
    let run = ctx.db.get_task_run(run_id).await?
        .ok_or_else(|| not_found("task run not found"))?;
    Ok(Json(ApiResponse { data: run }))
}
