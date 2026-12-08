//! System tray: server controls, addon status and window access.
//!
//! The tray lives in the desktop app (the app's own webview is the UI), so it
//! no longer serves the web bundle itself: the "Web App" controls of the old
//! standalone tray are replaced by showing the app window.
//!
//! Server controls exist only when there is something local to manage: the
//! gate is open while a server is running *or* a `zem` binary is installed.
//! With nothing local the menu is just window and app controls around a
//! disabled "No local Zem server" line, and the poller skips the addon reads.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

use tauri::menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, Wry};

use crate::addons::{self, AddonManifest};
use crate::autostart;
use zem_web::connections;
use zem_web::detect::DetectOptions;
use zem_web::lifecycle;

const STATUS_POLL_INTERVAL: Duration = Duration::from_secs(2);
const UPDATE_CHECK_INTERVAL: Duration = Duration::from_secs(15 * 60);

const TRAY_ID: &str = "zem";
const STATUS_ID: &str = "tray.status";
const START_ID: &str = "tray.server-start";
const STOP_ID: &str = "tray.server-stop";
const RESTART_ID: &str = "tray.server-restart";
const OPEN_DIR_ID: &str = "tray.open-dir";
const OPEN_CONFIG_ID: &str = "tray.open-config";
const OPEN_LOGS_ID: &str = "tray.open-logs";
const AUTOSTART_ID: &str = "tray.autostart";
const SHOW_ID: &str = "tray.show";
const QUIT_ID: &str = "tray.quit";
const CHECK_UPDATES_ID: &str = "tray.check-updates";

/// Menu item handles updated in place by the status poller, plus the cached
/// addon state used to rebuild the "Add-ons" submenu only when it changes.
/// The server items are removed from the menu and put back as the detection
/// gate opens and closes; the handles stay valid either way.
struct TrayMenu {
    menu: Menu<Wry>,
    status: MenuItem<Wry>,
    start: MenuItem<Wry>,
    stop: MenuItem<Wry>,
    restart: MenuItem<Wry>,
    open_dir: MenuItem<Wry>,
    open_config: MenuItem<Wry>,
    open_logs: MenuItem<Wry>,
    /// The separators between the server block and the rest of the menu.
    after_status: PredefinedMenuItem<Wry>,
    after_restart: PredefinedMenuItem<Wry>,
    after_logs: PredefinedMenuItem<Wry>,
    autostart: CheckMenuItem<Wry>,
    addons: Submenu<Wry>,
    addons_fingerprint: Mutex<String>,
    updates: Mutex<HashMap<String, Option<String>>>,
    /// Whether the server block is currently in the menu.
    gate_open: Mutex<bool>,
}

/// Create the tray icon with its menu and start the background refreshes.
pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let status = MenuItem::with_id(app, STATUS_ID, "Zem Server — stopped", false, None::<&str>)?;
    let start = MenuItem::with_id(app, START_ID, "Start Server", true, None::<&str>)?;
    let stop = MenuItem::with_id(app, STOP_ID, "Stop Server", false, None::<&str>)?;
    let restart = MenuItem::with_id(app, RESTART_ID, "Restart Server", false, None::<&str>)?;
    let open_dir = MenuItem::with_id(app, OPEN_DIR_ID, "Open Base Directory", true, None::<&str>)?;
    let open_config =
        MenuItem::with_id(app, OPEN_CONFIG_ID, "Open server.json", true, None::<&str>)?;
    let open_logs = MenuItem::with_id(app, OPEN_LOGS_ID, "Open server.log", true, None::<&str>)?;
    let after_status = PredefinedMenuItem::separator(app)?;
    let after_restart = PredefinedMenuItem::separator(app)?;
    let after_logs = PredefinedMenuItem::separator(app)?;
    let addons_menu = Submenu::with_id(app, "tray.addons", "Add-ons", true)?;
    let autostart_item = CheckMenuItem::with_id(
        app,
        AUTOSTART_ID,
        "Launch at Login",
        true,
        autostart::enabled(app),
        None::<&str>,
    )?;
    let show = MenuItem::with_id(app, SHOW_ID, "Show Zem", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, QUIT_ID, "Quit Zem", true, None::<&str>)?;

    let local = local_available();
    let installed = if local { addons::installed() } else { Vec::new() };
    let updates = HashMap::new();
    if local {
        populate_addons(&addons_menu, &installed, &updates)?;
    }

    // The server block is only part of the menu when there is something
    // local; `refresh` adds or removes it as the gate moves.
    let mut items: Vec<&dyn tauri::menu::IsMenuItem<Wry>> = if local {
        vec![
            &status,
            &after_status,
            &start,
            &stop,
            &restart,
            &after_restart,
            &open_dir,
            &open_config,
            &open_logs,
            &after_logs,
            &addons_menu,
        ]
    } else {
        vec![&status]
    };
    items.push(&autostart_item);
    items.push(&show);
    let pre_quit = PredefinedMenuItem::separator(app)?;
    items.push(&pre_quit);
    items.push(&quit);

    let menu = Menu::with_items(app, &items)?;

    TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Zem (Alpha)")
        .menu(&menu)
        // Menu bar icons are template images: macOS tints them to match the
        // system appearance instead of drawing the bitmap as-is.
        .icon_templated(tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?)
        .on_menu_event(handle_menu_event)
        .build(app)?;

    let items = TrayMenu {
        menu,
        status,
        start,
        stop,
        restart,
        open_dir,
        open_config,
        open_logs,
        after_status,
        after_restart,
        after_logs,
        autostart: autostart_item,
        addons: addons_menu,
        addons_fingerprint: Mutex::new(if local {
            addons::fingerprint(&installed, &updates)
        } else {
            // Force the first open gate to populate the submenu.
            String::new()
        }),
        updates: Mutex::new(updates),
        gate_open: Mutex::new(local),
    };
    items.refresh();
    app.manage(items);

    start_status_polling(app);
    spawn_update_check(app);
    start_update_polling(app);

    Ok(())
}

/// Focus the main window, restoring it if it was closed to the tray.
pub fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Show or hide the tray icon (Settings → Desktop).
pub fn set_visible(app: &AppHandle, visible: bool) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_visible(visible);
    }
}

/// Mirror an autostart change made from the app's settings UI.
pub fn set_autostart_checked(app: &AppHandle, enabled: bool) {
    if let Some(state) = app.try_state::<TrayMenu>() {
        let _ = state.autostart.set_checked(enabled);
    }
}

/// Refresh the status line every couple of seconds so the menu tracks the
/// server process without the tray having to be rebuilt.
fn start_status_polling(app: &AppHandle) {
    let handle = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(STATUS_POLL_INTERVAL);
        let main = handle.clone();
        let scheduled = handle.run_on_main_thread(move || {
            if let Some(state) = main.try_state::<TrayMenu>() {
                state.refresh();
            }
        });
        if scheduled.is_err() {
            break;
        }
    });
}

fn start_update_polling(app: &AppHandle) {
    let handle = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(UPDATE_CHECK_INTERVAL);
        spawn_update_check(&handle);
    });
}

/// Check GitHub for newer addon releases on a background thread and apply the
/// result on the main thread, where native menu items may be touched.
fn spawn_update_check(app: &AppHandle) {
    let handle = app.clone();
    std::thread::spawn(move || {
        let updates = tauri::async_runtime::block_on(addons::check_updates());
        let main = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            if let Some(state) = main.try_state::<TrayMenu>() {
                state.apply_updates(updates);
            }
        });
    });
}

/// The detection gate: there is something local to manage while a server is
/// running *or* a `zem` binary is installed. Windows cannot run the server at
/// all, so there is never anything local.
///
/// Cheap on purpose: this runs on the main thread every couple of seconds, so
/// it reads the PID file rather than probing the server over HTTP.
fn local_available() -> bool {
    #[cfg(target_os = "windows")]
    {
        false
    }
    #[cfg(not(target_os = "windows"))]
    {
        let options = DetectOptions::from_env();
        lifecycle::running_pid(&options).is_some()
            || zem_web::detect::resolve_binary(&options).is_some()
    }
}

fn handle_menu_event(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        START_ID => {
            report(lifecycle::start(&DetectOptions::from_env()));
            refresh(app);
        }
        STOP_ID => {
            report(lifecycle::stop(&DetectOptions::from_env()));
            refresh(app);
        }
        RESTART_ID => {
            report(lifecycle::restart(&DetectOptions::from_env()));
            refresh(app);
        }
        OPEN_DIR_ID => {
            let _ = opener::open(connections::data_dir());
        }
        OPEN_CONFIG_ID => open_config(),
        OPEN_LOGS_ID => {
            let _ = opener::open(connections::data_dir().join("server.log"));
        }
        AUTOSTART_ID => {
            if let Some(state) = app.try_state::<TrayMenu>() {
                let enabled = state.autostart.is_checked().unwrap_or(false);
                autostart::set(app, enabled);
                let _ = state.autostart.set_checked(autostart::enabled(app));
            }
        }
        SHOW_ID => show_window(app),
        QUIT_ID => app.exit(0),
        CHECK_UPDATES_ID => spawn_update_check(app),
        _ => {}
    }
}

fn refresh(app: &AppHandle) {
    if let Some(state) = app.try_state::<TrayMenu>() {
        state.refresh();
    }
}

/// A menu item that cannot do what it says says so, rather than doing nothing.
fn report(result: Result<zem_web::detect::LocalServer, String>) {
    if let Err(error) = result {
        eprintln!("zem: server control failed: {error}");
    }
}

/// `server.json` is only written once the server has saved settings; fall back
/// to the data directory so the item always opens something.
fn open_config() {
    let dir = connections::data_dir();
    let config = dir.join("server.json");
    let target = if config.exists() { config } else { dir };
    let _ = opener::open(target);
}

impl TrayMenu {
    fn gate_open(&self) -> bool {
        *self.gate_open.lock().unwrap_or_else(|error| error.into_inner())
    }

    fn refresh(&self) {
        self.sync_gate();

        if self.gate_open() {
            match lifecycle::running_pid(&DetectOptions::from_env()) {
                Some(pid) => {
                    let _ = self
                        .status
                        .set_text(format!("Zem Server — running (PID {pid})"));
                    let _ = self.start.set_enabled(false);
                    let _ = self.stop.set_enabled(true);
                    let _ = self.restart.set_enabled(true);
                }
                None => {
                    let _ = self.status.set_text("Zem Server — stopped");
                    let _ = self.start.set_enabled(true);
                    let _ = self.stop.set_enabled(false);
                    let _ = self.restart.set_enabled(false);
                }
            }

            self.refresh_addons();
        } else {
            let _ = self.status.set_text("No local Zem server");
        }
    }

    /// Insert or remove the server block so the menu matches the gate. The
    /// flag flips only after the surgery succeeded, so a failed update is
    /// retried on the next poll instead of leaving a stale menu.
    fn sync_gate(&self) {
        let open = local_available();
        if self.gate_open() == open {
            return;
        }
        let result = if open {
            self.show_server_items()
        } else {
            self.hide_server_items()
        };
        if result.is_ok() {
            *self.gate_open.lock().unwrap_or_else(|error| error.into_inner()) = open;
        }
    }

    fn show_server_items(&self) -> Result<(), String> {
        // Insert the block just above "Launch at Login".
        let at = self
            .menu
            .items()
            .map_err(|error| error.to_string())?
            .iter()
            .position(|item| item.id() == self.autostart.id())
            .ok_or_else(|| "autostart item not in menu".to_string())?;

        let items: [&dyn tauri::menu::IsMenuItem<Wry>; 10] = [
            &self.after_status,
            &self.start,
            &self.stop,
            &self.restart,
            &self.after_restart,
            &self.open_dir,
            &self.open_config,
            &self.open_logs,
            &self.after_logs,
            &self.addons,
        ];
        for (offset, item) in items.into_iter().enumerate() {
            self.menu
                .insert(item, at + offset)
                .map_err(|error| error.to_string())?;
        }
        Ok(())
    }

    fn hide_server_items(&self) -> Result<(), String> {
        let items: [&dyn tauri::menu::IsMenuItem<Wry>; 10] = [
            &self.after_status,
            &self.start,
            &self.stop,
            &self.restart,
            &self.after_restart,
            &self.open_dir,
            &self.open_config,
            &self.open_logs,
            &self.after_logs,
            &self.addons,
        ];
        for item in items {
            self.menu.remove(item).map_err(|error| error.to_string())?;
        }
        Ok(())
    }

    fn apply_updates(&self, updates: HashMap<String, Option<String>>) {
        {
            let mut cached = self.updates.lock().unwrap_or_else(|error| error.into_inner());
            *cached = updates;
        }
        self.refresh_addons();
    }

    /// Rebuild the "Add-ons" submenu when the installed set or update status
    /// changed; a no-op otherwise so native items aren't churned every poll.
    fn refresh_addons(&self) {
        if !self.gate_open() {
            return;
        }
        let installed = addons::installed();
        let updates = self.updates.lock().unwrap_or_else(|error| error.into_inner());
        let fingerprint = addons::fingerprint(&installed, &updates);
        if *self
            .addons_fingerprint
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            == fingerprint
        {
            return;
        }

        let emptied = loop {
            match self.addons.items() {
                Ok(items) if items.is_empty() => break true,
                Ok(_) => {
                    if self.addons.remove_at(0).is_err() {
                        break false;
                    }
                }
                Err(_) => break false,
            }
        };
        // Only mark the submenu in sync once repopulation succeeded, so a
        // mid-write failure gets retried on the next poll.
        if emptied && populate_addons(&self.addons, &installed, &updates).is_ok() {
            *self
                .addons_fingerprint
                .lock()
                .unwrap_or_else(|error| error.into_inner()) = fingerprint;
        }
    }
}

/// Populate the "Add-ons" submenu. Each addon becomes a nested submenu titled
/// `name vX.Y.Z — author` listing version, author, update status, description
/// and license, like `zem addon list`.
fn populate_addons(
    submenu: &Submenu<Wry>,
    installed: &[AddonManifest],
    updates: &HashMap<String, Option<String>>,
) -> tauri::Result<()> {
    let app = submenu.app_handle();

    // Manual trigger for a fresh update check, first item in the submenu.
    submenu.append(&MenuItem::with_id(
        app,
        CHECK_UPDATES_ID,
        "Check for Updates",
        true,
        None::<&str>,
    )?)?;
    submenu.append(&PredefinedMenuItem::separator(app)?)?;

    if installed.is_empty() {
        submenu.append(&MenuItem::with_id(
            app,
            "tray.no-addons",
            "No addons installed",
            false,
            None::<&str>,
        )?)?;
        return Ok(());
    }

    for (index, addon) in installed.iter().enumerate() {
        let author = if addon.author.is_empty() {
            "unknown".to_string()
        } else {
            addon.author.clone()
        };
        let latest = updates.get(&addon.name);
        let update_available = latest
            .and_then(|update| update.as_deref())
            .map(|tag| addons::version_newer(tag, &addon.version))
            .unwrap_or(false);
        let marker = if update_available { " ⬆" } else { "" };
        let title = format!("{} v{} — {}{}", addon.name, addon.version, author, marker);
        let details = Submenu::with_id(app, format!("tray.addon.{index}"), title, true)?;

        let line = |suffix: &str| format!("tray.addon.{index}.{suffix}");
        details.append(&MenuItem::with_id(
            app,
            line("version"),
            format!("Version: {}", addon.version),
            false,
            None::<&str>,
        )?)?;
        details.append(&MenuItem::with_id(
            app,
            line("author"),
            format!("Author: {author}"),
            false,
            None::<&str>,
        )?)?;
        details.append(&PredefinedMenuItem::separator(app)?)?;
        details.append(&MenuItem::with_id(
            app,
            line("update"),
            addons::update_line(latest, &addon.version),
            false,
            None::<&str>,
        )?)?;
        details.append(&MenuItem::with_id(
            app,
            line("description"),
            format!(
                "Description: {}",
                if addon.description.is_empty() {
                    "—"
                } else {
                    addon.description.as_str()
                }
            ),
            false,
            None::<&str>,
        )?)?;
        details.append(&MenuItem::with_id(
            app,
            line("license"),
            format!(
                "License: {}",
                if addon.license.is_empty() {
                    "—"
                } else {
                    addon.license.as_str()
                }
            ),
            false,
            None::<&str>,
        )?)?;

        submenu.append(&details)?;
    }

    Ok(())
}
