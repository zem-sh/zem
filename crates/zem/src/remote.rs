//! Remote access through Tailscale.
//!
//! zem keeps listening on loopback. `tailscale serve` is what publishes it, on
//! `https://<device>.<tailnet>.ts.net` with a certificate Tailscale provisions
//! and renews. That gives zem three things it would otherwise have to build
//! itself: transport encryption, an authenticated source identity, and no
//! inbound listening port of its own.
//!
//! The identity part is why this is the recommended path rather than a plain
//! tunnel: Serve proxies to the backend over loopback and injects
//! `Tailscale-User-Login`, after stripping any client-supplied copy of it. The
//! server therefore learns *who* is calling from tailnet control instead of from
//! a value the caller chose — see [`crate::api::trust`].
//!
//! Tailscale's guidance is that a backend trusting these headers must listen only
//! on localhost, which is exactly the arrangement here.

use std::process::Stdio;

use serde::{Deserialize, Serialize};
use tokio::process::Command;

/// What `tailscale` currently reports about this machine.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TailscaleStatus {
    /// The `tailscale` binary was found on PATH.
    pub installed: bool,
    /// tailscaled is up and this node is on a tailnet.
    pub connected: bool,
    /// HTTPS certificates are enabled for the tailnet, which Serve requires.
    pub https_enabled: bool,
    pub tailnet: Option<String>,
    pub device_name: Option<String>,
    /// `host.tailnet.ts.net`, trailing dot removed.
    pub dns_name: Option<String>,
    /// Set when `tailscale serve` is pointing at this server.
    pub serve_url: Option<String>,
    /// Human-readable reason for a failure, surfaced in the UI and CLI.
    pub error: Option<String>,
}

impl TailscaleStatus {
    fn unavailable(reason: impl Into<String>) -> Self {
        Self {
            installed: false,
            error: Some(reason.into()),
            ..Default::default()
        }
    }
}

/// Ask `tailscale status --json` what it knows.
///
/// Never fatal: a machine without Tailscale is the normal case for a local-only
/// install, so a missing binary or a stopped daemon is reported through
/// [`TailscaleStatus::error`] and the caller decides what to say.
pub async fn detect() -> TailscaleStatus {
    let output = match Command::new("tailscale")
        .args(["status", "--json"])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .output()
        .await
    {
        Ok(output) => output,
        Err(e) => {
            return TailscaleStatus::unavailable(if e.kind() == std::io::ErrorKind::NotFound {
                "Tailscale is not installed".to_string()
            } else {
                format!("could not run `tailscale status`: {e}")
            });
        }
    };

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return TailscaleStatus {
            // The binary ran, so it is installed — the daemon or the login is not
            // ready. Worth distinguishing: one fix is `brew install tailscale`,
            // the other is to start it.
            installed: true,
            error: Some(if stderr.is_empty() {
                "Tailscale is not running".to_string()
            } else {
                stderr
            }),
            ..Default::default()
        };
    }

    let value: serde_json::Value = match serde_json::from_slice(&output.stdout) {
        Ok(value) => value,
        Err(e) => {
            return TailscaleStatus::unavailable(format!("unreadable `tailscale status`: {e}"))
        }
    };

    let backend_state = value["BackendState"].as_str().unwrap_or_default();
    let running = backend_state.eq_ignore_ascii_case("Running");

    TailscaleStatus {
        installed: true,
        connected: running,
        https_enabled: value["Self"]["CertStatus"]
            .as_str()
            .map(|status| status.eq_ignore_ascii_case("Valid"))
            .unwrap_or(false),
        tailnet: text(&value, "TailnetName"),
        device_name: value["Self"]["HostName"].as_str().map(str::to_string),
        dns_name: value["Self"]["DNSName"]
            .as_str()
            .map(|s| s.trim_end_matches('.').to_string())
            .filter(|s| !s.is_empty()),
        serve_url: None,
        error: if running || backend_state.is_empty() {
            None
        } else {
            Some(format!("Tailscale backend state: {backend_state}"))
        },
    }
}

fn text(value: &serde_json::Value, key: &str) -> Option<String> {
    value[key]
        .as_str()
        .map(str::to_string)
        .filter(|v| !v.is_empty())
}

/// Publish the loopback listener on the tailnet.
///
/// Uses the 1.52+ `tailscale serve` form: `--bg` keeps the proxy running after
/// the command exits, and the target is the address the server is actually bound
/// to, so nothing about zem's own socket changes.
pub async fn enable_serve(bind_host: &str, port: u16) -> Result<TailscaleStatus, String> {
    let output = Command::new("tailscale")
        .args([
            "serve",
            "--bg",
            "--https=443",
            &format!("http://{}", proxy_target_host(bind_host, port)),
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .output()
        .await
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                "Tailscale is not installed. Get it from https://tailscale.com/download".to_string()
            } else {
                format!("could not run `tailscale serve`: {e}")
            }
        })?;

    if !output.status.success() {
        let message = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if message.is_empty() {
            format!(
                "`tailscale serve` failed with exit code {}",
                output
                    .status
                    .code()
                    .map(|c| c.to_string())
                    .unwrap_or_else(|| "unknown".to_string())
            )
        } else {
            message
        });
    }

    let mut status = detect().await;
    // Serve terminates TLS on 443 of the tailnet name.
    if let Some(dns_name) = status.dns_name.clone() {
        status.serve_url = Some(format!("https://{dns_name}"));
    }
    Ok(status)
}

/// The address Serve should dial. A wildcard bind is not dialable, so remote
/// publishing always goes through loopback.
fn proxy_target_host(bind_host: &str, port: u16) -> String {
    match bind_host {
        "0.0.0.0" | "::" | "*" | "" => format!("127.0.0.1:{port}"),
        // A bracketed IPv6 literal keeps its brackets in a URL host.
        host if host.contains(':') && !host.starts_with('[') => format!("[{host}]:{port}"),
        host => format!("{host}:{port}"),
    }
}

/// Stop publishing. Leaves Tailscale itself and unrelated Serve config alone.
pub async fn disable_serve() -> Result<(), String> {
    let output = Command::new("tailscale")
        .args(["serve", "reset"])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .output()
        .await
        .map_err(|e| format!("could not run `tailscale serve reset`: {e}"))?;

    if output.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).trim().to_string())
    }
}

/// Whether a Serve proxy currently targets this server's port, so
/// `zem server remote status` can report "published" rather than only "Tailscale runs".
///
/// The `serve status --json` shape has moved between releases, so rather than
/// pinning a path this walks every string in the document looking for a
/// `host:port` that names our port.
pub async fn serving_port(port: u16) -> bool {
    let Ok(output) = Command::new("tailscale")
        .args(["serve", "status", "--json"])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .output()
        .await
    else {
        return false;
    };
    if !output.status.success() {
        return false;
    }

    let Ok(value) = serde_json::from_slice::<serde_json::Value>(&output.stdout) else {
        return false;
    };

    let mut found = false;
    walk(&value, &mut |s| {
        if targets_port(s, port) {
            found = true;
        }
    });
    found
}

/// Match `127.0.0.1:50051`, `localhost:50051`, `[::1]:50051`, optionally with a
/// scheme — but not a bare `:50051`, which would also match an unrelated Serve
/// listener on the same port.
fn targets_port(value: &str, port: u16) -> bool {
    let Some(host) = value.strip_suffix(&format!(":{port}")) else {
        return false;
    };
    let host = host
        .trim_start_matches("http://")
        .trim_start_matches("https://");
    matches!(host, "127.0.0.1" | "localhost" | "[::1]" | "::1") || host.ends_with(".ts.net")
}

fn walk(value: &serde_json::Value, visit: &mut dyn FnMut(&str)) {
    match value {
        serde_json::Value::String(s) => visit(s),
        serde_json::Value::Array(items) => {
            for item in items {
                walk(item, visit);
            }
        }
        serde_json::Value::Object(map) => {
            for item in map.values() {
                walk(item, visit);
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn proxy_target_normalises_wildcard_and_ipv6_binds() {
        assert_eq!(proxy_target_host("0.0.0.0", 50051), "127.0.0.1:50051");
        assert_eq!(proxy_target_host("", 8080), "127.0.0.1:8080");
        assert_eq!(proxy_target_host("127.0.0.1", 50051), "127.0.0.1:50051");
        assert_eq!(proxy_target_host("::1", 50051), "[::1]:50051");
    }

    #[test]
    fn serving_port_matches_only_our_loopback_targets() {
        assert!(targets_port("127.0.0.1:50051", 50051));
        assert!(targets_port("localhost:50051", 50051));
        assert!(targets_port("[::1]:50051", 50051));
        assert!(targets_port("http://127.0.0.1:50051", 50051));
        assert!(targets_port("https://localhost:50051", 50051));
        assert!(!targets_port("127.0.0.1:50052", 50051));
        // A bare port must not be read as ours.
        assert!(!targets_port(":50051", 50051));
        assert!(!targets_port("10.0.0.5:50051", 50051));
    }

    #[test]
    fn walk_visits_every_nested_string() {
        let value = serde_json::json!({
            "TCP": { "443": { "HTTPS": true } },
            "Web": { ":443": [{ "Handler": { "Proxy": "127.0.0.1:50051" } }] }
        });
        let mut hits = Vec::new();
        walk(&value, &mut |s| {
            if targets_port(s, 50051) {
                hits.push(s.to_string());
            }
        });
        assert_eq!(hits, vec!["127.0.0.1:50051".to_string()]);
    }

    #[tokio::test]
    async fn detect_reports_a_missing_or_stopped_tailscale_without_failing() {
        // Whatever the state of this machine, detection must return, not panic.
        let status = detect().await;
        if !status.connected {
            assert!(status.error.is_some(), "a stopped node should say why");
        }
    }
}
