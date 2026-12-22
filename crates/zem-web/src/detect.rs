//! Local Zem server detection.
//!
//! Answers one question for every client surface — *is there a Zem server on
//! this machine?* — with three answers, because each needs different UI:
//!
//! * [`State::Running`] — something answered `GET /api/info` as a zem server.
//! * [`State::Installed`] — nothing answered, but a `zem` binary is present, so
//!   a server can be started.
//! * [`State::Absent`] — nothing local at all: the client offers a remote
//!   connection instead and shows no local-management UI.
//!
//! The HTTP probe is authoritative; `~/.zem/server.info` is only a hint about
//! where to look. This module starts nothing, stops nothing and writes nothing:
//! it reads a file, resolves a path and makes one or two loopback requests.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Duration;

use serde::{Serialize, Serializer};

/// Host a local server binds by default.
pub const DEFAULT_HOST: &str = "127.0.0.1";
/// Port a local server binds by default.
pub const DEFAULT_PORT: u16 = 50051;
/// How long a single probe may take.
pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(2);

const SERVER_INFO_FILE: &str = "server.info";
const BINARY_NAME: &str = if cfg!(windows) { "zem.exe" } else { "zem" };

/// What is available on this machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum State {
    /// A zem server answered on loopback.
    Running,
    /// No server answered, but a `zem` binary is installed.
    Installed,
    /// Nothing local: no server, no binary.
    Absent,
}

/// The result of one detection pass.
///
/// Serialises to a flat snake_case object (`state`, plus the fields that apply)
/// because it is handed to the web client as JSON.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LocalServer {
    pub state: State,
    /// Version the running server reported, when there is one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    /// Address that was probed, for [`State::Running`] and [`State::Installed`].
    #[serde(skip_serializing_if = "Option::is_none")]
    pub host: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub port: Option<u16>,
    /// The `zem` binary that was resolved, if any.
    #[serde(
        serialize_with = "serialize_optional_path",
        skip_serializing_if = "Option::is_none"
    )]
    pub binary_path: Option<PathBuf>,
}

impl LocalServer {
    /// Whether the client may offer local server management. A server that is
    /// merely stopped is still manageable — otherwise quitting it would lock the
    /// user out of local entirely.
    pub fn manageable(&self) -> bool {
        self.state != State::Absent
    }

    pub fn running(&self) -> bool {
        self.state == State::Running
    }
}

/// The `host`/`port` a server recorded in `server.info`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServerInfo {
    pub host: String,
    pub port: u16,
}

/// What one `/api/info` probe found.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ProbeOutcome {
    /// Answered and identified itself as a zem server.
    Zem { version: Option<String> },
    /// Something answered, but not as a zem server.
    NotZem,
    /// Nothing answered: refused, timed out, or the transport failed.
    Unreachable,
}

/// Everything detection needs, injectable so it can be tested without touching
/// the real home directory or `PATH`.
#[derive(Debug, Clone)]
pub struct DetectOptions {
    /// Server data directory (`~/.zem`), read for the `server.info` hint.
    pub data_dir: PathBuf,
    /// Host to probe when the hint is missing or names a wildcard bind.
    pub host: String,
    /// Port to probe when the hint is missing, and as a second attempt when the
    /// hint turns out to be stale.
    pub port: u16,
    pub timeout: Duration,
    /// `ZEM_SERVER_BIN`: an explicit binary, checked before anything else.
    pub binary_override: Option<PathBuf>,
    /// Absolute paths checked in order before `PATH`.
    pub binary_candidates: Vec<PathBuf>,
    /// `PATH` to search; `None` skips the search entirely.
    pub path_env: Option<OsString>,
}

impl Default for DetectOptions {
    fn default() -> Self {
        let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("."));
        Self {
            data_dir: home.join(".zem"),
            host: DEFAULT_HOST.to_string(),
            port: DEFAULT_PORT,
            timeout: DEFAULT_TIMEOUT,
            binary_override: None,
            binary_candidates: default_candidates(&home),
            path_env: std::env::var_os("PATH"),
        }
    }
}

impl DetectOptions {
    /// Defaults plus the environment override the CLI and desktop shell honour.
    pub fn from_env() -> Self {
        Self {
            binary_override: std::env::var_os("ZEM_SERVER_BIN").map(PathBuf::from),
            ..Self::default()
        }
    }
}

/// Where a `zem` binary is looked for before `PATH` is searched. GUI apps on
/// macOS do not inherit a shell `PATH`, so the common install locations are
/// checked explicitly.
fn default_candidates(home: &Path) -> Vec<PathBuf> {
    vec![
        home.join(".local").join("bin").join(BINARY_NAME),
        PathBuf::from("/usr/local/bin").join(BINARY_NAME),
        PathBuf::from("/opt/homebrew/bin").join(BINARY_NAME),
        home.join(".cargo").join("bin").join(BINARY_NAME),
    ]
}

/// Read `<data_dir>/server.info`. A missing, malformed or out-of-range file is
/// simply no hint — detection then falls back to the default address.
pub fn read_server_info(data_dir: &Path) -> Option<ServerInfo> {
    let raw = std::fs::read_to_string(data_dir.join(SERVER_INFO_FILE)).ok()?;
    let value: serde_json::Value = serde_json::from_str(&raw).ok()?;
    let host = value.get("host")?.as_str()?.trim().to_string();
    let port = u16::try_from(value.get("port")?.as_u64()?).ok()?;
    if host.is_empty() {
        return None;
    }
    Some(ServerInfo { host, port })
}

/// Build a probe client.
///
/// Idle connections are deliberately not pooled: a server that restarted must
/// never be answered from a socket it no longer owns, and this probe's whole
/// job is to notice that.
fn build_probe_client(timeout: Duration) -> Option<reqwest::blocking::Client> {
    reqwest::blocking::Client::builder()
        .timeout(timeout)
        // This machine's server is reached directly: a proxy configured on this
        // machine has nothing to do with it, and its exception list does not
        // reliably keep loopback out.
        .no_proxy()
        .pool_max_idle_per_host(0)
        .build()
        .ok()
}

/// The client every probe with the default timeout shares.
///
/// Building a `reqwest::blocking::Client` starts a runtime and a thread, which
/// costs more than the loopback request it makes — and a page's boot waits on
/// this before it renders anything.
fn default_probe_client() -> Option<&'static reqwest::blocking::Client> {
    static CLIENT: OnceLock<Option<reqwest::blocking::Client>> = OnceLock::new();
    CLIENT
        .get_or_init(|| build_probe_client(DEFAULT_TIMEOUT))
        .as_ref()
}

/// Ask `http://<host>:<port>/api/info` whether this is a zem server.
///
/// No `Origin` header is sent, which is what a loopback caller is allowed to do
/// without a credential; `/api/info` is public and carries no user data.
pub fn probe(host: &str, port: u16, timeout: Duration) -> ProbeOutcome {
    let owned;
    let client = if timeout == DEFAULT_TIMEOUT {
        match default_probe_client() {
            Some(client) => client,
            None => return ProbeOutcome::Unreachable,
        }
    } else {
        owned = build_probe_client(timeout);
        match owned.as_ref() {
            Some(client) => client,
            None => return ProbeOutcome::Unreachable,
        }
    };
    let Ok(response) = client.get(format!("http://{host}:{port}/api/info")).send() else {
        return ProbeOutcome::Unreachable;
    };
    if !response.status().is_success() {
        return ProbeOutcome::NotZem;
    }
    let Ok(body) = response.json::<serde_json::Value>() else {
        return ProbeOutcome::NotZem;
    };
    let data = body.get("data");
    let is_zem = data.and_then(|data| data.get("name")).and_then(serde_json::Value::as_str)
        == Some("zem");
    if !is_zem {
        return ProbeOutcome::NotZem;
    }
    ProbeOutcome::Zem {
        version: data
            .and_then(|data| data.get("version"))
            .and_then(serde_json::Value::as_str)
            .map(str::to_string),
    }
}

/// Resolve the `zem` binary: explicit override, then the known install
/// locations, then `PATH`. Only executable files count.
pub fn resolve_binary(options: &DetectOptions) -> Option<PathBuf> {
    if let Some(path) = options.binary_override.as_ref().filter(|path| is_executable_file(path)) {
        return Some(path.clone());
    }
    if let Some(path) = options
        .binary_candidates
        .iter()
        .find(|path| is_executable_file(path))
    {
        return Some(path.clone());
    }
    let path_env = options.path_env.as_ref()?;
    std::env::split_paths(path_env)
        .map(|dir| dir.join(BINARY_NAME))
        .find(|candidate| is_executable_file(candidate))
}

/// Probe each port in order and report the first that answers as a zem server.
fn probe_running(
    options: &DetectOptions,
    host: &str,
    ports: &[u16],
) -> Option<(u16, Option<String>)> {
    for &port in ports {
        if let ProbeOutcome::Zem { version } = probe(host, port, options.timeout) {
            return Some((port, version));
        }
    }
    None
}

/// Detect what is available locally.
///
/// The hint's port is tried first, then the default port, so a stale
/// `server.info` cannot hide a server that is listening where it should be.
pub fn detect(options: &DetectOptions) -> LocalServer {
    let hint = read_server_info(&options.data_dir);
    let host = probe_host(hint.as_ref(), &options.host);

    let hinted_port = hint.as_ref().map(|info| info.port).unwrap_or(options.port);
    let mut ports = vec![hinted_port];
    if hinted_port != options.port {
        ports.push(options.port);
    }

    // The binary lookup walks `PATH` with a stat per entry and the probe is a
    // loopback round trip; neither waits on the other, so they run together
    // rather than one after the other.
    let (binary_path, running) = std::thread::scope(|scope| {
        let binary = scope.spawn(|| resolve_binary(options));
        let running = probe_running(options, &host, &ports);
        (binary.join().unwrap_or(None), running)
    });

    if let Some((port, version)) = running {
        return LocalServer {
            state: State::Running,
            version,
            host: Some(host),
            port: Some(port),
            binary_path,
        };
    }

    match binary_path {
        Some(path) => LocalServer {
            state: State::Installed,
            version: None,
            host: Some(host),
            port: Some(hinted_port),
            binary_path: Some(path),
        },
        // Nothing local: no address to report either.
        None => LocalServer {
            state: State::Absent,
            version: None,
            host: None,
            port: None,
            binary_path: None,
        },
    }
}

/// A wildcard bind address is not something a client can connect to.
fn probe_host(hint: Option<&ServerInfo>, fallback: &str) -> String {
    match hint {
        Some(info) if !is_wildcard(&info.host) => info.host.clone(),
        _ => fallback.to_string(),
    }
}

fn is_wildcard(host: &str) -> bool {
    matches!(host, "" | "0.0.0.0" | "::" | "[::]" | "*")
}

fn is_executable_file(path: &Path) -> bool {
    let Ok(metadata) = std::fs::metadata(path) else {
        return false;
    };
    if !metadata.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        metadata.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

fn serialize_optional_path<S: Serializer>(
    path: &Option<PathBuf>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    match path {
        Some(path) => serializer.serialize_some(&path.to_string_lossy()),
        None => serializer.serialize_none(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::atomic::{AtomicUsize, Ordering};

    static SEQUENCE: AtomicUsize = AtomicUsize::new(0);

    /// A scratch directory that never touches the real `~/.zem`.
    fn scratch_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "zem-web-detect-{label}-{}-{}",
            std::process::id(),
            SEQUENCE.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).expect("scratch dir");
        dir
    }

    fn write_file(path: &Path, contents: &str, executable: bool) {
        std::fs::write(path, contents).expect("write file");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = if executable { 0o755 } else { 0o644 };
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode))
                .expect("set permissions");
        }
        #[cfg(not(unix))]
        let _ = executable;
    }

    /// Answer exactly one request with `body`, and return the port it listens on.
    fn respond_once(body: &'static str) -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        std::thread::spawn(move || {
            let Ok((mut stream, _)) = listener.accept() else {
                return;
            };
            // Drain the request head so the client sees a clean exchange.
            let mut request = [0u8; 1024];
            let _ = stream.read(&mut request);
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            let _ = stream.write_all(response.as_bytes());
            let _ = stream.flush();
        });
        port
    }

    /// A port nothing is listening on.
    fn closed_port() -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        drop(listener);
        port
    }

    /// Options that can only ever see the given data dir and the given binaries.
    fn options(data_dir: &Path, port: u16) -> DetectOptions {
        DetectOptions {
            data_dir: data_dir.to_path_buf(),
            host: DEFAULT_HOST.to_string(),
            port,
            timeout: Duration::from_secs(2),
            binary_override: None,
            binary_candidates: Vec::new(),
            path_env: None,
        }
    }

    #[test]
    fn reads_the_server_info_hint() {
        let dir = scratch_dir("hint");
        write_file(&dir.join(SERVER_INFO_FILE), r#"{"host":"127.0.0.1","port":51234}"#, false);

        assert_eq!(
            read_server_info(&dir),
            Some(ServerInfo { host: "127.0.0.1".to_string(), port: 51234 })
        );
    }

    #[test]
    fn a_missing_or_unusable_hint_is_none() {
        let dir = scratch_dir("no-hint");
        assert_eq!(read_server_info(&dir), None);

        for unusable in [
            "not json",
            r#"{"port":51234}"#,
            r#"{"host":"127.0.0.1"}"#,
            r#"{"host":"","port":51234}"#,
            r#"{"host":"127.0.0.1","port":99999}"#,
        ] {
            write_file(&dir.join(SERVER_INFO_FILE), unusable, false);
            assert_eq!(read_server_info(&dir), None, "hint: {unusable}");
        }
    }

    #[test]
    fn a_wildcard_bind_host_falls_back_to_loopback() {
        let wildcard = ServerInfo { host: "0.0.0.0".to_string(), port: 50051 };
        assert_eq!(probe_host(Some(&wildcard), DEFAULT_HOST), DEFAULT_HOST);

        let concrete = ServerInfo { host: "127.0.0.1".to_string(), port: 50051 };
        assert_eq!(probe_host(Some(&concrete), DEFAULT_HOST), "127.0.0.1");
        assert_eq!(probe_host(None, DEFAULT_HOST), DEFAULT_HOST);
    }

    #[test]
    fn default_candidates_check_the_common_install_locations_in_order() {
        let home = Path::new("/home/someone");
        assert_eq!(
            default_candidates(home),
            vec![
                home.join(".local/bin").join(BINARY_NAME),
                PathBuf::from("/usr/local/bin").join(BINARY_NAME),
                PathBuf::from("/opt/homebrew/bin").join(BINARY_NAME),
                home.join(".cargo/bin").join(BINARY_NAME),
            ]
        );
    }

    #[test]
    fn resolve_binary_prefers_the_explicit_override() {
        let dir = scratch_dir("override");
        let overridden = dir.join("zem-override");
        let candidate = dir.join("zem-candidate");
        write_file(&overridden, "#!/bin/sh\n", true);
        write_file(&candidate, "#!/bin/sh\n", true);

        let mut options = options(&dir, DEFAULT_PORT);
        options.binary_override = Some(overridden.clone());
        options.binary_candidates = vec![candidate];

        assert_eq!(resolve_binary(&options), Some(overridden));
    }

    #[test]
    fn resolve_binary_skips_a_non_executable_candidate() {
        let dir = scratch_dir("not-executable");
        let plain = dir.join("zem-plain");
        let executable = dir.join("zem-real");
        write_file(&plain, "not a program", false);
        write_file(&executable, "#!/bin/sh\n", true);

        let mut options = options(&dir, DEFAULT_PORT);
        options.binary_candidates = vec![plain, executable.clone()];

        assert_eq!(resolve_binary(&options), Some(executable));
    }

    #[test]
    fn resolve_binary_falls_back_to_path() {
        let dir = scratch_dir("path");
        let on_path = dir.join(BINARY_NAME);
        write_file(&on_path, "#!/bin/sh\n", true);

        let mut options = options(&dir, DEFAULT_PORT);
        options.path_env = Some(OsString::from(dir.to_string_lossy().to_string()));

        assert_eq!(resolve_binary(&options), Some(on_path));
    }

    #[test]
    fn resolve_binary_is_none_when_nothing_is_installed() {
        let dir = scratch_dir("absent");
        let mut options = options(&dir, DEFAULT_PORT);
        options.path_env = Some(OsString::from(dir.to_string_lossy().to_string()));

        assert_eq!(resolve_binary(&options), None);
    }

    #[test]
    fn a_zem_server_on_the_hinted_port_is_running() {
        let dir = scratch_dir("running");
        let port = respond_once(r#"{"data":{"name":"zem","version":"9.9.9"}}"#);
        write_file(
            &dir.join(SERVER_INFO_FILE),
            &format!(r#"{{"host":"127.0.0.1","port":{port}}}"#),
            false,
        );
        let binary = dir.join(BINARY_NAME);
        write_file(&binary, "#!/bin/sh\n", true);

        let mut options = options(&dir, closed_port());
        options.binary_candidates = vec![binary.clone()];

        let detected = detect(&options);
        assert_eq!(detected.state, State::Running);
        assert!(detected.running());
        assert!(detected.manageable());
        assert_eq!(detected.version.as_deref(), Some("9.9.9"));
        assert_eq!(detected.port, Some(port));
        assert_eq!(detected.binary_path, Some(binary));
    }

    #[test]
    fn a_stale_hint_still_finds_the_default_port() {
        let dir = scratch_dir("stale-hint");
        let port = respond_once(r#"{"data":{"name":"zem","version":"1.0.0"}}"#);
        // The hint points at a port nothing listens on.
        write_file(
            &dir.join(SERVER_INFO_FILE),
            &format!(r#"{{"host":"127.0.0.1","port":{}}}"#, closed_port()),
            false,
        );

        let detected = detect(&options(&dir, port));

        assert_eq!(detected.state, State::Running);
        assert_eq!(detected.port, Some(port));
    }

    #[test]
    fn something_that_is_not_a_zem_server_is_not_running() {
        let dir = scratch_dir("foreign");
        let port = respond_once(r#"{"data":{"name":"something-else"}}"#);

        assert_eq!(probe(DEFAULT_HOST, port, DEFAULT_TIMEOUT), ProbeOutcome::NotZem);
        assert_eq!(detect(&options(&dir, port)).state, State::Absent);
    }

    #[test]
    fn an_installed_but_stopped_server_is_manageable() {
        let dir = scratch_dir("installed");
        let binary = dir.join(BINARY_NAME);
        write_file(&binary, "#!/bin/sh\n", true);

        let mut options = options(&dir, closed_port());
        options.binary_candidates = vec![binary.clone()];

        let detected = detect(&options);
        assert_eq!(detected.state, State::Installed);
        assert!(!detected.running());
        assert!(detected.manageable());
        assert_eq!(detected.version, None);
        assert_eq!(detected.binary_path, Some(binary));
    }

    #[test]
    fn nothing_local_is_absent_and_not_manageable() {
        let dir = scratch_dir("nothing");

        let detected = detect(&options(&dir, closed_port()));

        assert_eq!(detected.state, State::Absent);
        assert!(!detected.manageable());
        assert_eq!(detected.host, None);
        assert_eq!(detected.port, None);
        assert_eq!(detected.binary_path, None);
    }

    #[test]
    fn an_unreachable_port_probes_as_unreachable() {
        assert_eq!(
            probe(DEFAULT_HOST, closed_port(), DEFAULT_TIMEOUT),
            ProbeOutcome::Unreachable
        );
    }

    #[test]
    fn the_json_contract_is_flat_and_snake_case() {
        let dir = scratch_dir("json");
        let binary = dir.join(BINARY_NAME);
        write_file(&binary, "#!/bin/sh\n", true);
        let mut with_binary = options(&dir, closed_port());
        with_binary.binary_candidates = vec![binary];

        let installed = serde_json::to_value(detect(&with_binary)).expect("serialise");
        assert_eq!(installed["state"], "installed");
        assert!(installed["host"].is_string());
        assert!(installed["port"].is_number());
        assert!(installed["binary_path"].is_string());
        assert!(installed.get("version").is_none());

        let absent = serde_json::to_value(detect(&options(&dir, closed_port()))).expect("serialise");
        assert_eq!(absent["state"], "absent");
        assert_eq!(absent.as_object().expect("object").len(), 1);
    }
}
