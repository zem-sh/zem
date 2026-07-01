use maal_common::proto::Workspace as ProtoWorkspace;
use maal_common::types::Workspace;

pub(super) fn workspace_to_proto(ws: Workspace) -> ProtoWorkspace {
    ProtoWorkspace {
        id: ws.id,
        name: ws.name,
        cwd: ws.cwd,
        icon: ws.icon,
        position: ws.position,
        pinned: ws.pinned,
        active_environment_id: ws.active_environment_id,
        created_at: ws.created_at,
        updated_at: ws.updated_at,
    }
}
