use axum::extract::{Extension, Path, Query};
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use std::sync::Arc;
use utoipa::IntoParams;

use super::api_types::{
    validate_command, validate_name, validate_optional_string, AddTaskBody, ApiResponse,
    ListResponse, RunTaskBody, MAX_DESCRIPTION_LEN,
};
use super::context::AppContext;
use super::helpers::{bad_request, not_found, too_many_requests, Result};
use super::middleware::AuthUser;

use crate::types::{Task, TaskMeta, TaskRun};

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_tasks).post(add_task))
        .route("/run", post(run_task))
        .route("/runs", get(list_task_runs))
        .route("/run/{run_id}", get(get_task_run))
        .route("/{name}/output", get(get_task_output))
}

#[derive(Deserialize, IntoParams)]
pub struct TaskQuery {
    pid: Option<i32>,
}

#[derive(Deserialize, IntoParams)]
pub struct RunTaskQuery {
    pid: Option<i32>,
    name: Option<String>,
}

#[derive(Deserialize, IntoParams)]
pub struct ListTaskRunsQuery {
    pid: Option<i32>,
    name: Option<String>,
}

#[utoipa::path(get, path = "/api/task", tag = "tasks",
    params(("pid" = Option<i32>, Query), ("name" = Option<String>, Query)),
    responses((status = 200, body = ApiResponse<ListResponse<TaskMeta>>))
)]
pub async fn list_tasks(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<TaskQuery>,
) -> Result<Json<ApiResponse<ListResponse<TaskMeta>>>> {
    let pid = params.pid.unwrap_or(0);
    let tasks = ctx.db.list_task_meta(pid).await?;
    Ok(Json(ApiResponse {
        data: ListResponse { items: tasks },
    }))
}

#[utoipa::path(get, path = "/api/task/{name}/output", tag = "tasks",
    params(("pid" = Option<i32>, Query)),
    responses((status = 200, body = ApiResponse<String>), (status = 404))
)]
pub async fn get_task_output(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(name): Path<String>,
    Query(params): Query<TaskQuery>,
) -> Result<Json<ApiResponse<String>>> {
    let pid = params.pid.unwrap_or(0);
    let output = ctx
        .db
        .get_task_output(pid, &name)
        .await?
        .ok_or_else(|| not_found("task not found"))?;
    Ok(Json(ApiResponse { data: output }))
}

#[utoipa::path(post, path = "/api/task", tag = "tasks",
    request_body = AddTaskBody,
    responses((status = 201, body = ApiResponse<Task>))
)]
pub async fn add_task(
    Extension(ctx): Extension<Arc<AppContext>>,
    Json(body): Json<AddTaskBody>,
) -> Result<(StatusCode, Json<ApiResponse<Task>>)> {
    validate_name(&body.name).map_err(bad_request)?;
    validate_command(&body.command).map_err(bad_request)?;
    validate_optional_string(
        body.description.as_deref(),
        "description",
        MAX_DESCRIPTION_LEN,
    )
    .map_err(bad_request)?;
    let deps = body.depends.unwrap_or_default();
    let runners = body.allowed_runners.unwrap_or_default();
    let task = ctx
        .db
        .upsert_task(
            0,
            &body.name,
            &body.command,
            body.description.as_deref().unwrap_or(""),
            &deps,
            &runners,
        )
        .await?;

    let event_payload = serde_json::json!({ "task_name": task.name });
    ctx.addon_manager
        .fire_app_event("task_created", &event_payload)
        .await;
    ctx.broadcast_event("task_created", &event_payload, None);

    tracing::info!(
        task_name = %task.name,
        command = %task.command,
        "task created"
    );

    Ok((StatusCode::CREATED, Json(ApiResponse { data: task })))
}

#[utoipa::path(post, path = "/api/task/run", tag = "tasks",
    params(("pid" = Option<i32>, Query), ("name" = Option<String>, Query)),
    request_body = RunTaskBody,
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn run_task(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<RunTaskQuery>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let _permit = ctx
        .task_semaphore
        .try_acquire()
        .map_err(|_| too_many_requests("too many concurrent tasks"))?;

    let pid = params.pid.unwrap_or(0);
    let name = params.name.unwrap_or_default();
    let runner = ctx.task_runner.clone();
    let (tx, mut rx) = tokio::sync::mpsc::channel(256);

    let run = runner.run_task(&ctx.db, pid, &name, &auth.uuid, tx).await?;
    while let Some(_line) = rx.recv().await {}

    let task = ctx
        .db
        .get_task(pid, &name)
        .await?
        .ok_or_else(|| not_found("task not found"))?;

    tracing::info!(
        run_id = run.id,
        project_id = pid,
        task_name = %name,
        exit_code = task.last_exit_code.unwrap_or(0),
        user = %auth.username,
        "task run completed"
    );

    Ok(Json(ApiResponse {
        data: serde_json::json!({
            "exit_code": task.last_exit_code.unwrap_or(0),
            "output": task.last_output,
            "run_id": run.id,
        }),
    }))
}

#[utoipa::path(get, path = "/api/task/runs", tag = "tasks",
    params(("pid" = Option<i32>, Query), ("name" = Option<String>, Query)),
    responses((status = 200, body = ApiResponse<ListResponse<TaskRun>>))
)]
pub async fn list_task_runs(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<ListTaskRunsQuery>,
) -> Result<Json<ApiResponse<ListResponse<TaskRun>>>> {
    let pid = params.pid.unwrap_or(0);
    let name = params.name.as_deref();
    let runs = ctx.db.list_task_runs(pid, name, 50).await?;
    Ok(Json(ApiResponse {
        data: ListResponse { items: runs },
    }))
}

#[utoipa::path(get, path = "/api/task/run/{run_id}", tag = "tasks",
    responses((status = 200, body = ApiResponse<TaskRun>), (status = 404))
)]
pub async fn get_task_run(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(run_id): Path<i32>,
) -> Result<Json<ApiResponse<TaskRun>>> {
    let run = ctx
        .db
        .get_task_run(run_id)
        .await?
        .ok_or_else(|| not_found("task run not found"))?;
    Ok(Json(ApiResponse { data: run }))
}
