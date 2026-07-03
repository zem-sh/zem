use super::context::ServiceContext;
use super::helpers::internal_err;
use zem_common::proto::{
    CreateTabRequest, CreateTabResponse, DeleteTabRequest, DeleteTabResponse, ListTabsRequest,
    ListTabsResponse, Tab as ProtoTab, UpdateTabRequest, UpdateTabResponse,
};
use zem_common::types::Tab;
use serde_json::json;
use tonic::{Request, Response, Status};

pub(super) fn tab_to_proto(t: Tab) -> ProtoTab {
    ProtoTab {
        id: t.id,
        workspace_id: t.workspace_id,
        name: t.name,
        icon: t.icon,
        position: t.position,
        pinned: t.pinned,
        created_at: t.created_at,
        updated_at: t.updated_at,
    }
}

pub(super) async fn list_tabs(
    ctx: &dyn ServiceContext,
    request: Request<ListTabsRequest>,
) -> Result<Response<ListTabsResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let tabs = db.list_tabs(req.workspace_id).await.map_err(internal_err)?;
    let proto_tabs = tabs.into_iter().map(tab_to_proto).collect();
    Ok(Response::new(ListTabsResponse { tabs: proto_tabs }))
}

pub(super) async fn create_tab(
    ctx: &dyn ServiceContext,
    request: Request<CreateTabRequest>,
) -> Result<Response<CreateTabResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let tab = db
        .create_tab(req.workspace_id, &req.name, req.icon.as_deref())
        .await
        .map_err(internal_err)?;

    let event_payload = json!({
        "tab_id": tab.id,
        "workspace_id": tab.workspace_id,
        "name": tab.name,
    });
    ctx.addon_manager().fire_app_event("tab_created", &event_payload).await;
    ctx.broadcast_event("tab_created", &event_payload);

    Ok(Response::new(CreateTabResponse {
        tab: Some(tab_to_proto(tab)),
    }))
}

pub(super) async fn update_tab(
    ctx: &dyn ServiceContext,
    request: Request<UpdateTabRequest>,
) -> Result<Response<UpdateTabResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let tab = db
        .update_tab(
            req.id,
            req.name.as_deref(),
            req.icon.as_deref(),
            req.position,
            req.pinned,
        )
        .await
        .map_err(internal_err)?;

    let event_payload = json!({
        "tab_id": tab.id,
        "workspace_id": tab.workspace_id,
        "name": tab.name,
    });
    ctx.addon_manager().fire_app_event("tab_updated", &event_payload).await;
    ctx.broadcast_event("tab_updated", &event_payload);

    Ok(Response::new(UpdateTabResponse {
        tab: Some(tab_to_proto(tab)),
    }))
}

pub(super) async fn delete_tab(
    ctx: &dyn ServiceContext,
    request: Request<DeleteTabRequest>,
) -> Result<Response<DeleteTabResponse>, Status> {
    let req = request.into_inner();
    let tab_id = req.id;

    let workspace_id = {
        let db_lock = ctx.db().lock().await;
        if let Ok(panes) = db_lock.list_panes_by_tab(tab_id).await {
            for pane in panes {
                let _ = ctx.addon_manager().on_destroy(&pane.kind, pane.id, "user").await;
                ctx.addon_manager().deactivate_session(&pane.kind, pane.id).await;
            }
        }
        match db_lock.get_tab(tab_id).await {
            Ok(Some(tab)) => tab.workspace_id,
            _ => 0,
        }
    };

    {
        let db_lock = ctx.db().lock().await;
        db_lock.delete_tab(tab_id).await.map_err(internal_err)?;
    }

    let event_payload = json!({
        "tab_id": tab_id,
        "workspace_id": workspace_id,
    });
    ctx.addon_manager().fire_app_event("tab_deleted", &event_payload).await;
    ctx.broadcast_event("tab_deleted", &event_payload);

    Ok(Response::new(DeleteTabResponse {}))
}
