// Terminal commands placeholder - snapshot system removed
// Future terminal commands can be added here

pub enum TerminalCommand {}

pub async fn run(_cmd: TerminalCommand, _client: &mut crate::client::GrpcClient, _json: bool) -> anyhow::Result<()> {
    anyhow::bail!("No terminal commands available")
}
