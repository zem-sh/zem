use maal_common::proto::Pane as ProtoPane;
use maal_common::types::Pane;

pub(super) fn pane_to_proto(p: Pane) -> ProtoPane {
    ProtoPane {
        id: p.id,
        tab_id: p.tab_id,
        kind: p.kind,
        name: p.name,
        icon: p.icon,
        description: p.description,
        cwd: p.cwd,
        status: p.status.to_string(),
        width: p.width,
        height: p.height,
        position: p.position,
        column_idx: p.column_idx,
        row_idx: p.row_idx,
        extra: serde_json::to_string(&p.extra).unwrap_or_default(),
        collection: p.collection,
        created_at: p.created_at,
        updated_at: p.updated_at,
    }
}
