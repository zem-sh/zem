use clap::Subcommand;
use colored::Colorize;

#[derive(Subcommand, Clone)]
pub enum FocusCommand {
    /// Show the currently focused connection
    Get,
    /// Set the focused connection
    Set {
        /// Connection name (e.g. "local", "staging")
        name: String,
    },
}

pub fn run(cmd: FocusCommand, json: bool) -> anyhow::Result<()> {
    match cmd {
        FocusCommand::Get => {
            let focused = super::connection::get_focused_connection();

            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({ "focused": focused }))?
                );
                return Ok(());
            }

            println!("Focused connection: {}", focused.cyan().bold());
        }

        FocusCommand::Set { name } => {
            super::connection::set_focused_connection(&name)?;

            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({ "focused": name }))?
                );
                return Ok(());
            }

            println!(
                "{} Focused connection set to '{}'",
                "✓".green().bold(),
                name.cyan()
            );
        }
    }

    Ok(())
}
