use maal_common::proto::Task as ProtoTask;
use maal_common::Task;

pub(super) fn task_to_proto(t: Task) -> ProtoTask {
    ProtoTask {
        name: t.name,
        command: t.command,
        description: Some(t.description),
        depends: t.depends,
    }
}
