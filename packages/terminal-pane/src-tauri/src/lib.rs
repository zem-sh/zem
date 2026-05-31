use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use std::ffi::CString;
use std::os::unix::io::RawFd;
use std::sync::Mutex;
use tauri::Manager;
use tokio::io::unix::AsyncFd;
use tokio::net::TcpListener;
use tokio_tungstenite::accept_async;
use tokio_tungstenite::tungstenite::Message;

const SHELL: &str = "/bin/zsh";

struct PtyPort(u16);

async fn start_pty_server() -> Result<u16, Box<dyn std::error::Error + Send + Sync>> {
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();

    tokio::spawn(async move {
        while let Ok((stream, _)) = listener.accept().await {
            tokio::spawn(handle_connection(stream));
        }
    });

    Ok(port)
}

async fn handle_connection(stream: tokio::net::TcpStream) {
    let ws = match accept_async(stream).await {
        Ok(ws) => ws,
        Err(_) => return,
    };

    let (mut ws_tx, mut ws_rx) = ws.split();

    // Wait for init message with cwd before spawning shell
    let cwd: Option<String> = loop {
        match ws_rx.next().await {
            Some(Ok(Message::Text(text))) => {
                #[derive(Deserialize)]
                struct InitMsg {
                    #[serde(rename = "type")]
                    t: String,
                    cwd: Option<String>,
                }
                if let Ok(msg) = serde_json::from_str::<InitMsg>(&text) {
                    if msg.t == "init" {
                        break msg.cwd;
                    }
                }
            }
            Some(Ok(Message::Close(_))) | None => return,
            _ => {}
        }
    };

    let (master_fd, child_pid) = match spawn_shell(cwd.as_deref()) {
        Ok(pair) => pair,
        Err(e) => {
            let msg = format!("{{\"type\":\"error\",\"message\":\"{}\"}}", e);
            let _ = ws_tx.send(Message::Text(msg.into())).await;
            return;
        }
    };

    let _ = ws_tx
        .send(Message::Text(r#"{"type":"status","shell":"zsh"}"#.into()))
        .await;

    // Set master fd to non-blocking
    let flags = unsafe { libc::fcntl(master_fd, libc::F_GETFL, 0) };
    if flags >= 0 {
        unsafe {
            libc::fcntl(master_fd, libc::F_SETFL, flags | libc::O_NONBLOCK);
        }
    }

    let async_master = match AsyncFd::new(master_fd) {
        Ok(fd) => fd,
        Err(_) => {
            cleanup(master_fd, child_pid);
            return;
        }
    };

    loop {
        tokio::select! {
            result = async_master.readable() => {
                let mut guard = match result {
                    Ok(g) => g,
                    Err(_) => break,
                };
                let mut buf = [0u8; 4096];
                let io_result = guard.try_io(|inner| unsafe {
                    let n = libc::read(*inner.get_ref(), buf.as_mut_ptr() as *mut _, buf.len());
                    if n < 0 { Err(std::io::Error::last_os_error()) } else { Ok(n as usize) }
                });
                match io_result {
                    Err(_) => continue,
                    Ok(Err(_)) => break,
                    Ok(Ok(0)) => break,
                    Ok(Ok(n)) => {
                        if ws_tx.send(Message::Binary(buf[..n].to_vec())).await.is_err() {
                            break;
                        }
                    }
                }
            }
            msg = ws_rx.next() => {
                match msg {
                    Some(Ok(Message::Text(text))) => {
                        if !handle_control(&text, master_fd) {
                            unsafe { libc::write(master_fd, text.as_ptr() as *const _, text.len()); }
                        }
                    }
                    Some(Ok(Message::Binary(data))) => {
                        unsafe { libc::write(master_fd, data.as_ptr() as *const _, data.len()); }
                    }
                    Some(Ok(Message::Close(_))) | None => break,
                    _ => {}
                }
            }
        }
    }

    cleanup(master_fd, child_pid);
}

fn handle_control(text: &str, master_fd: RawFd) -> bool {
    if !text.trim_start().starts_with('{') {
        return false;
    }

    #[derive(Deserialize)]
    struct Ctrl {
        #[serde(rename = "type")]
        t: String,
        data: Option<String>,
        cols: Option<u16>,
        rows: Option<u16>,
        #[serde(rename = "widthPx")]
        width_px: Option<u16>,
        #[serde(rename = "heightPx")]
        height_px: Option<u16>,
    }

    let msg: Ctrl = match serde_json::from_str(text) {
        Ok(m) => m,
        Err(_) => return false,
    };

    match msg.t.as_str() {
        "input" => {
            if let Some(d) = &msg.data {
                unsafe { libc::write(master_fd, d.as_ptr() as *const _, d.len()); }
            }
            true
        }
        "resize" => {
            if let (Some(cols), Some(rows)) = (msg.cols, msg.rows) {
                let ws = libc::winsize {
                    ws_row: rows,
                    ws_col: cols,
                    ws_xpixel: msg.width_px.unwrap_or(0),
                    ws_ypixel: msg.height_px.unwrap_or(0),
                };
                unsafe { libc::ioctl(master_fd, libc::TIOCSWINSZ, &ws); }
            }
            true
        }
        _ => false,
    }
}

fn spawn_shell(cwd: Option<&str>) -> Result<(RawFd, libc::pid_t), Box<dyn std::error::Error + Send + Sync>> {
    let master_fd = unsafe { libc::posix_openpt(libc::O_RDWR) };
    if master_fd < 0 {
        return Err("posix_openpt failed".into());
    }

    if unsafe { libc::grantpt(master_fd) } < 0 {
        unsafe { libc::close(master_fd); }
        return Err("grantpt failed".into());
    }

    if unsafe { libc::unlockpt(master_fd) } < 0 {
        unsafe { libc::close(master_fd); }
        return Err("unlockpt failed".into());
    }

    let slave_name = unsafe { libc::ptsname(master_fd) };
    if slave_name.is_null() {
        unsafe { libc::close(master_fd); }
        return Err("ptsname failed".into());
    }
    let slave_path = unsafe { std::ffi::CStr::from_ptr(slave_name) }
        .to_str()
        .map_err(|_| "invalid slave name")?
        .to_owned();

    let child_pid = unsafe { libc::fork() };
    if child_pid < 0 {
        unsafe { libc::close(master_fd); }
        return Err("fork failed".into());
    }

    if child_pid == 0 {
        // Child
        unsafe {
            libc::setsid();
            let slave_fd = libc::open(
                slave_path.as_ptr() as *const libc::c_char,
                libc::O_RDWR,
            );
            if slave_fd >= 0 {
                libc::dup2(slave_fd, 0);
                libc::dup2(slave_fd, 1);
                libc::dup2(slave_fd, 2);
                if slave_fd > 2 {
                    libc::close(slave_fd);
                }
            }
            libc::close(master_fd);

            // Change to specified working directory if provided
            if let Some(dir) = cwd {
                let dir_cstr = CString::new(dir).unwrap_or_default();
                libc::chdir(dir_cstr.as_ptr());
            }

            let shell = std::env::var("SHELL").unwrap_or_else(|_| SHELL.to_string());
            let shell_cstr = CString::new(shell).unwrap_or_default();
            let args = [shell_cstr.as_ptr(), std::ptr::null()];
            libc::execvp(shell_cstr.as_ptr(), args.as_ptr());
            libc::_exit(1);
        }
    }

    Ok((master_fd, child_pid))
}

fn cleanup(master_fd: RawFd, child_pid: libc::pid_t) {
    unsafe {
        libc::close(master_fd);
        libc::kill(child_pid, libc::SIGTERM);
    }
}

#[tauri::command]
fn get_pty_port(state: tauri::State<'_, Mutex<PtyPort>>) -> u16 {
    state.lock().unwrap().0
}

pub fn init<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("terminal-pane")
        .invoke_handler(tauri::generate_handler![get_pty_port])
        .setup(|app, _config| {
            app.manage(Mutex::new(PtyPort(0)));

            let handle = app.app_handle().clone();
            tauri::async_runtime::spawn(async move {
                match start_pty_server().await {
                    Ok(port) => {
                        let state = handle.state::<Mutex<PtyPort>>();
                        *state.lock().unwrap() = PtyPort(port);
                        println!("PTY server started on port {}", port);
                    }
                    Err(e) => {
                        eprintln!("Failed to start PTY server: {}", e);
                    }
                }
            });

            Ok(())
        })
        .build()
}
