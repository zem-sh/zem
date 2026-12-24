//! Transport-level trust: *where* a request came from, and whether it may talk
//! to this server at all.
//!
//! zem's identity model deliberately does not ask the client to name itself. A
//! UUID is an identifier, not a secret, so letting a caller assert one is not
//! authentication. Instead the server derives the caller from the socket and
//! from headers only a trusted proxy can set:
//!
//! | Peer address | `Tailscale-User-Login` | Classification |
//! |---|---|---|
//! | loopback | absent | [`Transport::Local`] — this machine, the owner |
//! | loopback | present | [`Transport::Tailnet`] — relayed by `tailscale serve` |
//! | not loopback | (ignored) | [`Transport::External`] — needs a bearer token |
//!
//! `tailscale serve` proxies to the backend over loopback and strips any
//! inbound `Tailscale-*` headers before adding its own, so a header seen on a
//! loopback request genuinely came from tailnet control. Identity headers on a
//! *non*-loopback request mean the server is reachable directly and the headers
//! are attacker-chosen, so they are discarded.
//!
//! Loopback trust is also what makes DNS rebinding a threat: a page at
//! `evil.com` can be rebound to `127.0.0.1` and then reads as local. Two
//! independent guards cover it — [`HostPolicy`] rejects a `Host` the server was
//! never configured to answer for, and [`OriginPolicy`] rejects browser
//! origins that are not the zem app.

use std::collections::HashSet;
use std::net::SocketAddr;
use std::sync::Arc;

use axum::http::HeaderMap;

/// Header `tailscale serve` adds for tailnet traffic. Serve removes inbound
/// copies of all three to prevent spoofing.
const TS_LOGIN: &str = "tailscale-user-login";
const TS_NAME: &str = "tailscale-user-name";

/// How the request reached the listener.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Transport {
    /// Direct connection from this machine (CLI, desktop host, local browser).
    Local,
    /// Reached this machine through `tailscale serve`, attributed to a tailnet
    /// login.
    Tailnet,
    /// Reached the listener from another address. Carries no ambient trust.
    External,
}

/// Everything the auth layer needs to know about the caller's transport.
#[derive(Debug, Clone)]
pub struct ClientInfo {
    pub transport: Transport,
    /// Tailnet login (e.g. `alice@example.com`) for [`Transport::Tailnet`].
    pub tailnet_login: Option<String>,
    /// Tailnet display name, for approval prompts.
    pub tailnet_display: Option<String>,
    pub peer: Option<SocketAddr>,
}

impl ClientInfo {
    /// Resolve the transport from the peer address and request headers.
    pub fn classify(peer: Option<SocketAddr>, headers: &HeaderMap) -> Self {
        let loopback = match peer {
            Some(addr) => addr.ip().is_loopback(),
            // No peer info (unexpected for TCP): assume nothing is trusted.
            None => false,
        };

        if !loopback {
            return Self {
                transport: Transport::External,
                tailnet_login: None,
                tailnet_display: None,
                peer,
            };
        }

        match header_value(headers, TS_LOGIN).map(|v| decode_rfc2047(&v)) {
            Some(login) if !login.is_empty() => Self {
                transport: Transport::Tailnet,
                tailnet_login: Some(login),
                tailnet_display: header_value(headers, TS_NAME).map(|v| decode_rfc2047(&v)),
                peer,
            },
            _ => Self {
                transport: Transport::Local,
                tailnet_login: None,
                tailnet_display: None,
                peer,
            },
        }
    }

    pub fn is_local(&self) -> bool {
        self.transport == Transport::Local
    }
}

fn header_value(headers: &HeaderMap, name: &str) -> Option<String> {
    headers
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

/// Decode an RFC2047 "Q" or "B" encoded word. Tailscale uses this for non-ASCII
/// header values (`=?utf-8?q?Ferris_B=C3=BCller?=`). Values that are not
/// encoded words are returned unchanged.
fn decode_rfc2047(value: &str) -> String {
    let Some(rest) = value.strip_prefix("=?") else {
        return value.to_string();
    };
    let Some((encoded, _)) = rest.split_once("?=") else {
        return value.to_string();
    };
    let mut parts = encoded.splitn(3, '?');
    let Some(_charset) = parts.next() else {
        return value.to_string();
    };
    let Some(encoding) = parts.next() else {
        return value.to_string();
    };
    let Some(payload) = parts.next() else {
        return value.to_string();
    };

    match encoding.to_ascii_uppercase().as_str() {
        "Q" => decode_q(payload),
        "B" => base64_decode(payload)
            .and_then(|bytes| String::from_utf8(bytes).ok())
            .unwrap_or_else(|| value.to_string()),
        _ => value.to_string(),
    }
}

/// RFC2047 "Q" encoding: like quoted-printable, but `_` means a space.
fn decode_q(payload: &str) -> String {
    let bytes = payload.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'_' => {
                out.push(b' ');
                i += 1;
            }
            b'=' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("");
                match u8::from_str_radix(hex, 16) {
                    Ok(byte) => {
                        out.push(byte);
                        i += 3;
                    }
                    Err(_) => {
                        out.push(bytes[i]);
                        i += 1;
                    }
                }
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8(out).unwrap_or_else(|_| payload.to_string())
}

/// Minimal base64 decoder (standard alphabet, padding optional) so encoded
/// header words can be read without pulling in a dependency for one code path.
fn base64_decode(input: &str) -> Option<Vec<u8>> {
    fn sextet(c: u8) -> Option<u8> {
        match c {
            b'A'..=b'Z' => Some(c - b'A'),
            b'a'..=b'z' => Some(c - b'a' + 26),
            b'0'..=b'9' => Some(c - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let mut acc: u32 = 0;
    let mut bits = 0;
    let mut out = Vec::new();
    for &b in input.as_bytes() {
        if b == b'=' || b.is_ascii_whitespace() {
            continue;
        }
        acc = (acc << 6) | u32::from(sextet(b)?);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((acc >> bits) & 0xFF) as u8);
        }
    }
    Some(out)
}

// ─── Host allowlisting ──────────────────────────────────────────────────────

/// Names a request may address this server by.
///
/// Only consulted for loopback-classified requests, which is exactly the case
/// where a rebinding attack applies: the peer looks local, so the only signal
/// that the caller *meant* to talk to zem is the `Host` header.
#[derive(Debug, Clone, Default)]
pub struct HostPolicy {
    /// Lowercased hostnames, port stripped.
    allowed: HashSet<String>,
}

impl HostPolicy {
    /// Loopback names plus whatever the operator configured.
    pub fn build(bind_host: &str, tailnet_dns: Option<&str>, extra: &[String]) -> Self {
        let mut allowed: HashSet<String> = ["127.0.0.1", "localhost", "::1"]
            .into_iter()
            .map(str::to_string)
            .collect();

        // A concrete bind host (not a wildcard) is a name the operator chose.
        let bind = normalize_host(bind_host);
        if !bind.is_empty() && bind != "0.0.0.0" && bind != "::" && bind != "*" {
            allowed.insert(bind);
        }
        if let Some(dns) = tailnet_dns {
            let dns = normalize_host(dns);
            if !dns.is_empty() {
                allowed.insert(dns);
            }
        }
        for host in extra {
            let host = normalize_host(host);
            if !host.is_empty() {
                allowed.insert(host);
            }
        }

        Self { allowed }
    }

    pub fn allows(&self, host_header: Option<&str>) -> bool {
        let Some(raw) = host_header else {
            // HTTP/1.0-style request with no Host: not a browser, and not
            // something worth trusting. Reject.
            return false;
        };
        let host = normalize_host(raw);
        !host.is_empty() && self.allowed.contains(&host)
    }
}

/// Lowercase and strip any port, including bracketed IPv6 (`[::1]:50051`).
fn normalize_host(raw: &str) -> String {
    let raw = raw.trim().to_ascii_lowercase();
    if raw.is_empty() {
        return String::new();
    }
    if let Some(stripped) = raw.strip_prefix('[') {
        return stripped.split(']').next().unwrap_or("").to_string();
    }
    // A bare IPv6 literal (`::1`) contains more than one colon and has no port;
    // `host:port` has exactly one.
    match raw.matches(':').count() {
        0 | 1 => raw.split(':').next().unwrap_or("").to_string(),
        _ => raw,
    }
}

// ─── Origin allowlisting ────────────────────────────────────────────────────

/// Browser origins permitted to call the API.
///
/// A missing `Origin` (curl, the CLI, the Tauri Rust side) is allowed: those
/// callers already have to be on the machine or hold a token. A *present*
/// origin must be one the operator listed, which is what stops an unrelated web
/// page from reading responses off a trusted loopback socket.
#[derive(Debug, Clone, Default)]
pub struct OriginPolicy {
    allowed: HashSet<String>,
}

impl OriginPolicy {
    pub fn build(port: u16, tailnet_dns: Option<&str>, extra: &[String]) -> Self {
        let mut allowed: HashSet<String> = loopback_origins(port)
            .into_iter()
            .chain(tauri_origins())
            .collect();

        if let Some(dns) = tailnet_dns {
            let dns = normalize_host(dns);
            if !dns.is_empty() {
                allowed.insert(format!("https://{dns}"));
            }
        }
        for origin in extra {
            let origin = origin.trim().trim_end_matches('/').to_ascii_lowercase();
            if !origin.is_empty() {
                allowed.insert(origin);
            }
        }

        Self { allowed }
    }

    pub fn allows(&self, origin: Option<&str>) -> bool {
        let Some(raw) = origin else {
            return true;
        };
        let origin = raw.trim().trim_end_matches('/').to_ascii_lowercase();
        !origin.is_empty() && self.allowed.contains(&origin)
    }

    /// Origin check that knows how the request arrived.
    ///
    /// A [`Transport::Local`] caller has already been placed on this machine by
    /// the socket, so an origin served from a loopback host — the Vite dev
    /// server on any port, a local static build, a `localhost:` preview — is the
    /// user's own page, not a stranger's. Enumerating dev ports in a config file
    /// would only guarantee someone hits this on the next port bump.
    ///
    /// Rebinding is still covered: a rebinding attack presents the *attacker's*
    /// hostname as the origin (`http://evil.com:50051`), which is not a loopback
    /// host, and the `Host` check rejects it independently. Non-local transports
    /// keep the strict list, because there the origin is the only thing
    /// distinguishing the user's app from any other page.
    pub fn allows_for(&self, origin: Option<&str>, transport: Transport) -> bool {
        match origin {
            None => true,
            Some(raw) => {
                if self.allows(Some(raw)) {
                    return true;
                }
                transport == Transport::Local && is_loopback_origin(raw)
            }
        }
    }

    /// Origins to advertise in CORS `Access-Control-Allow-Origin`.
    pub fn allowed_origins(&self) -> impl Iterator<Item = &str> {
        self.allowed.iter().map(String::as_str)
    }
}

/// Whether an origin's host is a loopback name, ignoring its port.
fn is_loopback_origin(origin: &str) -> bool {
    let raw = origin.trim();
    // Only http(s) origins get the loopback exemption. A custom scheme that
    // happens to name localhost (`tauri://localhost`) is a different trust
    // question and belongs on the explicit list.
    let without_scheme = match raw
        .strip_prefix("http://")
        .or_else(|| raw.strip_prefix("https://"))
    {
        Some(rest) => rest,
        None => return false,
    };
    let authority = without_scheme
        .split(['/', '?', '#'])
        .next()
        .unwrap_or(without_scheme);
    let host = authority
        .rsplit_once('@')
        .map(|(_, host)| host)
        .unwrap_or(authority);
    let host = if let Some(bracketed) = host.strip_prefix('[') {
        bracketed.split(']').next().unwrap_or(bracketed)
    } else {
        host.split(':').next().unwrap_or(host)
    };
    let is_ip = host
        .parse::<std::net::IpAddr>()
        .is_ok_and(|ip| ip.is_loopback());
    matches!(host, "localhost") || is_ip
}

fn loopback_origins(port: u16) -> Vec<String> {
    ["127.0.0.1", "localhost", "[::1]"]
        .into_iter()
        .map(|host| format!("http://{host}:{port}"))
        .collect()
}

/// Origins the desktop shell presents. Tauri reports `tauri://localhost` on
/// macOS/Linux and `http://tauri.localhost` on Windows.
fn tauri_origins() -> Vec<String> {
    [
        "tauri://localhost".to_string(),
        "http://tauri.localhost".to_string(),
        "https://tauri.localhost".to_string(),
    ]
    .into_iter()
    .collect()
}

// ─── Live policy ────────────────────────────────────────────────────────────

/// The tailnet name `tailscale serve` publishes this server under, discovered
/// when remote access is enabled and cleared when it is turned off.
#[derive(Debug, Clone, Default)]
pub struct TailnetPublish {
    pub dns_name: String,
}

/// The mutable access policy, owned by `AppContext`.
///
/// The bind address and operator extras are fixed at startup; only the tailnet
/// name changes during a server's life, and it changes rarely, so the policies
/// are rebuilt on demand rather than cached. Both are a handful of short strings
/// and run once per HTTP request (and once per WebSocket upgrade), never on the
/// PTY byte path.
#[derive(Debug, Clone)]
pub struct AccessPolicy {
    bind_host: String,
    bind_port: u16,
    extra_hosts: Vec<String>,
    extra_origins: Vec<String>,
    /// Shared so the policy stays `Clone` — `AppContext` requires it, and every
    /// clone must observe the same tailnet publication.
    tailnet: Arc<std::sync::RwLock<Option<TailnetPublish>>>,
}

impl AccessPolicy {
    /// `extra_hosts` / `extra_origins` come from `ZEM_ALLOWED_HOSTS` and
    /// `ZEM_ALLOWED_ORIGINS` (comma separated) for deployments that front zem
    /// with something other than Tailscale.
    pub fn new(bind_host: &str, bind_port: u16) -> Self {
        Self {
            bind_host: bind_host.to_string(),
            bind_port,
            extra_hosts: split_list(std::env::var("ZEM_ALLOWED_HOSTS").ok().as_deref()),
            extra_origins: split_list(std::env::var("ZEM_ALLOWED_ORIGINS").ok().as_deref()),
            tailnet: Arc::new(std::sync::RwLock::new(None)),
        }
    }

    fn tailnet_dns(&self) -> Option<String> {
        self.tailnet
            .read()
            .ok()
            .and_then(|guard| guard.as_ref().map(|p| p.dns_name.clone()))
    }

    /// Publish (or, with `None`, stop publishing) under a tailnet DNS name.
    pub fn set_tailnet(&self, publish: Option<TailnetPublish>) {
        if let Ok(mut guard) = self.tailnet.write() {
            *guard = publish;
        }
    }

    pub fn host_policy(&self) -> HostPolicy {
        HostPolicy::build(
            &self.bind_host,
            self.tailnet_dns().as_deref(),
            &self.extra_hosts,
        )
    }

    pub fn origin_policy(&self) -> OriginPolicy {
        OriginPolicy::build(
            self.bind_port,
            self.tailnet_dns().as_deref(),
            &self.extra_origins,
        )
    }

    pub fn bind_host(&self) -> &str {
        &self.bind_host
    }

    pub fn bind_port(&self) -> u16 {
        self.bind_port
    }
}

fn split_list(value: Option<&str>) -> Vec<String> {
    value
        .unwrap_or_default()
        .split(',')
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_string)
        .collect()
}

/// A loopback peer address, for tests that need one without binding a socket.
pub fn loopback_addr() -> SocketAddr {
    SocketAddr::new(std::net::Ipv4Addr::LOCALHOST.into(), 50_051)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    fn headers(pairs: &[(&'static str, &'static str)]) -> HeaderMap {
        let mut h = HeaderMap::new();
        for (k, v) in pairs {
            h.insert(*k, HeaderValue::from_str(v).unwrap());
        }
        h
    }

    fn peer(ip: &str) -> SocketAddr {
        // An IPv6 literal needs brackets before a port is appended.
        let host = if ip.contains(':') {
            format!("[{ip}]")
        } else {
            ip.to_string()
        };
        format!("{host}:40000").parse().unwrap()
    }

    #[test]
    fn loopback_without_identity_is_local() {
        let info = ClientInfo::classify(Some(peer("127.0.0.1")), &headers(&[]));
        assert_eq!(info.transport, Transport::Local);
        assert!(info.tailnet_login.is_none());
    }

    #[test]
    fn loopback_with_identity_is_tailnet() {
        let info = ClientInfo::classify(
            Some(peer("127.0.0.1")),
            &headers(&[
                (TS_LOGIN, "alice@example.com"),
                (TS_NAME, "Alice Architect"),
            ]),
        );
        assert_eq!(info.transport, Transport::Tailnet);
        assert_eq!(info.tailnet_login.as_deref(), Some("alice@example.com"));
        assert_eq!(info.tailnet_display.as_deref(), Some("Alice Architect"));
    }

    #[test]
    fn ipv6_loopback_counts_as_local_too() {
        let info = ClientInfo::classify(Some(peer("::1")), &headers(&[]));
        assert_eq!(info.transport, Transport::Local);
    }

    /// The spoof case: identity headers only mean something on loopback.
    #[test]
    fn identity_headers_from_a_remote_peer_are_discarded() {
        let info = ClientInfo::classify(
            Some(peer("203.0.113.7")),
            &headers(&[(TS_LOGIN, "admin@evil.example")]),
        );
        assert_eq!(info.transport, Transport::External);
        assert!(info.tailnet_login.is_none());
    }

    #[test]
    fn missing_peer_is_external() {
        let info = ClientInfo::classify(None, &headers(&[(TS_LOGIN, "alice@example.com")]));
        assert_eq!(info.transport, Transport::External);
    }

    #[test]
    fn empty_identity_header_falls_back_to_local() {
        let info = ClientInfo::classify(Some(peer("127.0.0.1")), &headers(&[(TS_LOGIN, "  ")]));
        assert_eq!(info.transport, Transport::Local);
    }

    #[test]
    fn decodes_q_encoding_with_underscore_as_space() {
        assert_eq!(
            decode_rfc2047("=?utf-8?q?Ferris_B=C3=BCller?="),
            "Ferris Büller"
        );
        assert_eq!(decode_rfc2047("alice@example.com"), "alice@example.com");
        // Malformed encoded words pass through rather than panic.
        assert_eq!(decode_rfc2047("=?utf-8?X?abc?="), "=?utf-8?X?abc?=");
        assert_eq!(
            decode_rfc2047("=?utf-8?q?truncated=C3"),
            "=?utf-8?q?truncated=C3"
        );
    }

    #[test]
    fn decodes_b_encoding() {
        assert_eq!(
            decode_rfc2047("=?utf-8?B?YWxpY2VAZXhhbXBsZS5jb20=?="),
            "alice@example.com"
        );
    }

    #[test]
    fn host_policy_allows_loopback_names_and_configured_extras() {
        let policy = HostPolicy::build("127.0.0.1", Some("mbp.tail123.ts.net"), &[]);
        assert!(policy.allows(Some("127.0.0.1:50051")));
        assert!(policy.allows(Some("localhost:50051")));
        assert!(policy.allows(Some("[::1]:50051")));
        assert!(policy.allows(Some("mbp.tail123.ts.net")));

        // DNS rebinding: peer is loopback but the name is not ours.
        assert!(!policy.allows(Some("evil.example:50051")));
        assert!(!policy.allows(Some("evil.com")));
        assert!(!policy.allows(None));
    }

    #[test]
    fn host_policy_treats_wildcard_bind_as_no_extra_name() {
        let policy = HostPolicy::build("0.0.0.0", None, &[]);
        assert!(policy.allows(Some("127.0.0.1:50051")));
        assert!(!policy.allows(Some("10.0.0.5:50051")));
    }

    #[test]
    fn host_policy_honours_zem_allowed_hosts() {
        let policy = HostPolicy::build(
            "127.0.0.1",
            None,
            &[
                "zem.internal.example".to_string(),
                "10.0.0.9:50051".to_string(),
            ],
        );
        assert!(policy.allows(Some("zem.internal.example:50051")));
        assert!(policy.allows(Some("10.0.0.9:50051")));
    }

    #[test]
    fn normalize_host_handles_ipv6_and_case() {
        assert_eq!(normalize_host("LOCALHOST:50051"), "localhost");
        assert_eq!(normalize_host("[::1]:50051"), "::1");
        assert_eq!(normalize_host("::1"), "::1");
        assert_eq!(normalize_host(""), "");
    }

    #[test]
    fn origin_policy_allows_the_app_and_silent_callers() {
        let policy = OriginPolicy::build(50051, Some("mbp.tail123.ts.net"), &[]);
        assert!(policy.allows(None));
        assert!(policy.allows(Some("http://127.0.0.1:50051")));
        assert!(policy.allows(Some("http://localhost:50051")));
        assert!(policy.allows(Some("tauri://localhost")));
        assert!(policy.allows(Some("http://tauri.localhost")));
        assert!(policy.allows(Some("https://mbp.tail123.ts.net")));
        assert!(policy.allows(Some("https://mbp.tail123.ts.net/")));

        assert!(!policy.allows(Some("https://evil.example")));
        assert!(!policy.allows(Some("null")));
    }

    #[test]
    fn origin_policy_trims_and_lowercases_extras() {
        let policy = OriginPolicy::build(50051, None, &["https://Zem.Example/".to_string()]);
        assert!(policy.allows(Some("https://zem.example")));
    }

    #[test]
    fn loopback_origins_covers_all_three_loopback_names() {
        let origins = loopback_origins(8080);
        assert_eq!(
            origins,
            vec![
                "http://127.0.0.1:8080".to_string(),
                "http://localhost:8080".to_string(),
                "http://[::1]:8080".to_string(),
            ]
        );
    }

    /// The case that broke the dev client: Vite on a port the server knows
    /// nothing about.
    #[test]
    fn a_local_request_may_carry_any_loopback_origin() {
        let policy = OriginPolicy::build(50051, None, &[]);
        assert!(!policy.allows(Some("http://localhost:1420")));
        assert!(policy.allows_for(Some("http://localhost:1420"), Transport::Local));
        assert!(policy.allows_for(Some("http://127.0.0.1:8080"), Transport::Local));
        assert!(policy.allows_for(Some("http://[::1]:3000"), Transport::Local));
        assert!(policy.allows_for(Some("http://127.0.0.2:9"), Transport::Local));

        // Only local gets that latitude.
        assert!(!policy.allows_for(Some("http://localhost:1420"), Transport::Tailnet));
        assert!(!policy.allows_for(Some("http://localhost:1420"), Transport::External));
    }

    #[test]
    fn a_non_loopback_origin_is_still_rejected_when_local() {
        let policy = OriginPolicy::build(50051, None, &[]);
        // DNS rebinding presents the attacker's hostname with a local-looking port.
        assert!(!policy.allows_for(Some("http://evil.com:1420"), Transport::Local));
        assert!(!policy.allows_for(Some("http://evil.example"), Transport::Local));
        assert!(!policy.allows_for(Some("null"), Transport::Local));
        assert!(!policy.allows_for(Some("http://10.0.0.9:3000"), Transport::Local));
        assert!(!policy.allows_for(Some("http://localhost.evil.com"), Transport::Local));
    }

    #[test]
    fn an_absent_origin_is_allowed_for_every_transport() {
        let policy = OriginPolicy::build(50051, None, &[]);
        for transport in [Transport::Local, Transport::Tailnet, Transport::External] {
            assert!(policy.allows_for(None, transport));
        }
    }

    #[test]
    fn is_loopback_origin_parses_the_host_not_the_port() {
        assert!(is_loopback_origin("http://localhost:1420"));
        assert!(is_loopback_origin("http://127.0.0.1:50051/api"));
        assert!(is_loopback_origin("http://[::1]:3000"));
        assert!(!is_loopback_origin("http://localhost.evil.com"));
        assert!(!is_loopback_origin("https://host.tail.net.ts.net"));
        assert!(
            !is_loopback_origin("tauri://localhost"),
            "not an http origin"
        );
        assert!(!is_loopback_origin(""));
    }

    #[test]
    fn access_policy_follows_the_tailnet_name_at_runtime() {
        let policy = AccessPolicy::new("127.0.0.1", 50051);
        assert!(!policy.host_policy().allows(Some("mbp.tail123.ts.net")));
        assert!(!policy
            .origin_policy()
            .allows(Some("https://mbp.tail123.ts.net")));

        policy.set_tailnet(Some(TailnetPublish {
            dns_name: "mbp.tail123.ts.net".to_string(),
        }));
        assert!(policy.host_policy().allows(Some("mbp.tail123.ts.net")));
        assert!(policy
            .origin_policy()
            .allows(Some("https://mbp.tail123.ts.net")));

        // Turning remote access off removes the names again.
        policy.set_tailnet(None);
        assert!(!policy.host_policy().allows(Some("mbp.tail123.ts.net")));
        assert!(!policy
            .origin_policy()
            .allows(Some("https://mbp.tail123.ts.net")));
    }

    #[test]
    fn split_list_ignores_blanks() {
        assert_eq!(split_list(None), Vec::<String>::new());
        assert_eq!(
            split_list(Some(" a , ,b ")),
            vec!["a".to_string(), "b".to_string()]
        );
    }
}
