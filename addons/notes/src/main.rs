mod pane;
mod storage;

use zem_addon_sdk::{init, Addon};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addon = Addon::new()
        .id("com.zem.notes")
        .name("notes")
        .version("1.0.0")
        .description("Minimal Markdown notes with Vim editing")
        .author("zem")
        .collection("Notes", "Notes")
        .pane(pane::notes_pane());

    init(addon).await
}
