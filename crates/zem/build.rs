fn main() -> Result<(), Box<dyn std::error::Error>> {
    connectrpc_build::Config::new()
        .files(&["proto/zem.proto", "proto/admin.proto", "proto/addon_lifecycle.proto", "proto/addon_db.proto"])
        .includes(&["proto/"])
        .include_file("_connectrpc.rs")
        .compile()?;
    Ok(())
}
