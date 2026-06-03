use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::ffi::CString;
use std::io;
use std::os::fd::RawFd;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::Manager;
use tokio::io::unix::AsyncFd;
use tokio::net::{TcpListener, TcpStream};
use tokio_tungstenite::accept_async;
use tokio_tungstenite::tungstenite::Message;

const DEFAULT_SHELL: &str = "/bin/zsh";
const DEFAULT_SESSION_ID: &str = "default";
const DEFAULT_PANE_ID: &str = "pane";
const MAX_PTY_LIMIT: usize = 256;

type SharedMux = Arc<Mutex<TerminalMux>>;

struct PtyPort(u16);

#[derive(Debug, Default)]
struct TerminalMux {
    sessions: HashMap<String, SessionNode>,
    pty_count: usize,
}

#[derive(Debug)]
struct SessionNode {
    active_pane_id: String,
    panes: HashMap<String, PaneNode>,
}

#[derive(Debug)]
struct PaneNode {
    master_fd: RawFd,
    child_pid: libc::pid_t,
    cols: u16,
    rows: u16,
    /// Cancellation token shared with the handle_connection task.
    /// When set to false, the task knows it has been superseded and should exit.
    alive: Arc<AtomicBool>,
}

impl Drop for PaneNode {
    fn drop(&mut self) {
        if self.master_fd < 0 {
            return;
        }
        unsafe {
            libc::close(self.master_fd);
            libc::kill(self.child_pid, libc::SIGKILL);
        }
        let mut status = 0;
        unsafe {
            libc::waitpid(self.child_pid, &mut status, libc::WNOHANG);
        }
    }
}

#[derive(Debug, Clone)]
struct PaneAddress {
    session_id: String,
    pane_id: String,
}

#[derive(Deserialize)]
struct InitMessage {
    #[serde(rename = "type")]
    message_type: String,
    cwd: Option<String>,
    #[serde(rename = "sessionId")]
    session_id: Option<String>,
    #[serde(rename = "paneId")]
    pane_id: Option<String>,
    cols: Option<u16>,
    rows: Option<u16>,
}

#[derive(Deserialize)]
struct ClientControl {
    #[serde(rename = "type")]
    message_type: String,
    data: Option<String>,
    cols: Option<u16>,
    rows: Option<u16>,
    #[serde(rename = "widthPx")]
    width_px: Option<u16>,
    #[serde(rename = "heightPx")]
    height_px: Option<u16>,
    #[serde(rename = "sessionId")]
    session_id: Option<String>,
    #[serde(rename = "paneId")]
    pane_id: Option<String>,
}

#[derive(Serialize)]
struct StatusMessage<'a> {
    #[serde(rename = "type")]
    message_type: &'a str,
    shell: &'a str,
    #[serde(rename = "sessionId")]
    session_id: &'a str,
    #[serde(rename = "paneId")]
    pane_id: &'a str,
}

#[derive(Serialize)]
struct ErrorMessage<'a> {
    #[serde(rename = "type")]
    message_type: &'a str,
    message: &'a str,
}

#[derive(Serialize)]
struct ExitMessage {
    #[serde(rename = "type")]
    message_type: &'static str,
    code: i32,
}

impl TerminalMux {
    fn attach_pane(&mut self, init: InitMessage) -> Result<PaneAttachment, String> {
        let address = PaneAddress {
            session_id: clean_id(init.session_id, DEFAULT_SESSION_ID),
            pane_id: clean_id(init.pane_id, DEFAULT_PANE_ID),
        };
        let rows = init.rows.unwrap_or(24).max(1);
        let cols = init.cols.unwrap_or(80).max(1);
        let cwd = normalize_cwd(init.cwd);
        let shell = std::env::var("SHELL").unwrap_or_else(|_| DEFAULT_SHELL.to_string());

        let session = self
            .sessions
            .entry(address.session_id.clone())
            .or_insert_with(|| SessionNode {
                active_pane_id: address.pane_id.clone(),
                panes: HashMap::new(),
            });
        session.active_pane_id = address.pane_id.clone();

        // Remove existing pane if present and signal its task to stop.
        if let Some(mut existing) = session.panes.remove(&address.pane_id) {
            self.pty_count = self.pty_count.saturating_sub(1);
            // Signal the old task to exit — it will skip cleanup since we own the pane now.
            existing.alive.store(false, Ordering::Release);
            cleanup_pty(&mut existing);
        }

        if self.pty_count >= MAX_PTY_LIMIT {
            return Err(format!(
                "PTY limit reached ({}/{}). Close existing terminals or free up system PTY devices.",
                self.pty_count, MAX_PTY_LIMIT
            ));
        }

        let (master_fd, child_pid) = spawn_pty_shell(&shell, cwd.as_deref(), rows, cols)
            .map_err(|err| format!("spawn pty failed: {err}"))?;

        if let Err(err) = set_nonblocking(master_fd) {
            let mut orphan = PaneNode {
                master_fd,
                child_pid,
                cols,
                rows,
                alive: Arc::new(AtomicBool::new(true)),
            };
            cleanup_pty(&mut orphan);
            return Err(format!("set nonblocking failed: {err}"));
        }

        let alive = Arc::new(AtomicBool::new(true));
        session.panes.insert(
            address.pane_id.clone(),
            PaneNode {
                master_fd,
                child_pid,
                cols,
                rows,
                alive: alive.clone(),
            },
        );
        self.pty_count += 1;

        Ok(PaneAttachment {
            address,
            master_fd,
            child_pid,
            shell: shell_name(&shell),
            alive,
        })
    }

    fn detach_pane(&mut self, address: &PaneAddress) -> Option<PaneNode> {
        let session = self.sessions.get_mut(&address.session_id)?;
        let pane = session.panes.remove(&address.pane_id)?;
        self.pty_count = self.pty_count.saturating_sub(1);

        if session.active_pane_id == address.pane_id {
            session.active_pane_id = session
                .panes
                .keys()
                .next()
                .cloned()
                .unwrap_or_else(|| DEFAULT_PANE_ID.to_string());
        }

        if session.panes.is_empty() {
            self.sessions.remove(&address.session_id);
        }

        Some(pane)
    }

    fn set_active_pane(&mut self, address: &PaneAddress) {
        if let Some(session) = self.sessions.get_mut(&address.session_id) {
            session.active_pane_id = address.pane_id.clone();
        }
    }

    fn active_pane_fd(&self, address: &PaneAddress) -> Option<RawFd> {
        let session = self.sessions.get(&address.session_id)?;
        let pane_id = if session.panes.contains_key(&address.pane_id) {
            &address.pane_id
        } else {
            &session.active_pane_id
        };
        session.panes.get(pane_id).map(|pane| pane.master_fd)
    }

    fn resize_pane(
        &mut self,
        address: &PaneAddress,
        cols: u16,
        rows: u16,
        width_px: u16,
        height_px: u16,
    ) -> io::Result<()> {
        let session = self.sessions.get_mut(&address.session_id);
        let pane = session
            .and_then(|session| session.panes.get_mut(&address.pane_id));

        let Some(pane) = pane else {
            return Ok(());
        };

        pane.cols = cols.max(1);
        pane.rows = rows.max(1);
        set_pty_size(pane.master_fd, pane.rows, pane.cols, width_px, height_px)
    }
}

impl Drop for TerminalMux {
    fn drop(&mut self) {
        for session in self.sessions.values_mut() {
            for (_, mut pane) in session.panes.drain() {
                cleanup_pty(&mut pane);
            }
        }
        self.pty_count = 0;
    }
}

struct PaneAttachment {
    address: PaneAddress,
    master_fd: RawFd,
    child_pid: libc::pid_t,
    shell: String,
    alive: Arc<AtomicBool>,
}

async fn start_pty_server(mux: SharedMux) -> Result<u16, Box<dyn std::error::Error + Send + Sync>> {
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();

    tokio::spawn(async move {
        loop {
            let Ok((stream, _)) = listener.accept().await else {
                break;
            };
            tokio::spawn(handle_connection(stream, mux.clone()));
        }
    });

    Ok(port)
}

async fn handle_connection(stream: TcpStream, mux: SharedMux) {
    let ws = match accept_async(stream).await {
        Ok(ws) => ws,
        Err(_) => return,
    };
    let (mut ws_tx, mut ws_rx) = ws.split();

    let init = match read_init_message(&mut ws_rx).await {
        Some(init) => init,
        None => return,
    };

    let attachment_result = {
        let mut mux = mux.lock().unwrap();
        mux.attach_pane(init)
    };
    let attachment = match attachment_result {
        Ok(attachment) => attachment,
        Err(err) => {
            send_json(&mut ws_tx, &ErrorMessage {
                message_type: "error",
                message: &err,
            })
            .await;
            return;
        }
    };

    send_json(&mut ws_tx, &StatusMessage {
        message_type: "status",
        shell: &attachment.shell,
        session_id: &attachment.address.session_id,
        pane_id: &attachment.address.pane_id,
    })
    .await;

    let async_master = match AsyncFd::new(FdRef(attachment.master_fd)) {
        Ok(fd) => fd,
        Err(err) => {
            let message = format!("event loop registration failed: {err}");
            send_json(&mut ws_tx, &ErrorMessage {
                message_type: "error",
                message: &message,
            })
            .await;
            cleanup_registered_pane(&mux, &attachment.address);
            return;
        }
    };

    let mut child_reaped = false;

    loop {
        tokio::select! {
            result = async_master.readable() => {
                let mut guard = match result {
                    Ok(guard) => guard,
                    Err(_) => break,
                };

                let mut buf = [0u8; 8192];
                let read_result = guard.try_io(|inner| read_fd(inner.get_ref().0, &mut buf));
                match read_result {
                    Err(_) => continue,
                    Ok(Ok(0)) => break,
                    Ok(Ok(n)) => {
                        if ws_tx.send(Message::Binary(buf[..n].to_vec().into())).await.is_err() {
                            break;
                        }
                    }
                    Ok(Err(err)) if err.kind() == io::ErrorKind::WouldBlock => continue,
                    Ok(Err(_)) => break,
                }
            }
            message = ws_rx.next() => {
                match message {
                    Some(Ok(Message::Text(text))) => {
                        if !handle_ws_text(&mux, &attachment.address, &text) {
                            write_to_active_pane(&mux, &attachment.address, text.as_bytes());
                        }
                    }
                    Some(Ok(Message::Binary(data))) => {
                        write_to_active_pane(&mux, &attachment.address, data.as_ref());
                    }
                    Some(Ok(Message::Close(_))) | None => break,
                    _ => {}
                }
            }
        }

        // Check if this connection has been superseded by a new one.
        // If so, exit immediately — the new connection owns the pane.
        if !attachment.alive.load(Ordering::Acquire) {
            break;
        }

        if let Some(code) = reap_child_nonblocking(attachment.child_pid) {
            child_reaped = true;
            let _ = send_json(&mut ws_tx, &ExitMessage {
                message_type: "exit",
                code,
            })
            .await;
            break;
        }
    }

    if !child_reaped {
        if let Some(code) = reap_child_nonblocking(attachment.child_pid) {
            let _ = send_json(&mut ws_tx, &ExitMessage {
                message_type: "exit",
                code,
            })
            .await;
        }
    }
    // Only clean up if we still own this pane (not superseded by a new connection).
    if attachment.alive.load(Ordering::Acquire) {
        cleanup_registered_pane(&mux, &attachment.address);
    }
}

async fn read_init_message(
    ws_rx: &mut futures_util::stream::SplitStream<tokio_tungstenite::WebSocketStream<TcpStream>>,
) -> Option<InitMessage> {
    while let Some(message) = ws_rx.next().await {
        match message {
            Ok(Message::Text(text)) => {
                let Ok(init) = serde_json::from_str::<InitMessage>(&text) else {
                    continue;
                };
                if init.message_type == "init" {
                    return Some(init);
                }
            }
            Ok(Message::Close(_)) | Err(_) => return None,
            _ => {}
        }
    }
    None
}

async fn send_json<T>(
    ws_tx: &mut futures_util::stream::SplitSink<
        tokio_tungstenite::WebSocketStream<TcpStream>,
        Message,
    >,
    value: &T,
) -> bool
where
    T: Serialize,
{
    let Ok(text) = serde_json::to_string(value) else {
        return false;
    };
    ws_tx.send(Message::Text(text.into())).await.is_ok()
}

fn handle_ws_text(mux: &SharedMux, connection_address: &PaneAddress, text: &str) -> bool {
    if !text.trim_start().starts_with('{') {
        return false;
    }

    let Ok(message) = serde_json::from_str::<ClientControl>(text) else {
        return false;
    };

    let address = PaneAddress {
        session_id: clean_id(message.session_id, &connection_address.session_id),
        pane_id: clean_id(message.pane_id, &connection_address.pane_id),
    };

    match message.message_type.as_str() {
        "input" => {
            mux.lock().unwrap().set_active_pane(&address);
            if let Some(data) = message.data {
                write_to_active_pane(mux, &address, data.as_bytes());
            }
            true
        }
        "resize" => {
            if let (Some(cols), Some(rows)) = (message.cols, message.rows) {
                let _ = mux.lock().unwrap().resize_pane(
                    &address,
                    cols,
                    rows,
                    message.width_px.unwrap_or(0),
                    message.height_px.unwrap_or(0),
                );
            }
            true
        }
        "focus" => {
            mux.lock().unwrap().set_active_pane(&address);
            true
        }
        _ => false,
    }
}

fn write_to_active_pane(mux: &SharedMux, address: &PaneAddress, bytes: &[u8]) {
    if bytes.is_empty() {
        return;
    }

    let fd = mux.lock().unwrap().active_pane_fd(address);
    if let Some(fd) = fd {
        let _ = write_all_fd(fd, bytes);
    }
}

fn cleanup_registered_pane(mux: &SharedMux, address: &PaneAddress) {
    let pane = {
        let mut guard = mux.lock().unwrap();
        guard.detach_pane(address)
    };
    if let Some(mut pane) = pane {
        cleanup_pty(&mut pane);
    }
}

#[derive(Copy, Clone, Debug)]
struct FdRef(RawFd);

impl std::os::unix::io::AsRawFd for FdRef {
    fn as_raw_fd(&self) -> RawFd {
        self.0
    }
}

fn clean_id(raw: Option<String>, fallback: &str) -> String {
    let value = raw.unwrap_or_else(|| fallback.to_string());
    let trimmed = value.trim();
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.to_string()
    }
}

fn normalize_cwd(raw: Option<String>) -> Option<String> {
    let cwd = raw?;
    let trimmed = cwd.trim();
    if trimmed.is_empty() || !Path::new(trimmed).is_dir() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn shell_name(shell: &str) -> String {
    Path::new(shell)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or(shell)
        .to_string()
}

fn set_nonblocking(fd: RawFd) -> io::Result<()> {
    let flags = unsafe { libc::fcntl(fd, libc::F_GETFL, 0) };
    if flags < 0 {
        return Err(io::Error::last_os_error());
    }
    let result = unsafe { libc::fcntl(fd, libc::F_SETFL, flags | libc::O_NONBLOCK) };
    if result < 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

fn read_fd(fd: RawFd, buf: &mut [u8]) -> io::Result<usize> {
    let n = unsafe { libc::read(fd, buf.as_mut_ptr().cast(), buf.len()) };
    if n < 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(n as usize)
    }
}

fn write_all_fd(fd: RawFd, mut bytes: &[u8]) -> io::Result<()> {
    while !bytes.is_empty() {
        let n = unsafe { libc::write(fd, bytes.as_ptr().cast(), bytes.len()) };
        if n < 0 {
            let err = io::Error::last_os_error();
            if err.kind() == io::ErrorKind::Interrupted {
                continue;
            }
            return Err(err);
        }
        if n == 0 {
            return Err(io::Error::new(io::ErrorKind::WriteZero, "pty write returned 0"));
        }
        bytes = &bytes[n as usize..];
    }
    Ok(())
}

fn set_pty_size(fd: RawFd, rows: u16, cols: u16, width_px: u16, height_px: u16) -> io::Result<()> {
    let winsize = libc::winsize {
        ws_row: rows,
        ws_col: cols,
        ws_xpixel: width_px,
        ws_ypixel: height_px,
    };
    let result = unsafe { libc::ioctl(fd, libc::TIOCSWINSZ, &winsize) };
    if result < 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

fn spawn_pty_shell(
    shell: &str,
    cwd: Option<&str>,
    rows: u16,
    cols: u16,
) -> io::Result<(RawFd, libc::pid_t)> {
    let mut master_fd: libc::c_int = -1;
    let mut slave_fd: libc::c_int = -1;
    let mut winsize = libc::winsize {
        ws_row: rows,
        ws_col: cols,
        ws_xpixel: 0,
        ws_ypixel: 0,
    };

    let open_result = unsafe {
        libc::openpty(
            &mut master_fd,
            &mut slave_fd,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            &mut winsize,
        )
    };

    if open_result < 0 {
        return Err(io::Error::last_os_error());
    }

    let pid = unsafe { libc::fork() };

    if pid < 0 {
        unsafe {
            libc::close(master_fd);
            libc::close(slave_fd);
        }
        return Err(io::Error::last_os_error());
    }

    if pid == 0 {
        exec_shell_child(shell, cwd, master_fd, slave_fd);
    }

    unsafe {
        libc::close(slave_fd);
    }

    Ok((master_fd, pid))
}

fn exec_shell_child(shell: &str, cwd: Option<&str>, master_fd: RawFd, slave_fd: RawFd) -> ! {
    unsafe {
        libc::close(master_fd);
        libc::setsid();
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        {
            libc::ioctl(slave_fd, libc::TIOCSCTTY as libc::c_ulong, 0);
        }

        libc::dup2(slave_fd, libc::STDIN_FILENO);
        libc::dup2(slave_fd, libc::STDOUT_FILENO);
        libc::dup2(slave_fd, libc::STDERR_FILENO);
        if slave_fd > libc::STDERR_FILENO {
            libc::close(slave_fd);
        }

        if let Some(dir) = cwd.and_then(|dir| CString::new(dir).ok()) {
            libc::chdir(dir.as_ptr());
        }

        let shell_cstr = CString::new(shell)
            .or_else(|_| CString::new(DEFAULT_SHELL))
            .unwrap_or_else(|_| CString::new("/bin/sh").unwrap());
        let argv0 = shell_cstr.as_ptr();
        let argv = [argv0, std::ptr::null()];

        libc::setenv(c"TERM".as_ptr(), c"xterm-256color".as_ptr(), 0);
        libc::execvp(argv0, argv.as_ptr());
        libc::_exit(127);
    }
}

fn reap_child_nonblocking(child_pid: libc::pid_t) -> Option<i32> {
    let mut status = 0;
    let result = unsafe { libc::waitpid(child_pid, &mut status, libc::WNOHANG) };
    if result <= 0 {
        return None;
    }

    if libc::WIFEXITED(status) {
        Some(libc::WEXITSTATUS(status))
    } else if libc::WIFSIGNALED(status) {
        Some(128 + libc::WTERMSIG(status))
    } else {
        Some(0)
    }
}

fn cleanup_pty(pane: &mut PaneNode) {
    if pane.master_fd < 0 {
        return;
    }

    let master_fd = pane.master_fd;
    let child_pid = pane.child_pid;
    pane.master_fd = -1;

    unsafe {
        libc::close(master_fd);
        libc::kill(child_pid, libc::SIGHUP);
    }

    // Wait up to 100ms for the child to exit from SIGHUP.
    for _ in 0..10 {
        let mut status = 0;
        let result = unsafe { libc::waitpid(child_pid, &mut status, libc::WNOHANG) };
        if result != 0 {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }

    // Child did not exit — force kill and do a blocking reap.
    unsafe {
        libc::kill(child_pid, libc::SIGKILL);
    }
    let mut status = 0;
    unsafe {
        libc::waitpid(child_pid, &mut status, 0);
    }
}

#[tauri::command]
fn get_pty_port(state: tauri::State<'_, Mutex<PtyPort>>) -> u16 {
    state.lock().unwrap().0
}

#[tauri::command]
fn get_pty_count(state: tauri::State<'_, SharedMux>) -> usize {
    state.lock().unwrap().pty_count
}

pub fn init<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("terminal-pane")
        .invoke_handler(tauri::generate_handler![get_pty_port, get_pty_count])
        .setup(|app, _config| {
            app.manage(Mutex::new(PtyPort(0)));

            let mux = Arc::new(Mutex::new(TerminalMux::default()));
            app.manage(mux.clone());

            let handle = app.app_handle().clone();
            tauri::async_runtime::spawn(async move {
                match start_pty_server(mux).await {
                    Ok(port) => {
                        let state = handle.state::<Mutex<PtyPort>>();
                        *state.lock().unwrap() = PtyPort(port);
                        println!("PTY server started on port {port}");
                    }
                    Err(err) => {
                        eprintln!("Failed to start PTY server: {err}");
                    }
                }
            });

            Ok(())
        })
        .build()
}
