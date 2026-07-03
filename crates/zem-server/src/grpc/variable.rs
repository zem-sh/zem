use super::context::ServiceContext;
use super::helpers::internal_err;
use zem_common::proto::{
    Variable as ProtoVariable, GetVariableRequest, GetVariableResponse, ListVariableRequest, ListVariableResponse,
    RemoveVariableRequest, RemoveVariableResponse, ResolveVariableRequest, ResolveVariableResponse, SetVariableRequest,
    SetVariableResponse,
};
use zem_common::Variable;
use tonic::{Request, Response, Status};

pub(super) fn variable_to_proto(v: Variable) -> ProtoVariable {
    ProtoVariable {
        key: v.key,
        value: v.value,
        environment: v.environment,
        created_at: v.created_at,
        updated_at: v.updated_at,
    }
}

pub(super) async fn list_variable(
    ctx: &dyn ServiceContext,
    request: Request<ListVariableRequest>,
) -> Result<Response<ListVariableResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let vars = db
        .list_variables(req.workspace_id, &req.environment)
        .await
        .map_err(internal_err)?;
    let proto_vars: Vec<ProtoVariable> = vars.into_iter().map(variable_to_proto).collect();
    Ok(Response::new(ListVariableResponse { vars: proto_vars }))
}

pub(super) async fn get_variable(
    ctx: &dyn ServiceContext,
    request: Request<GetVariableRequest>,
) -> Result<Response<GetVariableResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    match db
        .get_variable(req.workspace_id, &req.environment, &req.key)
        .await
        .map_err(internal_err)?
    {
        Some(v) => Ok(Response::new(GetVariableResponse {
            var: Some(variable_to_proto(v)),
        })),
        None => Err(Status::not_found("variable not found")),
    }
}

pub(super) async fn set_variable(
    ctx: &dyn ServiceContext,
    request: Request<SetVariableRequest>,
) -> Result<Response<SetVariableResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let var = db
        .set_variable(req.workspace_id, &req.environment, &req.key, &req.value)
        .await
        .map_err(internal_err)?;
    Ok(Response::new(SetVariableResponse {
        var: Some(variable_to_proto(var)),
    }))
}

pub(super) async fn remove_variable(
    ctx: &dyn ServiceContext,
    request: Request<RemoveVariableRequest>,
) -> Result<Response<RemoveVariableResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    db.remove_variable(req.workspace_id, &req.environment, &req.key)
        .await
        .map_err(internal_err)?;
    Ok(Response::new(RemoveVariableResponse {}))
}

pub(super) async fn resolve_variable(
    ctx: &dyn ServiceContext,
    request: Request<ResolveVariableRequest>,
) -> Result<Response<ResolveVariableResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let env_map = db
        .resolve_variable(req.workspace_id, &req.environment)
        .await
        .map_err(internal_err)?;
    Ok(Response::new(ResolveVariableResponse { vars: env_map }))
}
