use super::context::ServiceContext;
use super::helpers::internal_err;
use zem_common::proto::{
    AddTaskRequest, AddTaskResponse, GetTaskRequest, GetTaskResponse, ListTasksRequest,
    ListTasksResponse, RemoveTaskRequest, RemoveTaskResponse, RunTaskRequest, RunTaskResponse,
    Task as ProtoTask, UpdateTaskRequest, UpdateTaskResponse,
};
use zem_common::Task;
use tonic::{Request, Response, Status};

pub(super) fn task_to_proto(t: Task) -> ProtoTask {
    ProtoTask {
        name: t.name,
        command: t.command,
        description: Some(t.description),
        depends: t.depends,
    }
}

pub(super) async fn list_tasks(
    ctx: &dyn ServiceContext,
    request: Request<ListTasksRequest>,
) -> Result<Response<ListTasksResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let tasks = db
        .list_tasks(req.workspace_id)
        .await
        .map_err(internal_err)?;
    let proto_tasks: Vec<ProtoTask> = tasks.into_iter().map(task_to_proto).collect();
    Ok(Response::new(ListTasksResponse { tasks: proto_tasks }))
}

pub(super) async fn get_task(
    ctx: &dyn ServiceContext,
    request: Request<GetTaskRequest>,
) -> Result<Response<GetTaskResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    match db
        .get_task(req.workspace_id, &req.name)
        .await
        .map_err(internal_err)?
    {
        Some(t) => Ok(Response::new(GetTaskResponse {
            task: Some(task_to_proto(t)),
        })),
        None => Err(Status::not_found("task not found")),
    }
}

pub(super) async fn add_task(
    ctx: &dyn ServiceContext,
    request: Request<AddTaskRequest>,
) -> Result<Response<AddTaskResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let task = db
        .upsert_task(
            req.workspace_id,
            &req.name,
            &req.command,
            req.description.as_deref().unwrap_or(""),
            &req.depends,
        )
        .await
        .map_err(internal_err)?;
    Ok(Response::new(AddTaskResponse {
        task: Some(task_to_proto(task)),
    }))
}

pub(super) async fn update_task(
    ctx: &dyn ServiceContext,
    request: Request<UpdateTaskRequest>,
) -> Result<Response<UpdateTaskResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let existing = db
        .get_task(req.workspace_id, &req.name)
        .await
        .map_err(internal_err)?
        .ok_or_else(|| Status::not_found("task not found"))?;
    let command = req.command.as_deref().unwrap_or(&existing.command);
    let description = req.description.as_deref().unwrap_or(&existing.description);
    let depends = if req.depends.is_empty() {
        &existing.depends
    } else {
        &req.depends
    };
    let task = db
        .upsert_task(req.workspace_id, &req.name, command, description, depends)
        .await
        .map_err(internal_err)?;
    Ok(Response::new(UpdateTaskResponse {
        task: Some(task_to_proto(task)),
    }))
}

pub(super) async fn remove_task(
    ctx: &dyn ServiceContext,
    request: Request<RemoveTaskRequest>,
) -> Result<Response<RemoveTaskResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    db.remove_task(req.workspace_id, &req.name)
        .await
        .map_err(internal_err)?;
    Ok(Response::new(RemoveTaskResponse {}))
}

pub(super) async fn run_task(
    ctx: &dyn ServiceContext,
    request: Request<RunTaskRequest>,
) -> Result<Response<RunTaskResponse>, Status> {
    let req = request.into_inner();
    let task_cwd = {
        let db = ctx.db().lock().await;
        db.get_task_cwd(req.workspace_id)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::invalid_argument("workspace has no cwd set"))?
    };
    let task = {
        let db = ctx.db().lock().await;
        db.get_task(req.workspace_id, &req.name)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("task not found"))?
    };
    let (exit_code, output) = run_command(&task_cwd, &task.command).await;
    Ok(Response::new(RunTaskResponse { exit_code, output }))
}

async fn run_command(cwd: &str, command: &str) -> (i32, String) {
    let output = tokio::process::Command::new("sh")
        .arg("-c")
        .arg(command)
        .current_dir(cwd)
        .output()
        .await;
    match output {
        Ok(output) => {
            let stdout = String::from_utf8_lossy(&output.stdout).to_string();
            let stderr = String::from_utf8_lossy(&output.stderr).to_string();
            let mut result = stdout;
            if !stderr.is_empty() {
                if !result.is_empty() {
                    result.push('\n');
                }
                result.push_str(&stderr);
            }
            (output.status.code().unwrap_or(-1), result)
        }
        Err(e) => (-1, format!("failed to run command: {e}")),
    }
}
