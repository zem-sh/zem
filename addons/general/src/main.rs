mod actions;
mod config;
mod constants;
mod pane;
mod settings;
mod status;

use zem_addon_sdk::{init, Addon};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addon = Addon::new()
        .id("com.zem.general")
        .name("general")
        .version("1.0.0")
        .description("General purpose addon with time and date status items")
        .min_zem_version("0.0.1")
        .author("zem")
        .action(actions::server_time())
        .action(actions::server_date())
        .pane(pane::general_pane())
        .on_startup(|ctx| {
            let ctx = ctx.clone();
            async move {
                status::refresh_all(&ctx).await;
                status::spawn_refresh_task(ctx);
                Ok(())
            }
        })
        .config(config::time_format_field())
        .config(config::date_format_field());

    init(addon).await
}
