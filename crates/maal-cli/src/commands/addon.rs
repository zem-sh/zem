use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::table::DockerTable;

#[derive(Subcommand)]
pub enum AddonCommand {
    /// List installed addons
    Ls,
}

pub async fn run(cmd: AddonCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        AddonCommand::Ls => {
            let addons = client.list_addons().await?;

            if json {
                let items: Vec<serde_json::Value> = addons
                    .iter()
                    .map(|a| serde_json::json!({
                        "name": a.name,
                        "kind": a.kind,
                        "commands": a.commands,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if addons.is_empty() {
                println!("{}", "No addons installed.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["NAME", "KIND", "COMMANDS"]);
            for a in &addons {
                table.add_row(vec![
                    a.name.clone(),
                    a.kind.clone(),
                    a.commands.join(", "),
                ]);
            }
            table.print();
        }
    }

    Ok(())
}
