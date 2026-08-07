mod local;
mod pane;
mod routes;
mod s3;
mod sftp;
mod types;

use zem_addon_sdk::{init, Addon};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addon = Addon::new()
        .id("com.zem.explorer")
        .name("explorer")
        .version("1.0.0")
        .description("File explorer pane")
        .author("zem")
        .collection("Explorer", "Explorer")
        .pane(pane::explorer_pane());

    init(addon).await
}
