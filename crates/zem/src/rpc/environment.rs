use super::context::ServiceContext;
use super::helpers::internal_err;
use crate::zem::{
    CreateEnvironmentRequest, CreateEnvironmentResponse, DeleteEnvironmentRequest,
    DeleteEnvironmentResponse, ListEnvironmentsRequest, ListEnvironmentsResponse,
    Environment as ProtoEnvironment,
};
use serde_json::json;
use connectrpc::response::Response;

pub(super) fn env_to_proto(e: crate::db::Environment) -> ProtoEnvironment {
    ProtoEnvironment {
        id: e.id,
        workspace_id: e.workspace_id,
        name: e.name,
        created_at: e.created_at,
        updated_at: e.updated_at,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    }
}

pub(super) async fn list_environments(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, ListEnvironmentsRequest>,
) -> connectrpc::ServiceResult<ListEnvironmentsResponse> {
    let req = request.view();
    let db = ctx.db();
    let envs = db.list_environments(req.workspace_id).await.map_err(internal_err)?;
    let proto_envs = envs.into_iter().map(env_to_proto).collect();
    Response::ok(ListEnvironmentsResponse {
        environments: proto_envs,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn create_environment(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, CreateEnvironmentRequest>,
) -> connectrpc::ServiceResult<CreateEnvironmentResponse> {
    let req = request.view();
    let db = ctx.db();
    let env = db.create_environment(req.workspace_id, &req.name).await.map_err(internal_err)?;

    let event_payload = json!({
        "environment_id": env.id,
        "workspace_id": env.workspace_id,
        "name": env.name,
    });
    ctx.addon_manager().fire_app_event("environment_created", &event_payload).await;
    ctx.broadcast_event("environment_created", &event_payload);

    Response::ok(CreateEnvironmentResponse {
        environment: Some(env_to_proto(env)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn delete_environment(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, DeleteEnvironmentRequest>,
) -> connectrpc::ServiceResult<DeleteEnvironmentResponse> {
    let req = request.view();
    let db = ctx.db();
    db.delete_environment(req.id).await.map_err(internal_err)?;

    let event_payload = json!({
        "environment_id": req.id,
    });
    ctx.addon_manager().fire_app_event("environment_deleted", &event_payload).await;
    ctx.broadcast_event("environment_deleted", &event_payload);

    Response::ok(DeleteEnvironmentResponse {
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}
