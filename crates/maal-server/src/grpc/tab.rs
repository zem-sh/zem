use maal_common::proto::Tab as ProtoTab;
use maal_common::types::Tab;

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
