use maal_common::proto::Env as ProtoEnv;
use maal_common::Env;

pub(super) fn env_to_proto(e: Env) -> ProtoEnv {
    ProtoEnv {
        key: e.key,
        value: e.value,
        environment: e.environment,
        created_at: e.created_at,
        updated_at: e.updated_at,
    }
}
