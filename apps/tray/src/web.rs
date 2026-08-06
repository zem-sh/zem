use anyhow::{Context, Result};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::net::{SocketAddr, TcpStream};
#[cfg(unix)]
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

pub const WEB_HOST: &str = "127.0.0.1";
pub const WEB_PORT: u16 = 1420;
const WEB_PID_FILE: &str = "web.pid";
const WEB_LOG_FILE: &str = "web.log";
const PRODUCTION_PID_FILE: &str = "web-production.pid";
const PRODUCTION_LOG_FILE: &str = "web-production.log";
const WEB_PACKAGE_FILE: &str = "apps/web/package.json";
const STARTUP_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Debug, Clone)]
pub struct WebStatus {
    pub pid: u32,
    pub url: String,
}

pub fn status(data_dir: &Path) -> Option<WebStatus> {
    let pid = read_pid(data_dir)?;
    if !is_process_running(pid) || !is_dev_process(pid) {
        return None;
    }
    Some(WebStatus {
        pid,
        url: web_url(),
    })
}

pub fn start(data_dir: &Path, project_dir: Option<&Path>) -> Result<WebStatus> {
    if let Some(status) = status(data_dir) {
        anyhow::bail!("Web app is already running (PID: {})", status.pid);
    }

    let pid_path = data_dir.join(WEB_PID_FILE);
    let _ = fs::remove_file(&pid_path);
    let project_dir = resolve_project_dir(project_dir)?;
    if TcpStream::connect_timeout(
        &SocketAddr::from(([127, 0, 0, 1], WEB_PORT)),
        Duration::from_millis(100),
    )
    .is_ok()
    {
        anyhow::bail!(
            "web app port {} is already in use; stop the existing process first",
            WEB_PORT
        );
    }
    let log_path = data_dir.join(WEB_LOG_FILE);
    fs::create_dir_all(data_dir).context("failed to create Zem data directory")?;

    let mut log = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .with_context(|| format!("failed to open {}", log_path.display()))?;
    writeln!(log, "\n--- starting Zem web app ---")?;

    let stdout = log
        .try_clone()
        .context("failed to clone web server log handle")?;
    let stderr = log;
    let web_dir = project_dir.join("apps/web");
    let mut command = Command::new("pnpm");
    command
        .args(["exec", "vite", "--host", WEB_HOST])
        .current_dir(&web_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::from(stdout))
        .stderr(Stdio::from(stderr));
    #[cfg(unix)]
    unsafe {
        command.pre_exec(|| {
            if libc::setpgid(0, 0) == -1 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }
    let child = command.spawn().with_context(|| {
        format!(
            "failed to start web app with pnpm from {}",
            web_dir.display()
        )
    })?;

    let pid = child.id();
    fs::write(&pid_path, pid.to_string()).context("failed to write web app PID file")?;

    if !wait_until_ready(pid) {
        let _ = terminate_process(pid);
        let _ = fs::remove_file(&pid_path);
        anyhow::bail!(
            "web app did not start on {}:{}; see {}",
            WEB_HOST,
            WEB_PORT,
            log_path.display()
        );
    }

    Ok(WebStatus {
        pid,
        url: web_url(),
    })
}

pub fn stop(data_dir: &Path) -> Result<()> {
    let pid_path = data_dir.join(WEB_PID_FILE);
    let Some(pid) = read_pid(data_dir) else {
        println!("Web app is not running");
        return Ok(());
    };

    if !is_process_running(pid) {
        let _ = fs::remove_file(pid_path);
        println!("Web app is not running (stale PID file)");
        return Ok(());
    }

    terminate_process(pid)?;
    let _ = fs::remove_file(pid_path);
    println!("Web app stopped");
    Ok(())
}

pub fn open(data_dir: &Path, project_dir: Option<&Path>) -> Result<WebStatus> {
    let status = match status(data_dir) {
        Some(status) => status,
        None => start(data_dir, project_dir)?,
    };
    opener::open_browser(&status.url)
        .with_context(|| format!("failed to open web app at {}", status.url))?;
    Ok(status)
}

pub fn print_status(data_dir: &Path) -> Result<()> {
    match status(data_dir) {
        Some(status) => println!(
            "Web app is running (PID: {}, URL: {}, Project: {})",
            status.pid,
            status.url,
            resolve_project_dir(None)
                .map(|path| path.display().to_string())
                .unwrap_or_else(|_| "unknown".to_string())
        ),
        None => println!("Web app is not running"),
    }
    Ok(())
}

pub fn production_start(data_dir: &Path, bundle_dir: Option<&Path>) -> Result<WebStatus> {
    let pid_path = data_dir.join(PRODUCTION_PID_FILE);
    if let Some(pid) = read_pid_file(&pid_path) {
        if is_process_running(pid) && is_production_process(pid) {
            anyhow::bail!("Production web app is already running (PID: {})", pid);
        }
        if is_process_running(pid) {
            anyhow::bail!(
                "production PID file points to another process (PID: {}); refusing to replace it",
                pid
            );
        }
        let _ = fs::remove_file(&pid_path);
    }

    let bundle_dir = crate::static_server::resolve_bundle_dir(bundle_dir)?;
    if TcpStream::connect_timeout(
        &SocketAddr::from(([127, 0, 0, 1], WEB_PORT)),
        Duration::from_millis(100),
    )
    .is_ok()
    {
        anyhow::bail!(
            "web app port {} is already in use; stop the existing process first",
            WEB_PORT
        );
    }
    let log_path = data_dir.join(PRODUCTION_LOG_FILE);
    fs::create_dir_all(data_dir).context("failed to create Zem data directory")?;
    let log = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .with_context(|| format!("failed to open {}", log_path.display()))?;

    let stdout = log.try_clone().context("failed to clone web log handle")?;
    let stderr = log;
    let executable = std::env::current_exe().context("failed to locate zem-tray executable")?;
    let mut process = Command::new(executable);
    process
        .args(["web", "serve", "--bundle-dir"])
        .arg(&bundle_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::from(stdout))
        .stderr(Stdio::from(stderr));
    #[cfg(unix)]
    unsafe {
        process.pre_exec(|| {
            if libc::setpgid(0, 0) == -1 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }
    let child = process
        .spawn()
        .context("failed to start production web server")?;
    let pid = child.id();
    fs::write(&pid_path, pid.to_string()).context("failed to write production web PID file")?;

    if !wait_until_ready(pid) {
        let _ = terminate_process(pid);
        let _ = fs::remove_file(&pid_path);
        anyhow::bail!(
            "production web app did not start on {}:{}; see {}",
            WEB_HOST,
            WEB_PORT,
            log_path.display()
        );
    }

    Ok(WebStatus {
        pid,
        url: web_url(),
    })
}

pub fn production_status(data_dir: &Path) -> Option<WebStatus> {
    let pid = read_pid_file(&data_dir.join(PRODUCTION_PID_FILE))?;
    (is_process_running(pid) && is_production_process(pid)).then_some(WebStatus {
        pid,
        url: web_url(),
    })
}

pub fn production_stop(data_dir: &Path) -> Result<()> {
    let pid_path = data_dir.join(PRODUCTION_PID_FILE);
    let Some(pid) = read_pid_file(&pid_path) else {
        println!("Production web app is not running");
        return Ok(());
    };
    if is_process_running(pid) && is_production_process(pid) {
        terminate_process(pid)?;
        println!("Production web app stopped");
    } else if is_process_running(pid) {
        anyhow::bail!(
            "production PID file points to another process (PID: {}); refusing to stop it",
            pid
        );
    } else {
        println!("Production web app is not running (stale PID file)");
    }
    let _ = fs::remove_file(pid_path);
    Ok(())
}

pub fn production_open(data_dir: &Path, bundle_dir: Option<&Path>) -> Result<WebStatus> {
    let status = match read_pid_file(&data_dir.join(PRODUCTION_PID_FILE)) {
        Some(pid) if is_process_running(pid) && is_production_process(pid) => WebStatus {
            pid,
            url: web_url(),
        },
        _ => production_start(data_dir, bundle_dir)?,
    };
    opener::open_browser(&status.url)
        .with_context(|| format!("failed to open web app at {}", status.url))?;
    Ok(status)
}

pub fn print_production_status(data_dir: &Path) -> Result<()> {
    match read_pid_file(&data_dir.join(PRODUCTION_PID_FILE)) {
        Some(pid) if is_process_running(pid) && is_production_process(pid) => {
            println!(
                "Production web app is running (PID: {}, URL: {})",
                pid,
                web_url()
            )
        }
        Some(pid) if is_process_running(pid) => println!(
            "Production web app PID file points to another process (PID: {})",
            pid
        ),
        Some(_) => println!("Production web app is not running (stale PID file)"),
        None => println!("Production web app is not running"),
    }
    Ok(())
}

pub fn web_url() -> String {
    format!("http://{}:{}", WEB_HOST, WEB_PORT)
}

fn read_pid_file(path: &Path) -> Option<u32> {
    fs::read_to_string(path)
        .ok()
        .and_then(|value| value.trim().parse().ok())
}

fn is_dev_process(pid: u32) -> bool {
    #[cfg(unix)]
    {
        let output = Command::new("ps")
            .args(["-p", &pid.to_string(), "-o", "command="])
            .output();
        return output
            .ok()
            .map(|output| {
                let command = String::from_utf8_lossy(&output.stdout);
                command.contains("vite") || command.contains("pnpm")
            })
            .unwrap_or(false);
    }
    #[cfg(not(unix))]
    {
        let _ = pid;
        true
    }
}

fn is_production_process(pid: u32) -> bool {
    #[cfg(unix)]
    {
        let output = Command::new("ps")
            .args(["-p", &pid.to_string(), "-o", "command="])
            .output();
        return output
            .ok()
            .map(|output| {
                let command = String::from_utf8_lossy(&output.stdout);
                command.contains("web") && command.contains("serve")
            })
            .unwrap_or(false);
    }
    #[cfg(not(unix))]
    {
        let _ = pid;
        true
    }
}

fn resolve_project_dir(explicit: Option<&Path>) -> Result<PathBuf> {
    if let Some(path) = explicit {
        return validate_project_dir(path.to_path_buf());
    }

    if let Ok(path) = std::env::var("ZEM_PROJECT_DIR") {
        return validate_project_dir(PathBuf::from(path));
    }

    let current_dir = std::env::current_dir().context("failed to determine current directory")?;
    if let Ok(path) = validate_project_dir(current_dir) {
        return Ok(path);
    }

    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors() {
            if let Ok(path) = validate_project_dir(ancestor.to_path_buf()) {
                return Ok(path);
            }
        }
    }

    anyhow::bail!("could not locate the Zem project; pass --project-dir or set ZEM_PROJECT_DIR")
}

fn validate_project_dir(path: PathBuf) -> Result<PathBuf> {
    if path.join(WEB_PACKAGE_FILE).is_file() && path.join("apps/web").is_dir() {
        Ok(path)
    } else {
        anyhow::bail!("{} does not contain {}", path.display(), WEB_PACKAGE_FILE)
    }
}

fn read_pid(data_dir: &Path) -> Option<u32> {
    fs::read_to_string(data_dir.join(WEB_PID_FILE))
        .ok()
        .and_then(|value| value.trim().parse().ok())
}

fn is_process_running(pid: u32) -> bool {
    unsafe { libc::kill(pid as i32, 0) == 0 }
}

fn terminate_process(pid: u32) -> Result<()> {
    send_signal(pid, libc::SIGTERM);

    for _ in 0..50 {
        if !is_process_running(pid) {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(100));
    }

    if is_process_running(pid) {
        send_signal(pid, libc::SIGKILL);
    }
    Ok(())
}

#[cfg(unix)]
fn send_signal(pid: u32, signal: i32) {
    unsafe {
        // The web process starts its own process group so pnpm and Vite are
        // stopped together rather than leaving a child server on port 1420.
        libc::kill(-(pid as i32), signal);
    }
}

#[cfg(not(unix))]
fn send_signal(pid: u32, signal: i32) {
    unsafe {
        libc::kill(pid as i32, signal);
    }
}

fn wait_until_ready(pid: u32) -> bool {
    let address = SocketAddr::from(([127, 0, 0, 1], WEB_PORT));
    let started = std::time::Instant::now();
    while started.elapsed() < STARTUP_TIMEOUT {
        if !is_process_running(pid) {
            return false;
        }
        if TcpStream::connect_timeout(&address, Duration::from_millis(100)).is_ok() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    false
}
