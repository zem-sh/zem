use std::collections::HashMap;
use std::os::fd::RawFd;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tokio::io::unix::AsyncFd;
use tokio::sync::broadcast;

use crate::ffi::OutputCallbacks;
use crate::scrollback::ScrollbackManager;
use maal_common::pane_addon::{PaneDb, PaneOutputEvent};

const DEFAULT_SHELL: &str = "/bin/zsh";
const MAX_PTY_LIMIT: usize = 256;
const BROADCAST_CAPACITY: usize = 1024;

pub struct PtyMux {
    sessions: HashMap<i32, SessionNode>,
    pty_count: usize,
}

struct SessionNode {
    panes: HashMap<i32, PaneNode>,
}

struct PaneNode {
    master_fd: RawFd,
    child_pid: libc::pid_t,
    cols: u16,
    rows: u16,
    alive: Arc<AtomicBool>,
    output_tx: broadcast::Sender<PaneOutputEvent>,
    attached_count: u32,
    reader_handle: Option<tokio::task::JoinHandle<()>>,
}

impl PtyMux {
    pub fn new() -> Self {
        Self {
            sessions: HashMap::new(),
            pty_count: 0,
        }
    }

    pub fn spawn_pane(
        &mut self,
        session_id: i32,
        pane_id: i32,
        cwd: Option<&str>,
        cols: u16,
        rows: u16,
        env_vars: &HashMap<String, String>,
        scrollback: Arc<tokio::sync::Mutex<ScrollbackManager>>,
        db: Arc<dyn PaneDb>,
        output_callbacks: Option<OutputCallbacks>,
    ) -> Result<PtyHandle, String> {
        if self.pty_count >= MAX_PTY_LIMIT {
            return Err(format!(
                "PTY limit reached ({}/{})",
                self.pty_count, MAX_PTY_LIMIT
            ));
        }

        let shell = std::env::var("SHELL").unwrap_or_else(|_| DEFAULT_SHELL.to_string());
        let cwd = normalize_cwd(cwd);

        // fork() must NOT run inside a multi-threaded tokio runtime.
        // Spawn on a dedicated OS thread to avoid mimalloc/tokio corruption.
        let shell_clone = shell.clone();
        let cwd_clone = cwd.clone();
        let env_clone = env_vars.clone();
        let (master_fd, child_pid) = std::thread::spawn(move || {
            spawn_pty_shell(
                &shell_clone,
                cwd_clone.as_deref(),
                rows,
                cols,
                &env_clone,
            )
        })
        .join()
        .map_err(|e| format!("pty thread panicked: {:?}", e))?
        .map_err(|e| format!("spawn pty failed: {e}"))?;

        set_nonblocking(master_fd).map_err(|e| format!("set nonblocking failed: {e}"))?;

        let alive = Arc::new(AtomicBool::new(true));
        let (output_tx, _) = broadcast::channel(BROADCAST_CAPACITY);

        let bg_pane_id = pane_id;
        let bg_child_pid = child_pid;
        let bg_db = db;
        let bg_output_callbacks = output_callbacks;
        let bg_alive = alive.clone();
        let reader_handle = tokio::spawn(async move {
            let pty = match AsyncPty::new(master_fd) {
                Ok(p) => p,
                Err(e) => {
                    tracing::error!("Failed to create AsyncPty for background reader: {e}");
                    return;
                }
            };
            let mut buf = [0u8; 8192];
            let mut cwd_check_interval = tokio::time::interval(std::time::Duration::from_secs(2));
            cwd_check_interval.tick().await;
            loop {
                tokio::select! {
                    result = pty.read(&mut buf) => {
                        match result {
                            Ok(0) => {
                                let exit_code = reap_child_nonblocking(bg_child_pid).unwrap_or(0);
                                // Only send exit event if this reader's PaneNode is still alive.
                                // If alive is false, spawn_pane already replaced us with a new
                                // PaneNode — sending exit would kill the new one.
                                if bg_alive.load(Ordering::Acquire) {
                                    if let Some(ref cb) = bg_output_callbacks {
                                        (cb.exit_fn)(cb.ptr, bg_pane_id, exit_code);
                                    }
                                }
                                break;
                            }
                            Ok(n) => {
                                let data = buf[..n].to_vec();
                                tracing::debug!("PTY read: pane={}, bytes={}", bg_pane_id, data.len());
                                let (detected_cwd, detected_status, detected_last_cmd, detected_running_proc) = {
                                    let mut mgr = scrollback.lock().await;
                                    mgr.write_output(bg_pane_id, &data)
                                };
                                if let Some(cwd) = detected_cwd {
                                    if let Err(e) = bg_db.set_pane_cwd(bg_pane_id, &cwd).await {
                                        tracing::warn!("Failed to persist CWD for {}: {}", bg_pane_id, e);
                                    }
                                }
                                if let Some(status) = detected_status {
                                    if let Err(e) = bg_db.set_pane_status(bg_pane_id, &status).await {
                                        tracing::warn!("Failed to persist status for {}: {}", bg_pane_id, e);
                                    }
                                }
                                if let Some(cmd) = detected_last_cmd {
                                    if let Err(e) = bg_db.set_pane_extra_field(bg_pane_id, "last_command", &cmd).await {
                                        tracing::warn!("Failed to persist last_command for {}: {}", bg_pane_id, e);
                                    }
                                }
                                if let Some(proc_name) = detected_running_proc {
                                    if proc_name.is_empty() {
                                        if let Err(e) = bg_db.set_pane_extra_field(bg_pane_id, "running_process", "").await {
                                            tracing::warn!("Failed to clear running_process for {}: {}", bg_pane_id, e);
                                        }
                                    } else if let Err(e) = bg_db.set_pane_extra_field(bg_pane_id, "running_process", &proc_name).await {
                                        tracing::warn!("Failed to persist running_process for {}: {}", bg_pane_id, e);
                                    }
                                }
                                // Route output via FFI callbacks to the server's broadcast channels.
                                if let Some(ref cb) = bg_output_callbacks {
                                    (cb.data_fn)(cb.ptr, bg_pane_id, data.as_ptr(), data.len() as i32);
                                }
                            }
                            Err(e) => {
                                if e.kind() == std::io::ErrorKind::Interrupted { continue; }
                                tracing::warn!("Background PTY read error: {e}");
                                if bg_alive.load(Ordering::Acquire) {
                                    if let Some(ref cb) = bg_output_callbacks {
                                        (cb.exit_fn)(cb.ptr, bg_pane_id, 1);
                                    }
                                }
                                break;
                            }
                        }
                    }
                    _ = cwd_check_interval.tick() => {
                        if let Some(cwd) = get_process_cwd(bg_child_pid) {
                            let mut mgr = scrollback.lock().await;
                            mgr.set_cwd(bg_pane_id, &cwd);
                        }
                    }
                }
            }
            if let Some(cwd) = get_process_cwd(bg_child_pid) {
                let mut mgr = scrollback.lock().await;
                mgr.set_cwd(bg_pane_id, &cwd);
            }
        });

        let session = self
            .sessions
            .entry(session_id)
            .or_insert_with(|| SessionNode {
                panes: HashMap::new(),
            });

        if let Some(mut existing) = session.panes.remove(&pane_id) {
            self.pty_count = self.pty_count.saturating_sub(1);
            existing.alive.store(false, Ordering::Release);
            if let Some(h) = existing.reader_handle.take() {
                h.abort();
            }
            cleanup_pty(&mut existing);
        }

        session.panes.insert(
            pane_id,
            PaneNode {
                master_fd,
                child_pid,
                cols,
                rows,
                alive: alive.clone(),
                output_tx: output_tx.clone(),
                attached_count: 0,
                reader_handle: Some(reader_handle),
            },
        );
        self.pty_count += 1;

        Ok(PtyHandle {
            session_id,
            pane_id,
            master_fd,
            child_pid,
            alive,
            output_tx,
        })
    }

    pub fn attach_pane(
        &mut self,
        session_id: i32,
        pane_id: i32,
    ) -> Result<PtyHandle, String> {
        let session = self
            .sessions
            .get_mut(&session_id)
            .ok_or_else(|| format!("session not found: {session_id}"))?;

        let pane = session
            .panes
            .get_mut(&pane_id)
            .ok_or_else(|| format!("pane not found: {pane_id}"))?;

        pane.attached_count += 1;

        Ok(PtyHandle {
            session_id,
            pane_id,
            master_fd: pane.master_fd,
            child_pid: pane.child_pid,
            alive: pane.alive.clone(),
            output_tx: pane.output_tx.clone(),
        })
    }

    pub fn has_pane(&self, session_id: i32, pane_id: i32) -> bool {
        self.sessions
            .get(&session_id)
            .and_then(|s| s.panes.get(&pane_id))
            .is_some()
    }

    pub fn resize_pane(
        &mut self,
        session_id: i32,
        pane_id: i32,
        cols: u16,
        rows: u16,
        width_px: u16,
        height_px: u16,
    ) -> Result<(), String> {
        let session = self
            .sessions
            .get_mut(&session_id)
            .ok_or_else(|| format!("session not found: {session_id}"))?;

        let pane = session
            .panes
            .get_mut(&pane_id)
            .ok_or_else(|| format!("pane not found: {pane_id}"))?;

        pane.cols = cols.max(1);
        pane.rows = rows.max(1);
        set_pty_size(pane.master_fd, pane.rows, pane.cols, width_px, height_px)
            .map_err(|e| format!("resize failed: {e}"))
    }

    pub fn detach_pane(&mut self, session_id: i32, pane_id: i32) {
        if let Some(session) = self.sessions.get_mut(&session_id) {
            if let Some(pane) = session.panes.get_mut(&pane_id) {
                pane.attached_count = pane.attached_count.saturating_sub(1);
            }
        }
    }

    pub fn kill_pane(&mut self, session_id: i32, pane_id: i32) {
        if let Some(session) = self.sessions.get_mut(&session_id) {
            if let Some(mut pane) = session.panes.remove(&pane_id) {
                self.pty_count = self.pty_count.saturating_sub(1);
                pane.alive.store(false, Ordering::Release);
                if let Some(h) = pane.reader_handle.take() {
                    h.abort();
                }
                cleanup_pty(&mut pane);
            }
            if session.panes.is_empty() {
                self.sessions.remove(&session_id);
            }
        }
    }

    pub fn write_input(&self, session_id: i32, pane_id: i32, data: &[u8]) -> Result<(), String> {
        let session = self
            .sessions
            .get(&session_id)
            .ok_or_else(|| format!("session not found: {session_id}"))?;

        let pane = session
            .panes
            .get(&pane_id)
            .ok_or_else(|| format!("pane not found: {pane_id}"))?;

        write_all_fd(pane.master_fd, data).map_err(|e| format!("write failed: {e}"))
    }

    pub fn pty_count(&self) -> usize {
        self.pty_count
    }
}

impl Drop for PtyMux {
    fn drop(&mut self) {
        for session in self.sessions.values_mut() {
            for (_, mut pane) in session.panes.drain() {
                if let Some(h) = pane.reader_handle.take() {
                    h.abort();
                }
                cleanup_pty(&mut pane);
            }
        }
    }
}

pub struct PtyHandle {
    pub session_id: i32,
    pub pane_id: i32,
    pub master_fd: RawFd,
    pub child_pid: libc::pid_t,
    pub alive: Arc<AtomicBool>,
    pub output_tx: broadcast::Sender<PaneOutputEvent>,
}

impl PtyHandle {
    pub fn pane_id(&self) -> i32 {
        self.pane_id
    }
}

pub struct AsyncPty {
    inner: AsyncFd<RawFd>,
}

impl AsyncPty {
    pub fn new(fd: RawFd) -> std::io::Result<Self> {
        Ok(Self {
            inner: AsyncFd::new(fd)?,
        })
    }

    pub async fn read(&self, buf: &mut [u8]) -> std::io::Result<usize> {
        loop {
            let mut guard = self.inner.readable().await?;
            match guard.try_io(|inner| read_fd(*inner.get_ref(), buf)) {
                Ok(result) => return result,
                Err(_would_block) => continue,
            }
        }
    }

    pub fn fd(&self) -> RawFd {
        *self.inner.get_ref()
    }
}

fn normalize_cwd(raw: Option<&str>) -> Option<String> {
    let cwd = raw?;
    let trimmed = cwd.trim();
    if trimmed.is_empty() || !std::path::Path::new(trimmed).is_dir() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn set_nonblocking(fd: RawFd) -> Result<(), std::io::Error> {
    let flags = unsafe { libc::fcntl(fd, libc::F_GETFL, 0) };
    if flags < 0 {
        return Err(std::io::Error::last_os_error());
    }
    let result = unsafe { libc::fcntl(fd, libc::F_SETFL, flags | libc::O_NONBLOCK) };
    if result < 0 {
        Err(std::io::Error::last_os_error())
    } else {
        Ok(())
    }
}

pub fn read_fd(fd: RawFd, buf: &mut [u8]) -> std::io::Result<usize> {
    let n = unsafe { libc::read(fd, buf.as_mut_ptr().cast(), buf.len()) };
    if n < 0 {
        Err(std::io::Error::last_os_error())
    } else {
        Ok(n as usize)
    }
}

pub fn write_all_fd(fd: RawFd, mut bytes: &[u8]) -> std::io::Result<()> {
    while !bytes.is_empty() {
        let n = unsafe { libc::write(fd, bytes.as_ptr().cast(), bytes.len()) };
        if n < 0 {
            let err = std::io::Error::last_os_error();
            if err.kind() == std::io::ErrorKind::Interrupted {
                continue;
            }
            return Err(err);
        }
        if n == 0 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::WriteZero,
                "pty write returned 0",
            ));
        }
        bytes = &bytes[n as usize..];
    }
    Ok(())
}

fn set_pty_size(
    fd: RawFd,
    rows: u16,
    cols: u16,
    width_px: u16,
    height_px: u16,
) -> Result<(), std::io::Error> {
    let winsize = libc::winsize {
        ws_row: rows,
        ws_col: cols,
        ws_xpixel: width_px,
        ws_ypixel: height_px,
    };
    let result = unsafe { libc::ioctl(fd, libc::TIOCSWINSZ, &winsize) };
    if result < 0 {
        Err(std::io::Error::last_os_error())
    } else {
        Ok(())
    }
}

fn spawn_pty_shell(
    shell: &str,
    cwd: Option<&str>,
    rows: u16,
    cols: u16,
    env_vars: &HashMap<String, String>,
) -> std::io::Result<(RawFd, libc::pid_t)> {
    // Pre-allocate ALL CStrings and build environment array before fork.
    // The child after fork() must NOT call any allocator (mimalloc is corrupted
    // in single-threaded child). Using execve() with pre-built envp avoids setenv().
    let shell_cstr = std::ffi::CString::new(shell)
        .unwrap_or_else(|_| std::ffi::CString::new(DEFAULT_SHELL).unwrap());
    let cwd_cstr = cwd.and_then(|d| std::ffi::CString::new(d).ok());


    // Build environment: start with TERM, then user vars.
    let mut env_cstrs: Vec<std::ffi::CString> = Vec::new();
    // TERM entry
    env_cstrs.push(std::ffi::CString::new("TERM=xterm-256color").unwrap());
    // User entries
    for (k, v) in env_vars {
        if let Ok(entry) = std::ffi::CString::new(format!("{k}={v}")) {
            env_cstrs.push(entry);
        }
    }
    // Null-terminated array of pointers for execve
    let mut envp: Vec<*const libc::c_char> = env_cstrs.iter().map(|c| c.as_ptr()).collect();
    envp.push(std::ptr::null());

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
        return Err(std::io::Error::last_os_error());
    }

    let pid = unsafe { libc::fork() };

    if pid < 0 {
        unsafe {
            libc::close(master_fd);
            libc::close(slave_fd);
        }
        return Err(std::io::Error::last_os_error());
    }

    if pid == 0 {
        // CHILD: must only use pre-existing pointers and raw syscalls.
        // No allocator calls, no Rust heap operations.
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

            if let Some(ref dir) = cwd_cstr {
                libc::chdir(dir.as_ptr());
            }

            let argv0 = shell_cstr.as_ptr();
            let argv = [argv0, std::ptr::null()];

            // Use execve() with pre-built envp — no setenv() needed.
            libc::execve(argv0, argv.as_ptr(), envp.as_ptr());
            libc::_exit(127);
        }
    }

    unsafe {
        libc::close(slave_fd);
    }

    Ok((master_fd, pid))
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

    for _ in 0..10 {
        let mut status = 0;
        let result = unsafe { libc::waitpid(child_pid, &mut status, libc::WNOHANG) };
        if result != 0 {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }

    unsafe {
        libc::kill(child_pid, libc::SIGKILL);
    }
    let mut status = 0;
    unsafe {
        libc::waitpid(child_pid, &mut status, 0);
    }
}

pub fn reap_child_nonblocking(child_pid: libc::pid_t) -> Option<i32> {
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

pub fn get_process_cwd(pid: libc::pid_t) -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        let output = std::process::Command::new("lsof")
            .args(["-d", "cwd", "-a", "-p", &pid.to_string(), "-Fn"])
            .output()
            .ok()?;
        let stdout = String::from_utf8_lossy(&output.stdout);
        for line in stdout.lines() {
            if let Some(path) = line.strip_prefix('n') {
                if !path.is_empty() {
                    return Some(path.to_string());
                }
            }
        }
        None
    }
    #[cfg(target_os = "linux")]
    {
        let link = format!("/proc/{}/cwd", pid);
        std::fs::read_link(&link)
            .ok()
            .and_then(|p| p.to_str().map(|s| s.to_string()))
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    {
        None
    }
}
