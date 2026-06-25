mod addon_manager;
mod commands;
mod constant;
mod db;
mod grpc;
mod util;

fn main() -> anyhow::Result<()> {
    commands::run()
}
