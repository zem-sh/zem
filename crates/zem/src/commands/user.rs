use clap::Subcommand;
use colored::Colorize;

use crate::resolver::api_client;

#[derive(Subcommand, Clone)]
pub enum UserCommand {
    /// Get user info
    Get,
}

pub async fn run(cmd: UserCommand, json: bool) -> anyhow::Result<()> {
    let (client, url) = api_client("local")?;

    match cmd {
        UserCommand::Get => {
            let resp = client.get(format!("{}/api/user/info", url)).send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            let data = &body["data"];
            println!("UUID:      {}", data["uuid"].as_str().unwrap_or("").cyan());
            println!("Username:  {}", data["username"].as_str().unwrap_or(""));
            println!("Role:      {}", data["role"].as_str().unwrap_or("user"));
        }
    }

    Ok(())
}
