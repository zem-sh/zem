use serde_json::json;
use zem_addon_sdk::Action;

use crate::constants::{CALENDAR_ICON, DEFAULT_DATE_FORMAT};
use crate::settings::Settings;
use crate::status;

/// Allows picking a date format and refreshes the date display.
pub fn server_date() -> Action {
    Action::new("server_date")
        .title("Server Date")
        .icon(CALENDAR_ICON)
        .description("Current server date")
        .on_execute(|req, ctx| {
            let ctx = ctx.clone();
            let format = req
                .payload
                .get("format")
                .and_then(|v| v.as_str())
                .unwrap_or(DEFAULT_DATE_FORMAT)
                .to_string();
            async move {
                let mut settings = Settings::load(&ctx).await;
                settings.date_format = format.clone();
                settings.save(&ctx).await;
                status::update_date(&ctx).await;
                Ok(json!({ "date_format": format }))
            }
        })
}
