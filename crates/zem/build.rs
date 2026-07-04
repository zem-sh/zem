fn main() -> Result<(), Box<dyn std::error::Error>> {
    tonic_build::compile_protos("proto/zem.proto")?;
    tonic_build::compile_protos("proto/admin.proto")?;
    tonic_build::compile_protos("proto/addon_lifecycle.proto")?;
    tonic_build::compile_protos("proto/addon_db.proto")?;
    Ok(())
}
