use axum::extract::{Extension, Path, Query};
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use std::sync::Arc;
use utoipa::IntoParams;

use super::api_types::{
    validate_name, validate_optional_string, validate_script, AddTaskBody, ApiResponse,
    ListResponse, RunTaskBody, UpdateTaskBody, MAX_DESCRIPTION_LEN, MAX_VALUE_LEN,
};
use super::context::AppContext;
use super::guard::{check_access, Permission};
use super::helpers::{bad_request, not_found, too_many_requests, Result};
use super::middleware::AuthUser;

use crate::addon_manager::{OperationKind, OperationScope};
use crate::types::{
    Task, TaskExecutor, TaskMeta, TaskOperationKind, TaskOperationScope, TaskRun, TaskSchedule,
};

fn operation_kind(kind: TaskOperationKind) -> OperationKind {
    match kind {
        TaskOperationKind::Query => OperationKind::Query,
        TaskOperationKind::Mutation => OperationKind::Mutation,
    }
}

fn operation_scope(scope: TaskOperationScope) -> OperationScope {
    match scope {
        TaskOperationScope::Server => OperationScope::Server,
        TaskOperationScope::Session => OperationScope::Session,
    }
}

async fn validate_executor(
    ctx: &AppContext,
    session_id: i32,
    executor: &TaskExecutor,
) -> std::result::Result<(), String> {
    let TaskExecutor::AddonOperation {
        addon_id,
        operation,
        kind,
        scope,
        params,
    } = executor
    else {
        return Ok(());
    };
    validate_name(addon_id)?;
    validate_name(operation)?;
    validate_optional_string(Some(params.as_str()), "params", MAX_VALUE_LEN)?;
    if matches!(scope, TaskOperationScope::Session) {
        if session_id <= 0
            || ctx
                .db
                .get_session(session_id)
                .await
                .map_err(|e| e.to_string())?
                .is_none()
        {
            return Err(format!("session '{}' not found", session_id));
        }
    }
    ctx.addon_manager
        .validate_backend_operation(
            addon_id,
            operation_kind(*kind),
            operation_scope(*scope),
            operation,
        )
        .await
}

fn validate_schedule(schedule: &TaskSchedule) -> std::result::Result<(), String> {
    let date = match schedule {
        TaskSchedule::Manual => return Ok(()),
        TaskSchedule::Once { run_at } => run_at,
        TaskSchedule::Interval {
            every_seconds,
            next_run_at,
        } => {
            if !(60..=31_536_000).contains(every_seconds) {
                return Err("interval must be between 60 seconds and 365 days".into());
            }
            next_run_at
        }
    };
    chrono::DateTime::parse_from_rfc3339(date)
        .map(|_| ())
        .map_err(|_| "schedule time must be an ISO 8601 date with timezone".into())
}

pub fn router() -> Router<()> {
    Router::new()
        .route(
            "/",
            get(list_tasks)
                .post(add_task)
                .put(update_task)
                .delete(remove_task),
        )
        .route("/run", post(run_task))
        .route("/cancel", post(cancel_task))
        .route("/runs", get(list_task_runs).delete(clear_task_runs))
        .route("/run/{run_id}", get(get_task_run))
        .route("/{name}/output", get(get_task_output))
}

#[derive(Deserialize, IntoParams)]
pub struct TaskQuery {
    pid: Option<i32>,
    name: Option<String>,
}

#[derive(Deserialize, IntoParams)]
pub struct RemoveTaskQuery {
    pid: Option<i32>,
    name: Option<String>,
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
    let mut tasks = ctx.db.list_task_meta(pid).await?;
    if let Some(name) = params.name.as_deref() {
        tasks.retain(|task| task.name == name);
    }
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
    auth: AuthUser,
    Json(body): Json<AddTaskBody>,
) -> Result<(StatusCode, Json<ApiResponse<Task>>)> {
    // A task is a shell script the server runs as its own user, so creating one
    // is command execution. Reading task output stays open to every role.
    check_access(&auth, &Permission::Write)?;
    validate_schedule(&body.schedule).map_err(bad_request)?;
    validate_name(&body.name).map_err(bad_request)?;
    let executor = body.executor.unwrap_or(TaskExecutor::Script);
    validate_executor(&ctx, body.session_id, &executor)
        .await
        .map_err(bad_request)?;
    match &executor {
        TaskExecutor::Script => validate_script(&body.script).map_err(bad_request)?,
        TaskExecutor::AddonOperation { .. } if !body.script.trim().is_empty() => {
            return Err(bad_request(
                "script must be empty for add-on operation tasks",
            ))
        }
        TaskExecutor::AddonOperation { .. } => {}
    }
    validate_optional_string(
        body.description.as_deref(),
        "description",
        MAX_DESCRIPTION_LEN,
    )
    .map_err(bad_request)?;
    let deps = body.depends.unwrap_or_default();
    let runners = body.allowed_runners.unwrap_or_default();
    let session_id = body.session_id;
    let task = ctx
        .db
        .upsert_task(
            session_id,
            &body.name,
            &body.script,
            body.description.as_deref().unwrap_or(""),
            &deps,
            &runners,
            &body.schedule,
            if matches!(body.schedule, TaskSchedule::Manual) {
                ""
            } else {
                &auth.uuid
            },
            &executor,
        )
        .await?;

    let event_payload = serde_json::json!({ "task_name": task.name });
    ctx.addon_manager
        .fire_app_event("task_created", &event_payload)
        .await;
    ctx.broadcast_event("task_created", &event_payload);

    tracing::info!(
        task_name = %task.name,
        script = %task.script,
        "task created"
    );

    Ok((StatusCode::CREATED, Json(ApiResponse { data: task })))
}

#[utoipa::path(put, path = "/api/task", tag = "tasks",
    params(("pid" = Option<i32>, Query), ("name" = Option<String>, Query)),
    request_body = UpdateTaskBody,
    responses((status = 200, body = ApiResponse<Task>))
)]
pub async fn update_task(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<TaskQuery>,
    auth: AuthUser,
    Json(body): Json<UpdateTaskBody>,
) -> Result<Json<ApiResponse<Task>>> {
    check_access(&auth, &Permission::Write)?;
    if let Some(schedule) = body.schedule.as_ref() {
        validate_schedule(schedule).map_err(bad_request)?;
    }
    let session_id = params.pid.unwrap_or(0);
    let name = params.name.unwrap_or_default();
    let existing = ctx
        .db
        .get_task(session_id, &name)
        .await?
        .ok_or_else(|| not_found("task not found"))?;
    let script = body.script.as_deref().unwrap_or(&existing.script);
    let executor = body.executor.unwrap_or_else(|| existing.executor.clone());
    validate_executor(&ctx, session_id, &executor)
        .await
        .map_err(bad_request)?;
    match &executor {
        TaskExecutor::Script => validate_script(script).map_err(bad_request)?,
        TaskExecutor::AddonOperation { .. } if !script.trim().is_empty() => {
            return Err(bad_request(
                "script must be empty for add-on operation tasks",
            ))
        }
        TaskExecutor::AddonOperation { .. } => {}
    }
    validate_optional_string(
        body.description.as_deref(),
        "description",
        MAX_DESCRIPTION_LEN,
    )
    .map_err(bad_request)?;
    let task = ctx
        .db
        .upsert_task(
            session_id,
            &name,
            script,
            body.description.as_deref().unwrap_or(&existing.description),
            body.depends.as_deref().unwrap_or(&existing.depends),
            body.allowed_runners
                .as_deref()
                .unwrap_or(&existing.allowed_runners),
            body.schedule.as_ref().unwrap_or(&existing.schedule),
            if let Some(schedule) = body.schedule.as_ref() {
                if matches!(schedule, TaskSchedule::Manual) {
                    ""
                } else {
                    &auth.uuid
                }
            } else {
                &existing.schedule_user_id
            },
            &executor,
        )
        .await?;
    Ok(Json(ApiResponse { data: task }))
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
    check_access(&auth, &Permission::Write)?;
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
        session_id = pid,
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

#[utoipa::path(post, path = "/api/task/cancel", tag = "tasks",
    params(("pid" = Option<i32>, Query), ("name" = Option<String>, Query)),
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn cancel_task(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<RunTaskQuery>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    check_access(&auth, &Permission::Write)?;
    let pid = params.pid.unwrap_or(0);
    let name = params.name.unwrap_or_default();
    ctx.task_runner
        .cancel_task(pid, &name)
        .await
        .map_err(|error| bad_request(error.to_string()))?;
    Ok(Json(ApiResponse {
        data: serde_json::json!({ "cancelled": true }),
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

#[utoipa::path(delete, path = "/api/task/runs", tag = "tasks",
    params(("pid" = Option<i32>, Query)),
    responses((status = 204))
)]
pub async fn clear_task_runs(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<ListTaskRunsQuery>,
    auth: AuthUser,
) -> Result<StatusCode> {
    check_access(&auth, &Permission::Write)?;
    let pid = params.pid.unwrap_or(0);
    ctx.db.clear_task_runs(pid).await?;
    ctx.db.clear_task_notifications(pid).await?;
    Ok(StatusCode::NO_CONTENT)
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

#[utoipa::path(delete, path = "/api/task", tag = "tasks",
    params(("pid" = Option<i32>, Query), ("name" = Option<String>, Query)),
    responses((status = 204))
)]
pub async fn remove_task(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<RemoveTaskQuery>,
    auth: AuthUser,
) -> Result<StatusCode> {
    check_access(&auth, &Permission::Write)?;
    let session_id = params.pid.unwrap_or(0);
    let name = params.name.unwrap_or_default();
    ctx.db.remove_task(session_id, &name).await?;
    Ok(StatusCode::NO_CONTENT)
}
