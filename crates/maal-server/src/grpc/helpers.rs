use tonic::Status;

pub(super) fn internal_err(e: impl std::fmt::Display) -> Status {
    Status::internal(e.to_string())
}
