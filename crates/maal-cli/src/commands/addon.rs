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
                    .map(|a| {
                        let commands: Vec<serde_json::Value> = a.commands.iter().map(|c| {
                            serde_json::json!({
                                "name": c.name,
                                "description": c.description,
                            })
                        }).collect();
                        let collections: Vec<serde_json::Value> = a.collections.iter().map(|c| {
                            serde_json::json!({
                                "id": c.id,
                                "name": c.name,
                            })
                        }).collect();
                        serde_json::json!({
                            "id": a.id,
                            "name": a.name,
                            "type": a.r#type,
                            "version": a.version,
                            "commands": commands,
                            "collections": collections,
                        })
                    })
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if addons.is_empty() {
                println!("{}", "No addons installed.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "NAME", "TYPE", "VERSION", "COMMANDS", "COLLECTIONS"]);
            for a in &addons {
                let cmd_names: Vec<String> = a.commands.iter().map(|c| c.name.clone()).collect();
                let coll_names: Vec<String> = a.collections.iter().map(|c| c.id.clone()).collect();
                table.add_row(vec![
                    a.id.clone(),
                    a.name.clone(),
                    a.r#type.clone(),
                    a.version.clone(),
                    cmd_names.join(", "),
                    coll_names.join(", "),
                ]);
            }
            table.print();
        }
    }

    Ok(())
}
