use std::fs;
use std::io::{BufRead, BufReader};
use std::thread;
use std::time::Duration;

use anyhow::{Context, Result};

use crate::constant::paths::get_log_file;

use super::get_data_dir;

pub(crate) fn handle_logs(follow: bool) -> Result<()> {
    let data_dir = get_data_dir(None);
    let log_path = get_log_file(&data_dir);

    if !log_path.exists() {
        anyhow::bail!(
            "No log file found at {}. Is the server running?",
            log_path.display()
        );
    }

    if follow {
        follow_log(&log_path)
    } else {
        print_log(&log_path)
    }
}

fn print_log(path: &std::path::Path) -> Result<()> {
    let file = fs::File::open(path).context("failed to open log file")?;
    let reader = BufReader::new(file);
    for line in reader.lines() {
        let line = line.context("failed to read log line")?;
        println!("{}", line);
    }
    Ok(())
}

fn follow_log(path: &std::path::Path) -> Result<()> {
    let file = fs::File::open(path).context("failed to open log file")?;
    let mut reader = BufReader::new(file);

    // Print existing content first
    let mut line = String::new();
    loop {
        line.clear();
        match reader.read_line(&mut line) {
            Ok(0) => break,
            Ok(_) => print!("{}", line),
            Err(e) => anyhow::bail!("failed to read log: {}", e),
        }
    }

    // Follow new content
    loop {
        thread::sleep(Duration::from_millis(100));
        line.clear();
        match reader.read_line(&mut line) {
            Ok(0) => continue,
            Ok(_) => print!("{}", line),
            Err(e) => anyhow::bail!("failed to read log: {}", e),
        }
    }
}
