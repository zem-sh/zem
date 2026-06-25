use crate::db::Environment;
use maal_common::proto::Environment as ProtoEnvironment;

pub(super) fn environment_to_proto(env: Environment) -> ProtoEnvironment {
    ProtoEnvironment {
        id: env.id,
        workspace_id: env.workspace_id,
        name: env.name,
        created_at: env.created_at,
        updated_at: env.updated_at,
    }
}
