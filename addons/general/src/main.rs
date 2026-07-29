use serde_json::json;
use zem_addon_sdk::{init, Addon, Command, ConfigField, Pane, Action};

const TIME_COLORS: &[&str] = &[
    "#10B981", // green
    "#F59E0B", // yellow
    "#6B7280", // gray
    "#EF4444", // red
    "#8B5CF6", // purple
    "#EC4899", // pink
    "#06B6D4", // cyan
];

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addon = Addon::new()
        .id("com.zem.general")
        .name("general")
        .version("1.0.0")
        .description("General purpose addon with time and date status items")
        .min_zem_version("0.0.1")
        .author("zem")
        .action(Action::new("server_time").title("Server Time").icon("nerd:clock").description("Current server time"))
        .action(Action::new("server_date").title("Server Date").icon("nerd:calendar").description("Current server date"))
        .on_startup(|_payload, ctx| {
            let ctx = ctx.clone();
            async move {
                update_time(&ctx).await;
                update_date(&ctx).await;

                // Background timer to update time every minute
                tokio::spawn(async move {
                    let mut interval = tokio::time::interval(tokio::time::Duration::from_secs(60));
                    interval.tick().await;
                    loop {
                        interval.tick().await;
                        update_time(&ctx).await;
                    }
                });

                Ok(())
            }
        })
        .command(
            Command::new("cycle_time_color", |_pane, ctx| {
                let ctx = ctx.clone();
                async move {
                    let mut settings = ctx.get_settings().await.unwrap_or(json!({}));
                    let current_idx = settings.get("time_color_index")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0) as usize;
                    let next_idx = (current_idx + 1) % TIME_COLORS.len();
                    settings["time_color_index"] = json!(next_idx);
                    ctx.set_settings(&settings).await.ok();
                    update_time(&ctx).await;
                    Ok(json!({ "color": TIME_COLORS[next_idx] }))
                }
            })
            .title("Change Color")
            .icon("🎨"),
        )
        .command(
            Command::new("set_date_format", |_pane, ctx| {
                let ctx = ctx.clone();
                async move {
                    let payload: serde_json::Value = ctx.payload()?;
                    let format = payload.get("format")
                        .and_then(|v| v.as_str())
                        .unwrap_or("long");
                    tracing::info!("set_date_format: format={}", format);
                    
                    let mut settings = ctx.get_settings().await.unwrap_or(json!({}));
                    tracing::info!("set_date_format: before={}", settings);
                    
                    settings["date_format"] = json!(format);
                    
                    if let Err(e) = ctx.set_settings(&settings).await {
                        tracing::error!("set_date_format: failed to save settings: {}", e);
                    }
                    
                    let verify = ctx.get_settings().await.unwrap_or(json!({}));
                    tracing::info!("set_date_format: after={}", verify);
                    
                    update_date(&ctx).await;
                    Ok(json!({ "date_format": format }))
                }
            })
            .title("Date Format")
            .icon("📅"),
        )
        .config(
            ConfigField::new("time_format")
                .label("Time Format")
                .field_type("string")
                .default("24h")
                .description("Choose between 12h and 24h time format")
                .choice("24h", "24 Hour")
                .choice("12h", "12 Hour (AM/PM)"),
        )
        .config(
            ConfigField::new("date_format")
                .label("Date Format")
                .field_type("string")
                .default("long")
                .description("Choose date format")
                .choice("long", "Long (2024-01-20 Saturday)")
                .choice("short", "Short (01/20)")
                .choice("iso", "ISO (2024-01-20)"),
        )
        .pane(
            Pane::new("general").command(Command::new("is_ok", |_pane, _ctx| async {
                Ok(json!({ "success": true, "data": { "status": "ok" } }))
            })),
        );

    init(addon).await
}

async fn update_time(ctx: &zem_addon_sdk::AddonContext) {
    tracing::info!("update_time called");
    let settings = ctx.get_settings().await.unwrap_or(json!({}));
    let use_24h = settings.get("time_format").and_then(|v| v.as_str()).unwrap_or("24h") == "24h";
    let color_idx = settings.get("time_color_index")
        .and_then(|v| v.as_i64())
        .unwrap_or(0) as usize;
    let color = TIME_COLORS[color_idx % TIME_COLORS.len()];

    let now = chrono::Local::now();
    let time_str = if use_24h {
        now.format("%H:%M").to_string()
    } else {
        now.format("%I:%M %p").to_string()
    };

    let _ = ctx
        .set_action(
            "server_time",
            &json!({
                "view": [
                    {"type": "icon", "value": "nerd:clock", "color": color},
                    {"type": "text", "value": &time_str, "color": color}
                ],
                "action": {"type": "click", "command": "cycle_time_color"}
            }),
        )
        .await;
}

async fn update_date(ctx: &zem_addon_sdk::AddonContext) {
    let settings = ctx.get_settings().await.unwrap_or(json!({}));
    let format = settings.get("date_format").and_then(|v| v.as_str()).unwrap_or("long");

    let now = chrono::Local::now();
    let date_str = match format {
        "short" => now.format("%m/%d").to_string(),
        "iso" => now.format("%Y-%m-%d").to_string(),
        _ => now.format("%Y-%m-%d (%A)").to_string(),
    };

    if let Err(e) = ctx
        .set_action(
            "server_date",
            &json!({
                "view": [
                    {"type": "icon", "value": "nerd:calendar", "color": "#888"},
                    {"type": "text", "value": &date_str, "color": "#888"}
                ],
                "action": {
                    "type": "select",
                    "command": "set_date_format",
                    "current_value": format,
                    "options": [
                        {"value": "long", "label": "Long (2024-01-20 Saturday)"},
                        {"value": "short", "label": "Short (01/20)"},
                        {"value": "iso", "label": "ISO (2024-01-20)"}
                    ]
                }
            }),
        )
        .await
    {
        tracing::error!("update_date failed: {}", e);
    }
}
