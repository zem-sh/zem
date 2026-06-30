mod addon_manager;
mod commands;
mod constant;
mod db;
mod grpc;
mod shell_integration;
mod util;

fn main() -> anyhow::Result<()> {
    commands::run()
}
