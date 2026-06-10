use clap::Subcommand;

use crate::client::GrpcClient;
use super::pane_addon;
use super::workspace_addon;

#[derive(Subcommand)]
pub enum AddonCommand {
    /// Pane addon management
    Pane {
        #[command(subcommand)]
        command: pane_addon::PaneAddonCommand,
    },

    /// Workspace addon management
    Workspace {
        #[command(subcommand)]
        command: workspace_addon::WorkspaceAddonCommand,
    },
}

pub async fn run(cmd: AddonCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        AddonCommand::Pane { command } => {
            return pane_addon::run(command, client, json).await;
        }
        AddonCommand::Workspace { command } => {
            return workspace_addon::run(command, client, json).await;
        }
    }
}
