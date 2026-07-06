use super::context::ServiceContext;
use super::helpers::internal_err;
use crate::zem::{
    ListVariableRequest, ListVariableResponse, GetVariableRequest, GetVariableResponse,
    SetVariableRequest, SetVariableResponse, RemoveVariableRequest, RemoveVariableResponse,
    ResolveVariableRequest, ResolveVariableResponse, Variable as ProtoVariable,
};
use connectrpc::error::{ConnectError, ErrorCode};
use connectrpc::response::Response;

pub(super) fn var_to_proto(v: crate::types::Variable) -> ProtoVariable {
    ProtoVariable {
        key: v.key,
        value: v.value,
        environment: v.environment,
        created_at: v.created_at,
        updated_at: v.updated_at,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    }
}

pub(super) async fn list_variable(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, ListVariableRequest>,
) -> connectrpc::ServiceResult<ListVariableResponse> {
    let req = request.view();
    let db = ctx.db();
    let vars = db.list_variables(req.workspace_id, &req.environment).await.map_err(internal_err)?;
    let proto_vars = vars.into_iter().map(var_to_proto).collect();
    Response::ok(ListVariableResponse {
        vars: proto_vars,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn get_variable(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, GetVariableRequest>,
) -> connectrpc::ServiceResult<GetVariableResponse> {
    let req = request.view();
    let db = ctx.db();
    let var = db.get_variable(req.workspace_id, &req.environment, &req.key).await.map_err(internal_err)?
        .ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "variable not found".to_string()))?;
    Response::ok(GetVariableResponse {
        var: Some(var_to_proto(var)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn set_variable(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, SetVariableRequest>,
) -> connectrpc::ServiceResult<SetVariableResponse> {
    let req = request.view();
    let db = ctx.db();
    let var = db.set_variable(req.workspace_id, &req.environment, &req.key, &req.value)
        .await.map_err(internal_err)?;

    let event_payload = serde_json::json!({
        "key": var.key,
        "environment": var.environment,
        "workspace_id": req.workspace_id,
    });
    ctx.addon_manager().fire_app_event("variable_updated", &event_payload).await;
    ctx.broadcast_event("variable_updated", &event_payload);

    Response::ok(SetVariableResponse {
        var: Some(var_to_proto(var)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn remove_variable(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, RemoveVariableRequest>,
) -> connectrpc::ServiceResult<RemoveVariableResponse> {
    let req = request.view();
    let db = ctx.db();
    db.remove_variable(req.workspace_id, &req.environment, &req.key).await.map_err(internal_err)?;

    let event_payload = serde_json::json!({
        "key": req.key,
        "environment": req.environment,
        "workspace_id": req.workspace_id,
    });
    ctx.addon_manager().fire_app_event("variable_deleted", &event_payload).await;
    ctx.broadcast_event("variable_deleted", &event_payload);

    Response::ok(RemoveVariableResponse {
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn resolve_variable(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, ResolveVariableRequest>,
) -> connectrpc::ServiceResult<ResolveVariableResponse> {
    let req = request.view();
    let db = ctx.db();
    let vars_map = db.resolve_variable(req.workspace_id, &req.environment).await.map_err(internal_err)?;
    let vars: buffa::__private::HashMap<String, String> = vars_map.into_iter().collect();
    Response::ok(ResolveVariableResponse {
        vars,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}
