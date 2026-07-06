use super::context::ServiceContext;
use super::helpers::internal_err;
use crate::zem::{
    ListTasksRequest, ListTasksResponse, GetTaskRequest, GetTaskResponse,
    AddTaskRequest, AddTaskResponse, UpdateTaskRequest, UpdateTaskResponse,
    RemoveTaskRequest, RemoveTaskResponse, RunTaskRequest, RunTaskResponse,
    ListTaskRunsRequest, ListTaskRunsResponse, GetTaskRunRequest, GetTaskRunResponse,
    TaskInput, TaskOutput,
    Task as ProtoTask, TaskRun as ProtoTaskRun,
};
use connectrpc::error::{ConnectError, ErrorCode};
use connectrpc::response::Response;
use connectrpc::ServiceStream;
use futures_util::StreamExt;
use tokio::sync::mpsc;

use crate::task_runner::TaskRunner;

pub(super) fn task_to_proto(t: crate::types::Task) -> ProtoTask {
    ProtoTask {
        name: t.name,
        command: t.command,
        description: Some(t.description),
        depends: t.depends,
        status: t.status,
        last_exit_code: t.last_exit_code,
        last_output: Some(t.last_output),
        last_run_at: t.last_run_at,
        last_run_by: Some(t.last_run_by),
        allowed_runners: t.allowed_runners,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    }
}

fn task_run_to_proto(r: crate::TaskRun) -> ProtoTaskRun {
    ProtoTaskRun {
        id: r.id,
        workspace_id: r.workspace_id,
        task_name: r.task_name,
        status: r.status,
        exit_code: r.exit_code.unwrap_or(0),
        output: r.output,
        started_at: r.started_at,
        finished_at: r.finished_at,
        duration_secs: r.duration_secs,
        run_by: r.run_by,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    }
}

pub(super) async fn list_tasks(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, ListTasksRequest>,
) -> connectrpc::ServiceResult<ListTasksResponse> {
    let req = request.view();
    let db = ctx.db();
    let tasks = db.list_tasks(req.workspace_id).await.map_err(internal_err)?;
    let proto_tasks = tasks.into_iter().map(task_to_proto).collect();
    Response::ok(ListTasksResponse {
        tasks: proto_tasks,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn get_task(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, GetTaskRequest>,
) -> connectrpc::ServiceResult<GetTaskResponse> {
    let req = request.view();
    let db = ctx.db();
    let task = db.get_task(req.workspace_id, &req.name).await.map_err(internal_err)?
        .ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "task not found".to_string()))?;
    Response::ok(GetTaskResponse {
        task: Some(task_to_proto(task)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn add_task(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, AddTaskRequest>,
) -> connectrpc::ServiceResult<AddTaskResponse> {
    let req = request.view();
    let db = ctx.db();
    let deps: Vec<String> = req.depends.iter().map(|s| s.to_string()).collect();
    let runners: Vec<String> = req.allowed_runners.iter().map(|s| s.to_string()).collect();
    let task = db.upsert_task(req.workspace_id, &req.name, &req.command, req.description.as_deref().unwrap_or(""), &deps, &runners)
        .await.map_err(internal_err)?;

    let event_payload = serde_json::json!({
        "task_name": task.name,
        "workspace_id": req.workspace_id,
    });
    ctx.addon_manager().fire_app_event("task_created", &event_payload).await;
    ctx.broadcast_event("task_created", &event_payload);

    Response::ok(AddTaskResponse {
        task: Some(task_to_proto(task)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn update_task(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, UpdateTaskRequest>,
) -> connectrpc::ServiceResult<UpdateTaskResponse> {
    let req = request.view();
    let db = ctx.db();
    let existing = db.get_task(req.workspace_id, &req.name).await.map_err(internal_err)?
        .ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "task not found".to_string()))?;

    let command = req.command.as_deref().unwrap_or(&existing.command);
    let description = req.description.as_deref().unwrap_or(&existing.description);
    let depends: Vec<String> = if req.depends.is_empty() {
        existing.depends
    } else {
        req.depends.iter().map(|s| s.to_string()).collect()
    };
    let runners: Vec<String> = if req.allowed_runners.is_empty() {
        existing.allowed_runners
    } else {
        req.allowed_runners.iter().map(|s| s.to_string()).collect()
    };

    let task = db.upsert_task(req.workspace_id, &req.name, command, description, &depends, &runners)
        .await.map_err(internal_err)?;

    let event_payload = serde_json::json!({
        "task_name": task.name,
        "workspace_id": req.workspace_id,
    });
    ctx.addon_manager().fire_app_event("task_updated", &event_payload).await;
    ctx.broadcast_event("task_updated", &event_payload);

    Response::ok(UpdateTaskResponse {
        task: Some(task_to_proto(task)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn remove_task(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, RemoveTaskRequest>,
) -> connectrpc::ServiceResult<RemoveTaskResponse> {
    let req = request.view();
    let db = ctx.db();
    db.remove_task(req.workspace_id, &req.name).await.map_err(internal_err)?;

    let event_payload = serde_json::json!({
        "task_name": req.name,
        "workspace_id": req.workspace_id,
    });
    ctx.addon_manager().fire_app_event("task_deleted", &event_payload).await;
    ctx.broadcast_event("task_deleted", &event_payload);

    Response::ok(RemoveTaskResponse {
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn run_task(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, RunTaskRequest>,
) -> connectrpc::ServiceResult<RunTaskResponse> {
    let req = request.view();
    let db = ctx.db();
    let runner = TaskRunner::new();
    let (tx, mut rx) = mpsc::channel(256);

    let workspace_id = req.workspace_id;
    let task_name = req.name.to_string();
    let user_id = req.user_id.to_string();

    let run = runner.run_task(&db, workspace_id, &task_name, &user_id, tx)
        .await
        .map_err(internal_err)?;

    while let Some(_line) = rx.recv().await {}

    let updated_task = db.get_task(workspace_id, &task_name).await.map_err(internal_err)?
        .ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "task not found".to_string()))?;

    Response::ok(RunTaskResponse {
        exit_code: updated_task.last_exit_code.unwrap_or(0),
        output: updated_task.last_output,
        run_id: run.id,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn stream_task(
    ctx: &dyn ServiceContext,
    mut inbound: connectrpc::InboundStream<TaskInput>,
) -> Result<Response<ServiceStream<TaskOutput>>, ConnectError> {
    let (tx, rx) = mpsc::channel(128);
    let db = ctx.db();

    let init_msg = inbound
        .next()
        .await
        .ok_or_else(|| ConnectError::new(ErrorCode::Internal, "stream closed before init".to_string()))?
        .map_err(|e| ConnectError::new(ErrorCode::Internal, e.to_string()))?;

    if init_msg.kind() != "run" {
        return Err(ConnectError::new(
            ErrorCode::FailedPrecondition,
            format!("expected 'run' message, got: {}", init_msg.kind()),
        ));
    }

    let workspace_id = init_msg.workspace_id();
    let task_name = init_msg.task_name().to_string();
    let user_id = init_msg.user_id().to_string();

    let (output_tx, mut output_rx) = mpsc::channel(256);

    let db_clone = db.clone();
    let task_name_clone = task_name.clone();
    let user_id_clone = user_id.clone();
    let tx_clone = tx.clone();

    let runner = TaskRunner::new();
    let runner_clone = TaskRunner::new();

    tokio::spawn(async move {
        match runner.run_task(&db_clone, workspace_id, &task_name_clone, &user_id_clone, output_tx).await {
            Ok(run) => {
                let status_msg = TaskOutput {
                    workspace_id,
                    task_name: task_name_clone.clone(),
                    kind: "exit".to_string(),
                    data: serde_json::json!({
                        "exit_code": run.exit_code.unwrap_or(0),
                        "run_id": run.id,
                    }).to_string().into_bytes(),
                    __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                };
                let _ = tx_clone.send(Ok(status_msg)).await;
            }
            Err(e) => {
                let err_msg = TaskOutput {
                    workspace_id,
                    task_name: task_name_clone,
                    kind: "error".to_string(),
                    data: e.to_string().into_bytes(),
                    __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                };
                let _ = tx_clone.send(Ok(err_msg)).await;
            }
        }
    });

    let task_name_for_output = task_name.clone();
    tokio::spawn(async move {
        while let Some(line) = output_rx.recv().await {
            let output_msg = TaskOutput {
                workspace_id,
                task_name: task_name_for_output.clone(),
                kind: "output".to_string(),
                data: line.into_bytes(),
                __buffa_unknown_fields: ::buffa::UnknownFields::default(),
            };
            if tx.send(Ok(output_msg)).await.is_err() {
                break;
            }
        }
    });

    tokio::spawn(async move {
        while let Some(result) = inbound.next().await {
            if let Ok(input) = result {
                if input.kind() == "cancel" {
                    let _ = runner_clone.cancel_task(workspace_id, &task_name).await;
                    break;
                }
            }
        }
    });

    let stream = tokio_stream::wrappers::ReceiverStream::new(rx);
    Response::ok(Box::pin(stream))
}

pub(super) async fn list_task_runs(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, ListTaskRunsRequest>,
) -> connectrpc::ServiceResult<ListTaskRunsResponse> {
    let req = request.view();
    let db = ctx.db();
    let limit = if req.limit > 0 { req.limit } else { 50 };
    let runs = db.list_task_runs(req.workspace_id, Some(&req.task_name), limit)
        .await
        .map_err(internal_err)?;
    let proto_runs = runs.into_iter().map(task_run_to_proto).collect();
    Response::ok(ListTaskRunsResponse {
        runs: proto_runs,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn get_task_run(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, GetTaskRunRequest>,
) -> connectrpc::ServiceResult<GetTaskRunResponse> {
    let req = request.view();
    let db = ctx.db();
    let run = db.get_task_run(req.run_id).await.map_err(internal_err)?
        .ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "task run not found".to_string()))?;
    Response::ok(GetTaskRunResponse {
        run: Some(task_run_to_proto(run)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}
