use std::io::{Read, Write};
use std::sync::Arc;

use tokio::sync::broadcast;
use tokio::sync::Mutex;

use crate::scrollback::ScrollbackBuffer;

pub struct PtySession {
    pub writer: Box<dyn Write + Send>,
    pub master: Box<dyn portable_pty::MasterPty + Send>,
    pub child: Box<dyn portable_pty::Child + Send + Sync>,
    pub output_tx: broadcast::Sender<zem_addon_sdk::OutputEvent>,
    pub reader_running: Arc<std::sync::atomic::AtomicBool>,
    pub scrollback: Arc<Mutex<ScrollbackBuffer>>,
    pub cwd: Arc<Mutex<Option<String>>>,
}

pub struct PtyParts {
    pub writer: Box<dyn Write + Send>,
    pub master: Box<dyn portable_pty::MasterPty + Send>,
    pub child: Box<dyn portable_pty::Child + Send + Sync>,
    pub reader: Box<dyn Read + Send>,
}

pub fn open_pty(
    _pane_id: i32,
    initial_cwd: &str,
    command: Option<&str>,
    args: &[String],
) -> Result<PtyParts, String> {
    let default_shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
    let program = command.unwrap_or(&default_shell);

    let pty_system = portable_pty::native_pty_system();
    let pair = pty_system
        .openpty(portable_pty::PtySize {
            rows: 24,
            cols: 80,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("failed to open pty: {}", e))?;

    let mut cmd = portable_pty::CommandBuilder::new(program);
    for arg in args {
        cmd.arg(arg);
    }
    if !initial_cwd.is_empty() {
        cmd.cwd(initial_cwd);
    }
    if command.is_none() {
        if let Some(home) = std::env::var("HOME").ok() {
            cmd.env(
                "ZEM_SHELL_INTEGRATION",
                format!("{}/.zem/shell-integration", home),
            );
        }
    }

    let child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("failed to spawn child: {}", e))?;

    let writer = pair
        .master
        .take_writer()
        .map_err(|e| format!("failed to get writer: {}", e))?;
    let reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| format!("failed to clone reader: {}", e))?;
    let master = pair.master;

    Ok(PtyParts {
        writer: Box::new(writer),
        master,
        child: child,
        reader: Box::new(reader),
    })
}

pub fn spawn_reader(
    pane_id: i32,
    mut reader: Box<dyn Read + Send>,
    output_tx: broadcast::Sender<zem_addon_sdk::OutputEvent>,
    reader_running: Arc<std::sync::atomic::AtomicBool>,
    scrollback: Arc<Mutex<ScrollbackBuffer>>,
    cwd: Arc<Mutex<Option<String>>>,
    cwd_tx: tokio::sync::mpsc::Sender<String>,
    status_tx: tokio::sync::mpsc::Sender<crate::osc::Osc1337Event>,
) {
    std::thread::Builder::new()
        .name(format!("pty-reader-{}", pane_id))
        .spawn(move || {
            let mut buf = [0u8; 8192];
            loop {
                if !reader_running.load(std::sync::atomic::Ordering::Relaxed) {
                    break;
                }
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        let data = buf[..n].to_vec();
                        if let Some(new_cwd) = crate::osc::detect_osc7_cwd(&data) {
                            let mut cwd = cwd.blocking_lock();
                            *cwd = Some(new_cwd.clone());
                            drop(cwd);
                            let _ = cwd_tx.blocking_send(new_cwd);
                        }
                        for event in crate::osc::detect_osc1337(&data) {
                            let _ = status_tx.blocking_send(event);
                        }
                        {
                            let mut sb = scrollback.blocking_lock();
                            sb.write(&data);
                        }
                        let _ = output_tx.send(zem_addon_sdk::OutputEvent {
                            data,
                            exited: false,
                        });
                    }
                    Err(e) => {
                        tracing::warn!("PTY read error for pane {}: {}", pane_id, e);
                        break;
                    }
                }
            }
            let _ = output_tx.send(zem_addon_sdk::OutputEvent {
                data: Vec::new(),
                exited: true,
            });
        })
        .expect("failed to spawn reader thread");
}

impl PtySession {
    pub fn new(_pane_id: i32, initial_cwd: &str, parts: PtyParts, scrollback_size: usize) -> Self {
        let (output_tx, _) = broadcast::channel::<zem_addon_sdk::OutputEvent>(1024);
        let reader_running = Arc::new(std::sync::atomic::AtomicBool::new(true));
        let scrollback = Arc::new(Mutex::new(ScrollbackBuffer::new(scrollback_size)));
        let cwd = Arc::new(Mutex::new(Some(initial_cwd.to_string())));

        Self {
            writer: parts.writer,
            master: parts.master,
            child: parts.child,
            output_tx,
            reader_running,
            scrollback,
            cwd,
        }
    }

    pub fn write_input(&mut self, data: &[u8]) -> Result<(), String> {
        self.writer
            .write_all(data)
            .map_err(|e| format!("failed to write to PTY: {}", e))?;
        self.writer
            .flush()
            .map_err(|e| format!("failed to flush PTY: {}", e))
    }

    pub fn resize(&mut self, cols: u16, rows: u16, width_px: u16, height_px: u16) {
        if let Err(e) = self.master.resize(portable_pty::PtySize {
            rows,
            cols,
            pixel_width: width_px,
            pixel_height: height_px,
        }) {
            tracing::warn!("Failed to resize PTY: {}", e);
        }
    }

    pub fn stop(&mut self) {
        self.reader_running
            .store(false, std::sync::atomic::Ordering::Relaxed);
    }
}
