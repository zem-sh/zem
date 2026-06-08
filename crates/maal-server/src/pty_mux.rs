use std::collections::HashMap;
use std::os::fd::RawFd;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tokio::io::unix::AsyncFd;

const DEFAULT_SHELL: &str = "/bin/zsh";
const MAX_PTY_LIMIT: usize = 256;

pub struct PtyMux {
    sessions: HashMap<String, SessionNode>,
    pty_count: usize,
}

struct SessionNode {
    panes: HashMap<String, PaneNode>,
}

struct PaneNode {
    master_fd: RawFd,
    child_pid: libc::pid_t,
    cols: u16,
    rows: u16,
    alive: Arc<AtomicBool>,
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
        session_id: &str,
        pane_id: &str,
        cwd: Option<&str>,
        cols: u16,
        rows: u16,
        env_vars: &HashMap<String, String>,
    ) -> Result<PtyHandle, String> {
        if self.pty_count >= MAX_PTY_LIMIT {
            return Err(format!(
                "PTY limit reached ({}/{})",
                self.pty_count, MAX_PTY_LIMIT
            ));
        }

        let shell = std::env::var("SHELL").unwrap_or_else(|_| DEFAULT_SHELL.to_string());
        let cwd = normalize_cwd(cwd);

        let (master_fd, child_pid) =
            spawn_pty_shell(&shell, cwd.as_deref(), rows, cols, env_vars)
                .map_err(|e| format!("spawn pty failed: {e}"))?;

        set_nonblocking(master_fd).map_err(|e| format!("set nonblocking failed: {e}"))?;

        let alive = Arc::new(AtomicBool::new(true));

        let session = self
            .sessions
            .entry(session_id.to_string())
            .or_insert_with(|| SessionNode {
                panes: HashMap::new(),
            });

        // Clean up existing pane if any
        if let Some(mut existing) = session.panes.remove(pane_id) {
            self.pty_count = self.pty_count.saturating_sub(1);
            existing.alive.store(false, Ordering::Release);
            cleanup_pty(&mut existing);
        }

        session.panes.insert(
            pane_id.to_string(),
            PaneNode {
                master_fd,
                child_pid,
                cols,
                rows,
                alive: alive.clone(),
            },
        );
        self.pty_count += 1;

        Ok(PtyHandle {
            session_id: session_id.to_string(),
            pane_id: pane_id.to_string(),
            master_fd,
            child_pid,
            alive,
        })
    }

    pub fn resize_pane(
        &mut self,
        session_id: &str,
        pane_id: &str,
        cols: u16,
        rows: u16,
        width_px: u16,
        height_px: u16,
    ) -> Result<(), String> {
        let session = self
            .sessions
            .get_mut(session_id)
            .ok_or_else(|| format!("session not found: {session_id}"))?;

        let pane = session
            .panes
            .get_mut(pane_id)
            .ok_or_else(|| format!("pane not found: {pane_id}"))?;

        pane.cols = cols.max(1);
        pane.rows = rows.max(1);
        set_pty_size(pane.master_fd, pane.rows, pane.cols, width_px, height_px)
            .map_err(|e| format!("resize failed: {e}"))
    }

    pub fn detach_pane(&mut self, session_id: &str, pane_id: &str) {
        if let Some(session) = self.sessions.get_mut(session_id) {
            if let Some(mut pane) = session.panes.remove(pane_id) {
                self.pty_count = self.pty_count.saturating_sub(1);
                pane.alive.store(false, Ordering::Release);
                cleanup_pty(&mut pane);
            }
            if session.panes.is_empty() {
                self.sessions.remove(session_id);
            }
        }
    }

    pub fn pty_count(&self) -> usize {
        self.pty_count
    }
}

impl Drop for PtyMux {
    fn drop(&mut self) {
        for session in self.sessions.values_mut() {
            for (_, mut pane) in session.panes.drain() {
                cleanup_pty(&mut pane);
            }
        }
    }
}

pub struct PtyHandle {
    pub session_id: String,
    pub pane_id: String,
    pub master_fd: RawFd,
    pub child_pid: libc::pid_t,
    pub alive: Arc<AtomicBool>,
}

impl PtyHandle {
    pub fn pane_uuid(&self) -> &str {
        &self.pane_id
    }
}

/// Async wrapper around a PTY master fd for tokio integration.
pub struct AsyncPty {
    inner: AsyncFd<RawFd>,
}

impl AsyncPty {
    pub fn new(fd: RawFd) -> std::io::Result<Self> {
        Ok(Self {
            inner: AsyncFd::new(fd)?,
        })
    }

    /// Wait for the fd to be readable, then read available data.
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

// ── PTY helpers ─────────────────────────────────────────────────────────────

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
        // Child process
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

            if let Some(dir) = cwd.and_then(|d| std::ffi::CString::new(d).ok()) {
                libc::chdir(dir.as_ptr());
            }

            let shell_cstr = std::ffi::CString::new(shell)
                .unwrap_or_else(|_| std::ffi::CString::new(DEFAULT_SHELL).unwrap());
            let argv0 = shell_cstr.as_ptr();
            let argv = [argv0, std::ptr::null()];

            libc::setenv(c"TERM".as_ptr(), c"xterm-256color".as_ptr(), 0);
            for (key, val) in env_vars {
                if let (Ok(k), Ok(v)) = (
                    std::ffi::CString::new(key.as_str()),
                    std::ffi::CString::new(val.as_str()),
                ) {
                    libc::setenv(k.as_ptr(), v.as_ptr(), 1);
                }
            }
            libc::execvp(argv0, argv.as_ptr());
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
