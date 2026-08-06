use std::cell::RefCell;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::Duration;

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use tao::event::{Event, StartCause};
use tao::event_loop::{ControlFlow, EventLoop, EventLoopBuilder};
use tray_icon::menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tray_icon::{Icon, TrayIconBuilder};

use crate::{
    is_process_running, read_pid, read_server_info, web, DATABASE_FILE, DEFAULT_HOST, DEFAULT_PORT,
};

#[derive(Debug, Clone, Deserialize)]
struct AddonManifest {
    #[allow(dead_code)]
    id: String,
    name: String,
    version: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    author: String,
    #[serde(default)]
    license: String,
}

impl AddonManifest {
    fn load(dir: &Path) -> Result<Self, String> {
        let path = dir.join("manifest.toml");
        let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
        toml::from_str(&content).map_err(|e| e.to_string())
    }
}

fn get_tray_pid_file(data_dir: &Path) -> PathBuf {
    data_dir.join(crate::TRAY_PID_FILE)
}

fn get_tray_config_file(data_dir: &Path) -> PathBuf {
    data_dir.join(crate::TRAY_CONFIG_FILE)
}

fn get_log_file(data_dir: &Path) -> PathBuf {
    data_dir.join(crate::LOG_FILE)
}

const STATUS_POLL_INTERVAL: Duration = Duration::from_secs(2);
const UPDATE_CHECK_INTERVAL: Duration = Duration::from_secs(15 * 60);
const CHECK_UPDATES_ITEM_ID: &str = "addon-check-updates";
const TRAY_LABEL: &str = "sh.zem.tray";

/// Internal user event used to trigger a status refresh from a background thread.
#[derive(Debug)]
enum UserEvent {
    Refresh,
    /// Latest-known release tag per GitHub-sourced addon (None = check failed).
    UpdateCheck(HashMap<String, Option<String>>),
}

struct TrayPidGuard {
    path: PathBuf,
}

impl Drop for TrayPidGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

/// Tray persistence config stored in `tray.json` inside the data dir.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct TrayConfig {
    /// Whether the tray icon is currently shown.
    #[serde(default = "default_true")]
    visible: bool,
    /// Whether the tray auto-starts at login.
    #[serde(default)]
    autostart: bool,
}

fn default_true() -> bool {
    true
}

impl Default for TrayConfig {
    fn default() -> Self {
        Self {
            visible: true,
            autostart: false,
        }
    }
}

impl TrayConfig {
    fn load(data_dir: &Path) -> Self {
        let path = get_tray_config_file(data_dir);
        fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    fn save(&self, data_dir: &Path) -> Result<()> {
        fs::create_dir_all(data_dir).context("failed to create data directory")?;
        let path = get_tray_config_file(data_dir);
        let json = serde_json::to_string_pretty(self).context("failed to serialize tray config")?;
        fs::write(&path, json).context("failed to write tray config")
    }
}

/// Menu item handles kept alive so we can update text / enabled state live.
struct TrayMenu {
    status: MenuItem,
    start: MenuItem,
    stop: MenuItem,
    restart: MenuItem,
    open_dir: MenuItem,
    open_config: MenuItem,
    open_logs: MenuItem,
    web_status: MenuItem,
    web_start: MenuItem,
    web_stop: MenuItem,
    launch_at_login: CheckMenuItem,
    hide_tray: MenuItem,
    quit: MenuItem,
    /// Nested "Add-ons" submenu, rebuilt live when the installed addon set changes.
    addons: Submenu,
    /// Fingerprint of the addon set the `addons` submenu currently shows.
    addons_fingerprint: RefCell<String>,
    /// Latest-known release tag per addon name (from the background update check).
    updates: RefCell<HashMap<String, Option<String>>>,
    /// Sends a signal to the background update-check thread to re-check now.
    update_trigger: mpsc::Sender<()>,
}

/// Returns the PID of a currently-running tray, if any.
fn tray_pid(data_dir: &Path) -> Option<u32> {
    fs::read_to_string(get_tray_pid_file(data_dir))
        .ok()
        .and_then(|s| s.trim().parse::<u32>().ok())
        .filter(|&pid| is_process_running(pid) && is_tray_process(pid))
}

fn is_tray_process(pid: u32) -> bool {
    #[cfg(unix)]
    {
        let output = std::process::Command::new("ps")
            .args(["-p", &pid.to_string(), "-o", "command="])
            .output();
        return output
            .ok()
            .map(|output| String::from_utf8_lossy(&output.stdout).contains("zem-tray"))
            .unwrap_or(false);
    }
    #[cfg(not(unix))]
    {
        let _ = pid;
        true
    }
}

/// Single source of truth for "is login autostart enabled". On macOS the
/// LaunchAgent plist is what actually launches at login, so its presence
/// decides; elsewhere we fall back to the persisted config flag.
fn autostart_enabled(data_dir: &Path) -> bool {
    #[cfg(target_os = "macos")]
    {
        let _ = data_dir;
        launch_agent_loaded()
    }
    #[cfg(not(target_os = "macos"))]
    {
        TrayConfig::load(data_dir).autostart
    }
}

pub(crate) fn run(data_dir: &Path) -> Result<()> {
    // Refuse to double-launch: if a tray is already running, bail out (mirrors
    // `server start`'s PID-file check).
    let pid_path = get_tray_pid_file(data_dir);
    if let Some(pid) = tray_pid(data_dir) {
        anyhow::bail!(
            "Tray is already running (PID: {}). Run `zem-tray hide` to stop it first.",
            pid
        );
    }
    // Stale pid file — clean it up so we can take over.
    let _ = fs::remove_file(&pid_path);

    let config = TrayConfig::load(data_dir);
    if !config.visible {
        println!("Tray is hidden. Run `zem-tray show` to show it again.");
        return Ok(());
    }

    // Record our PID so `zem-tray hide` can find and stop us.
    fs::create_dir_all(data_dir)?;
    fs::write(&pid_path, std::process::id().to_string())
        .context("failed to write tray pid file")?;
    let _pid_guard = TrayPidGuard {
        path: pid_path.clone(),
    };

    let event_loop: EventLoop<UserEvent> = EventLoopBuilder::with_user_event().build();

    let (update_trigger, update_rx) = mpsc::channel::<()>();
    let (menu, items) = build_menu(data_dir, update_trigger)?;

    let icon = build_icon()?;
    let tray = TrayIconBuilder::new()
        .with_menu(Box::new(menu))
        .with_icon(icon)
        .with_tooltip("Zem Server")
        .with_menu_on_left_click(true)
        .with_menu_on_right_click(true)
        .build()
        .context("failed to create tray icon")?;

    // Keep the tray alive for the whole event loop.
    let _tray = tray;

    // Refresh status periodically from a background thread.
    let proxy = event_loop.create_proxy();
    std::thread::spawn(move || loop {
        std::thread::sleep(STATUS_POLL_INTERVAL);
        if proxy.send_event(UserEvent::Refresh).is_err() {
            break;
        }
    });

    // Check for addon updates: once at startup, then on a slow cadence, and
    // immediately whenever the tray's "Check for Updates" item is clicked.
    let proxy = event_loop.create_proxy();
    let update_dir = data_dir.to_path_buf();
    std::thread::spawn(move || {
        let runtime = match tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
        {
            Ok(rt) => rt,
            Err(_) => return,
        };
        loop {
            let updates = runtime.block_on(check_addon_updates(&update_dir));
            if proxy.send_event(UserEvent::UpdateCheck(updates)).is_err() {
                break;
            }
            match update_rx.recv_timeout(UPDATE_CHECK_INTERVAL) {
                Ok(()) => continue, // manual trigger → check again immediately
                Err(RecvTimeoutError::Timeout) => continue,
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
    });

    let data_dir = data_dir.to_path_buf();
    let menu_channel = MenuEvent::receiver();

    refresh_status(&data_dir, &items);

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;

        match event {
            Event::NewEvents(StartCause::Init) => refresh_status(&data_dir, &items),
            Event::UserEvent(UserEvent::Refresh) => refresh_status(&data_dir, &items),
            Event::UserEvent(UserEvent::UpdateCheck(updates)) => {
                *items.updates.borrow_mut() = updates;
                refresh_addons(&data_dir, &items);
            }
            _ => {}
        }

        while let Ok(ev) = menu_channel.try_recv() {
            handle_menu_event(&ev, &data_dir, &items, control_flow);
        }
    });
}

pub(crate) fn show(data_dir: &Path) -> Result<()> {
    let mut config = TrayConfig::load(data_dir);
    config.visible = true;
    config.save(data_dir)?;

    // If a tray is already running, the flag flip is enough.
    if tray_pid(data_dir).is_none() {
        let exe = std::env::current_exe().context("failed to locate zem binary")?;
        let spawned = std::process::Command::new(exe)
            .args(["run", "--dir"])
            .arg(data_dir)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
        if let Err(e) = spawned {
            eprintln!("Failed to launch tray: {}", e);
        }
    }

    println!("Tray is now visible.");
    Ok(())
}

pub(crate) fn hide(data_dir: &Path) -> Result<()> {
    // Persist the hidden flag first, then stop a running tray process.
    let mut config = TrayConfig::load(data_dir);
    config.visible = false;
    config.save(data_dir)?;

    if let Some(pid) = tray_pid(data_dir) {
        unsafe {
            libc::kill(pid as i32, libc::SIGTERM);
        }
    }
    let _ = fs::remove_file(get_tray_pid_file(data_dir));
    println!("Tray is now hidden.");
    Ok(())
}

/// Print whether the tray is running, visible, and whether login autostart
/// is enabled.
pub(crate) fn status(data_dir: &Path) -> Result<()> {
    let config = TrayConfig::load(data_dir);

    println!("Tray status:");
    match tray_pid(data_dir) {
        Some(pid) => println!("  Running:   yes (PID {})", pid),
        None => println!("  Running:   no"),
    }
    println!("  Visible:   {}", if config.visible { "yes" } else { "no" });
    println!(
        "  Autostart: {}",
        if autostart_enabled(data_dir) {
            "enabled"
        } else {
            "disabled"
        }
    );

    Ok(())
}

/// Install a LaunchAgent so the tray starts automatically at login (macOS).
pub(crate) fn autostart(data_dir: &Path) -> Result<()> {
    #[cfg(target_os = "macos")]
    {
        install_launch_agent(data_dir)?;
        let mut config = TrayConfig::load(data_dir);
        config.autostart = true;
        config.save(data_dir)?;
        println!("Launch at login enabled.");
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = data_dir;
        println!("Launch at login is only supported on macOS.");
    }
    Ok(())
}

/// Remove the LaunchAgent so the tray no longer auto-starts (macOS).
pub(crate) fn no_autostart(data_dir: &Path) -> Result<()> {
    #[cfg(target_os = "macos")]
    {
        remove_launch_agent()?;
        let mut config = TrayConfig::load(data_dir);
        config.autostart = false;
        config.save(data_dir)?;
        println!("Launch at login disabled.");
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = data_dir;
        println!("Launch at login is only supported on macOS.");
    }
    Ok(())
}

// ─── LaunchAgent (macOS) ────────────────────────────────────────────────

#[cfg(target_os = "macos")]
fn launch_agent_path() -> PathBuf {
    let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/"));
    home.join("Library/LaunchAgents")
        .join(format!("{}.plist", TRAY_LABEL))
}

#[cfg(target_os = "macos")]
fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

#[cfg(target_os = "macos")]
fn install_launch_agent(data_dir: &Path) -> Result<()> {
    let exe = std::env::current_exe().context("failed to locate zem binary")?;
    let plist_path = launch_agent_path();
    if let Some(parent) = plist_path.parent() {
        fs::create_dir_all(parent)?;
    }

    let data_dir_abs = std::path::absolute(data_dir).unwrap_or_else(|_| data_dir.to_path_buf());
    let plist = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>{}</string>
    <key>ProgramArguments</key>
    <array>
        <string>{}</string>
        <string>run</string>
        <string>--dir</string>
        <string>{}</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
</dict>
</plist>
"#,
        xml_escape(TRAY_LABEL),
        xml_escape(&exe.display().to_string()),
        xml_escape(&data_dir_abs.display().to_string()),
    );
    fs::write(&plist_path, plist).context("failed to write LaunchAgent plist")?;

    let uid = unsafe { libc::getuid() };
    let target = format!("gui/{}", uid);
    // Bootstrap is the modern way; if the service is already loaded it fails
    // with a non-zero exit, so treat that as success too.
    let bootstrap_ok = std::process::Command::new("launchctl")
        .args(["bootstrap", &target])
        .arg(&plist_path)
        .status()
        .map(|status| status.success())
        .unwrap_or(false);
    let load_ok = if bootstrap_ok {
        false
    } else {
        std::process::Command::new("launchctl")
            .arg("load")
            .arg(&plist_path)
            .status()
            .map(|status| status.success())
            .unwrap_or(false)
    };
    if bootstrap_ok || load_ok || launch_agent_loaded() {
        Ok(())
    } else {
        anyhow::bail!(
            "failed to load LaunchAgent {}; run `launchctl print gui/{}/{}` to inspect it",
            plist_path.display(),
            uid,
            TRAY_LABEL
        )
    }
}

#[cfg(target_os = "macos")]
fn launch_agent_loaded() -> bool {
    let uid = unsafe { libc::getuid() };
    std::process::Command::new("launchctl")
        .args(["print", &format!("gui/{}/{}", uid, TRAY_LABEL)])
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false)
}

#[cfg(target_os = "macos")]
fn remove_launch_agent() -> Result<()> {
    let plist_path = launch_agent_path();
    let uid = unsafe { libc::getuid() };
    let target = format!("gui/{}/{}", uid, TRAY_LABEL);
    // Bootout is the modern way; if the service isn't loaded it fails with a
    // non-zero exit, which is fine for removal.
    let _ = std::process::Command::new("launchctl")
        .args(["bootout", &target])
        .status();
    let _ = std::process::Command::new("launchctl")
        .arg("unload")
        .arg(&plist_path)
        .status();
    let _ = fs::remove_file(&plist_path);
    Ok(())
}

// ─── Menu ───────────────────────────────────────────────────────────────

fn build_menu(data_dir: &Path, update_trigger: mpsc::Sender<()>) -> Result<(Menu, TrayMenu)> {
    let status = MenuItem::new("Zem Server", false, None);
    let start = MenuItem::new("Start Server", true, None);
    let stop = MenuItem::new("Stop Server", true, None);
    let restart = MenuItem::new("Restart Server", true, None);
    let open_dir = MenuItem::new("Open Base Directory", true, None);
    let open_config = MenuItem::new("Open server.json", true, None);
    let open_logs = MenuItem::new("Open server.log", true, None);
    let web_status = MenuItem::new("Web App — stopped", false, None);
    let web_start = MenuItem::new("Start Web App", true, None);
    let web_stop = MenuItem::new("Stop Web App", true, None);
    let launch_at_login =
        CheckMenuItem::new("Launch at Login", true, autostart_enabled(data_dir), None);
    let hide_tray = MenuItem::new("Hide Tray Icon", true, None);
    let quit = MenuItem::new("Quit", true, None);

    let (addons, addons_fingerprint) = build_addons_menu(data_dir)?;

    let menu = Menu::new();
    menu.append(&status)?;
    menu.append(&PredefinedMenuItem::separator())?;
    menu.append(&start)?;
    menu.append(&stop)?;
    menu.append(&restart)?;
    menu.append(&PredefinedMenuItem::separator())?;
    menu.append(&open_dir)?;
    menu.append(&open_config)?;
    menu.append(&open_logs)?;
    menu.append(&PredefinedMenuItem::separator())?;
    menu.append(&web_status)?;
    menu.append(&web_start)?;
    menu.append(&web_stop)?;
    menu.append(&PredefinedMenuItem::separator())?;
    menu.append(&addons)?;
    menu.append(&PredefinedMenuItem::separator())?;
    menu.append(&launch_at_login)?;
    menu.append(&hide_tray)?;
    menu.append(&PredefinedMenuItem::separator())?;
    menu.append(&quit)?;

    Ok((
        menu,
        TrayMenu {
            status,
            start,
            stop,
            restart,
            open_dir,
            open_config,
            open_logs,
            web_status,
            web_start,
            web_stop,
            launch_at_login,
            hide_tray,
            quit,
            addons,
            addons_fingerprint: RefCell::new(addons_fingerprint),
            updates: RefCell::new(HashMap::new()),
            update_trigger,
        },
    ))
}

/// Scan the addon directory and return the manifests of installed addons,
/// sorted by name.
fn installed_addons(data_dir: &Path) -> Vec<AddonManifest> {
    let addon_dir = data_dir.join("addon");
    let mut addons: Vec<AddonManifest> = Vec::new();
    if let Ok(entries) = fs::read_dir(&addon_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                if let Ok(manifest) = AddonManifest::load(&path) {
                    addons.push(manifest);
                }
            }
        }
    }
    addons.sort_by(|a, b| a.name.cmp(&b.name));
    addons
}

/// Determine the latest-known release tag for every GitHub-sourced addon in
/// the registry (`data_dir/zem.db`, read-only). Returns a map of addon name →
/// latest tag; `None` means the check failed or the addon isn't GitHub-sourced.
/// Runs in its own tokio runtime on a background thread.
async fn check_addon_updates(data_dir: &Path) -> HashMap<String, Option<String>> {
    let mut result: HashMap<String, Option<String>> = HashMap::new();

    // Core addons aren't in the registry; there's nothing to check for them.
    let db_path = data_dir.join(DATABASE_FILE);
    if !db_path.exists() {
        return result;
    }

    let opts = SqliteConnectOptions::new()
        .filename(&db_path)
        .read_only(true)
        .busy_timeout(Duration::from_secs(3))
        .create_if_missing(false);
    let pool = match SqlitePoolOptions::new().connect_with(opts).await {
        Ok(p) => p,
        Err(_) => return result,
    };

    let rows = match sqlx::query_as::<_, (String, String, String)>(
        "SELECT name, source, source_url FROM addon_registry",
    )
    .fetch_all(&pool)
    .await
    {
        Ok(rows) => rows,
        Err(_) => return result,
    };

    for (name, source, source_url) in rows {
        if source != "github" || source_url.is_empty() {
            result.insert(name, None);
            continue;
        }
        let bare = source_url
            .trim_start_matches("https://github.com/")
            .trim_start_matches("http://github.com/")
            .trim_end_matches('/');
        result.insert(name, fetch_latest_github_release(bare).await);
    }

    result
}

async fn fetch_latest_github_release(source: &str) -> Option<String> {
    let mut parts = source.split('/');
    let owner = parts.next()?;
    let repo = parts.next()?;
    if owner.is_empty() || repo.is_empty() || parts.next().is_some() {
        return None;
    }
    let url = format!("https://api.github.com/repos/{owner}/{repo}/releases/latest");
    let response = reqwest::Client::new()
        .get(url)
        .header("User-Agent", "zem-tray")
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    response
        .json::<serde_json::Value>()
        .await
        .ok()?
        .get("tag_name")
        .and_then(|tag| tag.as_str())
        .map(str::to_owned)
}

/// A stable string identifying the current addon set + update status, used to
/// detect when the submenu needs rebuilding.
fn addons_fingerprint(
    addons: &[AddonManifest],
    updates: &HashMap<String, Option<String>>,
) -> String {
    use std::fmt::Write;
    let mut fp = String::new();
    for a in addons {
        let latest = updates
            .get(&a.name)
            .and_then(|o| o.as_deref())
            .unwrap_or("?");
        let _ = writeln!(
            fp,
            "{}|{}|{}|{}|{}|{}",
            a.name, a.version, a.author, a.description, a.license, latest
        );
    }
    fp
}

/// Strip a leading "v" from a version tag, e.g. "v1.2.3" → "1.2.3".
fn normalize_version(tag: &str) -> &str {
    tag.trim_start_matches('v')
}

/// Compare two dot-separated version strings. Returns true if `a` is newer
/// than `b`. Falls back to plain string comparison for odd formats.
fn version_newer(a: &str, b: &str) -> bool {
    let a = normalize_version(a);
    let b = normalize_version(b);
    let a_parts: Vec<u64> = a.split('.').filter_map(|p| p.parse().ok()).collect();
    let b_parts: Vec<u64> = b.split('.').filter_map(|p| p.parse().ok()).collect();
    let a_numeric = a_parts.len() == a.split('.').count();
    let b_numeric = b_parts.len() == b.split('.').count();
    if a_numeric && b_numeric {
        for (x, y) in a_parts.iter().zip(b_parts.iter()) {
            if x != y {
                return x > y;
            }
        }
        a_parts.len() > b_parts.len()
    } else {
        a > b
    }
}

/// Resolve the update status line for an addon. `status` is `Some(latest_tag)`
/// when a check ran and returned a tag, `Some(None)` when the check ran but
/// found nothing (e.g. non-GitHub addon or a failed request), and `None` when
/// the addon was never part of a check — either it's a built-in addon with no
/// update channel, or the whole check couldn't run (e.g. the DB was locked).
fn update_line(status: Option<&Option<String>>, installed: &str) -> String {
    match status {
        Some(Some(tag)) if version_newer(tag, installed) => {
            format!("Update: available — v{}", normalize_version(tag))
        }
        Some(Some(_)) => "Update: up to date".to_string(),
        Some(None) => "Update: unknown".to_string(),
        None => "Update: n/a (built-in)".to_string(),
    }
}

/// Populate the "Add-ons" submenu. Each addon becomes a nested submenu titled
/// `name vX.Y.Z — author` whose entries list version, author, description, and
/// license (like `zem addon list`), plus an update status line.
fn populate_addons_submenu(
    submenu: &Submenu,
    addons: &[AddonManifest],
    updates: &HashMap<String, Option<String>>,
) -> Result<()> {
    // Manual trigger for a fresh update check, first item in the submenu.
    submenu.append(&MenuItem::with_id(
        CHECK_UPDATES_ITEM_ID,
        "Check for Updates",
        true,
        None,
    ))?;
    submenu.append(&PredefinedMenuItem::separator())?;

    if addons.is_empty() {
        submenu.append(&MenuItem::new("No addons installed", false, None))?;
        return Ok(());
    }

    for addon in addons {
        let author = if addon.author.is_empty() {
            "unknown".to_string()
        } else {
            addon.author.clone()
        };
        let latest = updates.get(&addon.name);
        let update_available = latest
            .and_then(|o| o.as_deref())
            .map(|tag| version_newer(tag, &addon.version))
            .unwrap_or(false);
        let marker = if update_available { " ⬆" } else { "" };
        let title = format!("{} v{} — {}{}", addon.name, addon.version, author, marker);
        let details = Submenu::new(title, true);
        details.append(&MenuItem::new(
            format!("Version: {}", addon.version),
            false,
            None,
        ))?;
        details.append(&MenuItem::new(format!("Author: {}", author), false, None))?;
        details.append(&PredefinedMenuItem::separator())?;
        details.append(&MenuItem::new(
            update_line(latest, &addon.version),
            false,
            None,
        ))?;
        details.append(&MenuItem::new(
            format!(
                "Description: {}",
                if addon.description.is_empty() {
                    "—".to_string()
                } else {
                    addon.description.clone()
                }
            ),
            false,
            None,
        ))?;
        details.append(&MenuItem::new(
            format!(
                "License: {}",
                if addon.license.is_empty() {
                    "—".to_string()
                } else {
                    addon.license.clone()
                }
            ),
            false,
            None,
        ))?;
        submenu.append(&details)?;
    }

    Ok(())
}

/// Build the nested "Add-ons" submenu plus a fingerprint of the current addon
/// set, so the tray can detect and rebuild it live when addons change.
fn build_addons_menu(data_dir: &Path) -> Result<(Submenu, String)> {
    let submenu = Submenu::new("Add-ons", true);
    let addons = installed_addons(data_dir);
    let updates = HashMap::new();
    let fingerprint = addons_fingerprint(&addons, &updates);
    populate_addons_submenu(&submenu, &addons, &updates)?;
    Ok((submenu, fingerprint))
}

/// Rebuild the "Add-ons" submenu if the installed addon set or update status
/// changed. No-op when nothing changed, so native menu items aren't churned on
/// every poll.
///
/// Note: rebuilding happens on the main event-loop thread and could briefly
/// affect the popup if the menu happens to be open (muda offers no "menu
/// open" check) — an accepted trade-off for keeping the list live.
fn refresh_addons(data_dir: &Path, items: &TrayMenu) {
    let addons = installed_addons(data_dir);
    let updates = items.updates.borrow();
    let fingerprint = addons_fingerprint(&addons, &updates);
    if *items.addons_fingerprint.borrow() == fingerprint {
        return;
    }

    // Clear the submenu's existing entries, then repopulate from the fresh scan.
    while !items.addons.items().is_empty() {
        let _ = items.addons.remove_at(0);
    }
    // Only mark the submenu in sync once the repopulation actually succeeded,
    // so a mid-write failure gets retried on the next poll.
    if populate_addons_submenu(&items.addons, &addons, &updates).is_ok() {
        *items.addons_fingerprint.borrow_mut() = fingerprint;
    }
}

fn server_status(data_dir: &Path) -> Option<(u32, String, u16)> {
    let pid = read_pid(data_dir)?;
    if !is_process_running(pid) {
        return None;
    }
    let info = read_server_info(data_dir);
    let host = info
        .as_ref()
        .and_then(|value| value.get("host"))
        .and_then(|value| value.as_str())
        .unwrap_or(DEFAULT_HOST)
        .to_string();
    let port = info
        .as_ref()
        .and_then(|value| value.get("port"))
        .and_then(|value| value.as_u64())
        .map(|value| value as u16)
        .unwrap_or(DEFAULT_PORT);
    Some((pid, host, port))
}

fn refresh_web_status(data_dir: &Path, items: &TrayMenu) {
    match web::production_status(data_dir) {
        Some(status) => {
            items.web_status.set_text(format!(
                "Web App — running (PID {}, {}:{})",
                status.pid,
                web::WEB_HOST,
                web::WEB_PORT
            ));
            items.web_start.set_enabled(false);
            items.web_stop.set_enabled(true);
        }
        None => {
            items.web_status.set_text("Web App — stopped");
            items.web_start.set_enabled(true);
            items.web_stop.set_enabled(false);
        }
    }
}

fn refresh_status(data_dir: &Path, items: &TrayMenu) {
    let running = server_status(data_dir);
    match &running {
        Some((pid, host, port)) => {
            items.status.set_text(format!(
                "Zem Server — running (PID {}, {}:{})",
                pid, host, port
            ));
            items.start.set_enabled(false);
            items.stop.set_enabled(true);
            items.restart.set_enabled(true);
        }
        None => {
            items.status.set_text("Zem Server — stopped");
            items.start.set_enabled(true);
            items.stop.set_enabled(false);
            items.restart.set_enabled(false);
        }
    }

    refresh_web_status(data_dir, items);
    refresh_addons(data_dir, items);
}

fn handle_menu_event(
    ev: &MenuEvent,
    data_dir: &Path,
    items: &TrayMenu,
    control_flow: &mut ControlFlow,
) {
    let id = &ev.id;
    if id == items.start.id() {
        start_server(data_dir);
    } else if id == items.stop.id() {
        stop_server(data_dir);
    } else if id == items.restart.id() {
        restart_server(data_dir);
    } else if id == items.open_dir.id() {
        let _ = opener::open(data_dir);
    } else if id == items.open_config.id() {
        let config = data_dir.join("server.json");
        let target = if config.exists() {
            config
        } else {
            data_dir.to_path_buf()
        };
        let _ = opener::open(target);
    } else if id == items.open_logs.id() {
        let _ = opener::open(get_log_file(data_dir));
    } else if id == items.web_start.id() {
        if let Err(error) = web::production_start(data_dir, None) {
            eprintln!("Failed to start web app: {error}");
        }
        refresh_web_status(data_dir, items);
    } else if id == items.web_stop.id() {
        if let Err(error) = web::production_stop(data_dir) {
            eprintln!("Failed to stop web app: {error}");
        }
        refresh_web_status(data_dir, items);
    } else if id == items.launch_at_login.id() {
        let checked = items.launch_at_login.is_checked();
        // Let the CLI commands own the LaunchAgent + config write, so the
        // persisted `autostart` flag only flips when the agent was actually
        // installed/removed. Always re-sync the checkbox from disk.
        if checked {
            let _ = autostart(data_dir);
        } else {
            let _ = no_autostart(data_dir);
        }
        items
            .launch_at_login
            .set_checked(autostart_enabled(data_dir));
    } else if id == items.hide_tray.id() {
        // Persist hidden flag, then exit — this process stops showing the icon.
        let mut config = TrayConfig::load(data_dir);
        config.visible = false;
        let _ = config.save(data_dir);
        let _ = fs::remove_file(get_tray_pid_file(data_dir));
        *control_flow = ControlFlow::Exit;
    } else if id == CHECK_UPDATES_ITEM_ID {
        let _ = items.update_trigger.send(());
    } else if id == items.quit.id() {
        let _ = fs::remove_file(get_tray_pid_file(data_dir));
        *control_flow = ControlFlow::Exit;
    }
}

fn start_server(data_dir: &Path) {
    let result = server_command()
        .args(["server", "start", "--dir"])
        .arg(data_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
    if let Err(e) = result {
        eprintln!("Failed to start server: {}", e);
    }
}

fn stop_server(data_dir: &Path) {
    if let Some((pid, _, _)) = server_status(data_dir) {
        unsafe {
            libc::kill(pid as i32, libc::SIGTERM);
        }
        // Give the server a moment to shut down gracefully, then force-kill.
        let mut attempts = 0;
        while is_process_running(pid) && attempts < 50 {
            std::thread::sleep(Duration::from_millis(100));
            attempts += 1;
        }
        if is_process_running(pid) {
            unsafe {
                libc::kill(pid as i32, libc::SIGKILL);
            }
            std::thread::sleep(Duration::from_millis(200));
        }
    }
}

fn restart_server(data_dir: &Path) {
    stop_server(data_dir);
    start_server(data_dir);
}

fn server_command() -> std::process::Command {
    if let Ok(path) = std::env::var("ZEM_SERVER_BIN") {
        return std::process::Command::new(path);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let sibling = dir.join("zem");
            if sibling.exists() {
                return std::process::Command::new(sibling);
            }
        }
    }
    std::process::Command::new("zem")
}

/// Build a 32x32 RGBA tray icon: a rounded slate square with a violet "Z".
fn build_icon() -> Result<Icon> {
    const SIZE: u32 = 32;
    let mut buf = vec![0u8; (SIZE * SIZE * 4) as usize];

    let bg = [30u8, 41, 59, 255]; // slate
    let fg = [167u8, 139, 250, 255]; // violet

    for y in 0..SIZE {
        for x in 0..SIZE {
            if in_rounded_rect(x as f32, y as f32, SIZE as f32, SIZE as f32, 7.0) {
                set_px(&mut buf, x, y, SIZE, &bg);
            }
        }
    }

    // Z: top bar, diagonal (top-right → bottom-left), bottom bar
    fill_rect(&mut buf, 9, 8, 23, 11, SIZE, &fg);
    fill_rect(&mut buf, 9, 21, 23, 24, SIZE, &fg);
    for y in 12..=20 {
        let t = (y as f32 - 11.0) / 10.0;
        let x = (23.0 - 14.0 * t).round() as i32;
        for dx in -1..=1 {
            let px = x + dx;
            if (0..32).contains(&px) {
                set_px(&mut buf, px as u32, y, SIZE, &fg);
            }
        }
    }

    Icon::from_rgba(buf, SIZE, SIZE).context("failed to build tray icon")
}

fn in_rounded_rect(px: f32, py: f32, w: f32, h: f32, r: f32) -> bool {
    let cx = (px - w / 2.0).abs();
    let cy = (py - h / 2.0).abs();
    let max_x = w / 2.0 - r;
    let max_y = h / 2.0 - r;
    if cx > max_x || cy > max_y {
        let dx = cx - max_x;
        let dy = cy - max_y;
        dx * dx + dy * dy <= r * r
    } else {
        true
    }
}

fn set_px(buf: &mut [u8], x: u32, y: u32, size: u32, color: &[u8; 4]) {
    if x >= size || y >= size {
        return;
    }
    let idx = ((y * size + x) * 4) as usize;
    buf[idx..idx + 4].copy_from_slice(color);
}

fn fill_rect(buf: &mut [u8], x0: u32, y0: u32, x1: u32, y1: u32, size: u32, color: &[u8; 4]) {
    for y in y0..=y1 {
        for x in x0..=x1 {
            set_px(buf, x, y, size, color);
        }
    }
}
