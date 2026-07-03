use super::context::ServiceContext;
use super::helpers::internal_err;
use zem_common::proto::{
    CreateEnvironmentRequest, CreateEnvironmentResponse, DeleteEnvironmentRequest,
    DeleteEnvironmentResponse, Environment as ProtoEnvironment, ListEnvironmentsRequest,
    ListEnvironmentsResponse,
};
use tonic::{Request, Response, Status};

use crate::db::Environment;

pub(super) fn environment_to_proto(env: Environment) -> ProtoEnvironment {
    ProtoEnvironment {
        id: env.id,
        workspace_id: env.workspace_id,
        name: env.name,
        created_at: env.created_at,
        updated_at: env.updated_at,
    }
}

pub(super) async fn list_environments(
    ctx: &dyn ServiceContext,
    request: Request<ListEnvironmentsRequest>,
) -> Result<Response<ListEnvironmentsResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let envs = db
        .list_environments(req.workspace_id)
        .await
        .map_err(internal_err)?;
    let proto_envs = envs.into_iter().map(environment_to_proto).collect();
    Ok(Response::new(ListEnvironmentsResponse {
        environments: proto_envs,
    }))
}

pub(super) async fn create_environment(
    ctx: &dyn ServiceContext,
    request: Request<CreateEnvironmentRequest>,
) -> Result<Response<CreateEnvironmentResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let env = db
        .create_environment(req.workspace_id, &req.name)
        .await
        .map_err(internal_err)?;
    Ok(Response::new(CreateEnvironmentResponse {
        environment: Some(environment_to_proto(env)),
    }))
}

pub(super) async fn delete_environment(
    ctx: &dyn ServiceContext,
    request: Request<DeleteEnvironmentRequest>,
) -> Result<Response<DeleteEnvironmentResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    db.delete_environment(req.id).await.map_err(internal_err)?;
    Ok(Response::new(DeleteEnvironmentResponse {}))
}
