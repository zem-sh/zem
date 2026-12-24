//! `zem connection connect` — reach a server you are not sitting on.
//!
//! Replaces "find the UUID, type it into the client". You point at an address,
//! spend a pairing code, and keep a bearer token in
//! `~/.zem/connections.json`. The token is a secret, so it can be revoked from
//! the server and stealing the file is not the same as owning an identity.

use clap::Args;
use colored::Colorize;
use serde::Deserialize;

use crate::commands::connection::{add_server, connect_url, remove_server, set_focused_connection};

/// `zem connection connect <address>` — pair with a server and store its credential.
#[derive(Args, Clone)]
pub struct ConnectArgs {
    /// Server address: host:port, or a https://…ts.net URL
    pub address: String,

    /// Pairing code. Omit for a server on this machine, which needs none.
    #[arg(long, short = 'c')]
    pub code: Option<String>,

    /// Name to store the connection under
    #[arg(long, short = 'n')]
    pub name: Option<String>,

    /// Focus the new connection immediately
    #[arg(long, short = 'f')]
    pub focus: bool,
}

/// `zem server pair` — mint a pairing code.
#[derive(Args, Clone)]
pub struct PairArgs {
    /// Minutes the code stays redeemable
    #[arg(long, default_value_t = 10)]
    pub ttl: i64,

    /// Label so several outstanding codes can be told apart
    #[arg(long, short = 'N')]
    pub note: Option<String>,

    /// Which connection to name in the printed command
    #[arg(long, short = 's', default_value = "local")]
    pub server: String,

    /// Server data directory, when it is not the default `~/.zem`
    #[arg(long)]
    pub dir: Option<String>,
}

/// `zem server devices` — list or revoke paired devices.
#[derive(Args, Clone)]
pub struct DevicesArgs {
    /// Revoke a device by its id instead of listing
    #[arg(long, short = 'r')]
    pub revoke: Option<String>,

    /// Which connection to ask
    #[arg(long, short = 's', default_value = "local")]
    pub server: String,
}

#[derive(Deserialize)]
struct PairResponse {
    token: String,
    username: String,
    role: String,
}

#[derive(Deserialize)]
struct ApiResponse<T> {
    data: T,
}

pub async fn connect_run(args: ConnectArgs, json: bool) -> anyhow::Result<()> {
    connect(args.address, args.code, args.name, args.focus, json).await
}

pub async fn pair_run(args: PairArgs, json: bool) -> anyhow::Result<()> {
    pair(args.ttl, args.note, args.server, args.dir, json).await
}

pub async fn devices_run(args: DevicesArgs, json: bool) -> anyhow::Result<()> {
    devices(args.revoke, args.server, json).await
}

async fn connect(
    address: String,
    code: Option<String>,
    name: Option<String>,
    focus: bool,
    json: bool,
) -> anyhow::Result<()> {
    let url = connect_url(&address);
    let name = name.unwrap_or_else(|| default_name(&url));

    // A loopback server already knows who it is talking to, so there is nothing
    // to pair — recording the connection is the whole job.
    let local = crate::commands::connection::is_loopback(&url);
    let token = match (&code, local) {
        (Some(code), _) => Some(redeem(&url, code).await?),
        (None, true) => None,
        (None, false) => anyhow::bail!(
            "{url} is not on this machine, so it needs a pairing code. Get one by running \
             `zem server pair` there, then retry with --code <CODE>."
        ),
    };

    // Replace any previous entry for the same name so re-pairing is idempotent.
    let _ = remove_server(&name);
    let stored_address = strip_scheme(&url, local);
    add_server(&name, &stored_address, token.as_deref())?;
    if focus {
        set_focused_connection(&name)?;
    }

    if json {
        println!(
            "{}",
            serde_json::to_string(&serde_json::json!({
                "name": name,
                "address": stored_address,
                "paired": token.is_some(),
                "focused": focus,
            }))?
        );
        return Ok(());
    }

    println!(
        "{} Connected to '{}' ({})",
        "✓".green().bold(),
        name.cyan(),
        url
    );
    match &token {
        Some(_) => println!(
            "  {}",
            "paired with a bearer token — revoke it later with `zem server devices -r <id>`"
                .dimmed()
        ),
        None => println!("  {}", "local server, no credential needed".dimmed()),
    }
    if !focus {
        println!(
            "  {}",
            format!("Run `zem connection focus set {name}` to point the CLI at it.").dimmed()
        );
    }
    Ok(())
}

/// Spend a pairing code for a durable token.
async fn redeem(url: &str, code: &str) -> anyhow::Result<String> {
    let resp = reqwest::Client::new()
        .post(format!("{url}/api/auth/pair"))
        .json(&serde_json::json!({ "code": code, "label": hostname() }))
        .timeout(std::time::Duration::from_secs(15))
        .send()
        .await
        .map_err(|e| anyhow::anyhow!("could not reach {url}: {e}"))?;

    let status = resp.status();
    let body: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| anyhow::anyhow!("{url} returned a response that was not JSON: {e}"))?;

    if !status.is_success() {
        let message = body
            .as_str()
            .or_else(|| body["error"].as_str())
            .unwrap_or("rejected");
        anyhow::bail!("pairing failed ({status}): {message}");
    }

    let parsed: ApiResponse<PairResponse> = serde_json::from_value(body)
        .map_err(|e| anyhow::anyhow!("unexpected pairing response: {e}"))?;
    tracing::info!("paired as {} ({})", parsed.data.username, parsed.data.role);
    Ok(parsed.data.token)
}

/// Mint a pairing code by writing to the server's database directly.
///
/// Deliberately not an HTTP call. The code is the root of trust for every other
/// device, so it has to be obtainable in the situation where HTTP is the problem:
/// a server bound only to a LAN or wildcard address, where this machine is not
/// loopback and therefore has no ambient identity yet. Same approach as
/// headless `--host 0.0.0.0` install, where this machine is not loopback and so
/// has no ambient identity to use.
async fn pair(
    ttl: i64,
    note: Option<String>,
    server: String,
    dir: Option<String>,
    json: bool,
) -> anyhow::Result<()> {
    let data_dir = crate::commands::get_data_dir(dir.as_deref());
    let db = crate::db::open_database(&data_dir.join(crate::constant::paths::DATABASE_FILE))
        .await
        .map_err(|e| anyhow::anyhow!("could not open {}: {e}", data_dir.display()))?;

    // Mint as the owner: the code hands out the owner's identity, so this command
    // is only meaningful on the machine that owns the server.
    let owner = db
        .owner_user()
        .await?
        .ok_or_else(|| anyhow::anyhow!("server has no owner identity yet — start it once"))?;

    let (code, info) = db
        .create_pairing_code(
            &owner.uuid,
            &owner.username,
            note.as_deref().unwrap_or(""),
            Some(ttl),
        )
        .await?;

    // The address a client should pair against, if one is configured.
    let address = crate::commands::connection::get_server_by_name(&server)
        .map(|entry| connect_url(&entry.address));

    if json {
        println!(
            "{}",
            serde_json::to_string(&serde_json::json!({
                "code": code,
                "id": info.id,
                "expires_at": info.expires_at,
                "address": address,
            }))?
        );
        return Ok(());
    }

    println!("{} Pairing code", "✓".green().bold());
    println!("  Code:    {}", code.white().bold());
    println!("  Valid:   {} minutes (until {})", ttl, info.expires_at);
    println!("  Single use. On the other machine:");
    match &address {
        Some(url) => println!(
            "    {}",
            format!("zem connection connect {url} --code {code}").white()
        ),
        None => println!(
            "    {}",
            format!("zem connection connect <server-address> --code {code}").white()
        ),
    }
    Ok(())
}

async fn devices(revoke: Option<String>, server: String, json: bool) -> anyhow::Result<()> {
    let (client, url) = crate::resolver::api_client(&server)?;

    if let Some(id) = revoke {
        // Revoking the token you are authenticating with does succeed, and then
        // nothing else in this command can run. Worth saying so up front.
        if let Some(current) = crate::resolver::token(&server)? {
            let listing = match client.get(format!("{url}/api/admin/tokens")).send().await {
                Ok(resp) => resp.json::<serde_json::Value>().await.ok(),
                Err(_) => None,
            };
            if uses_current_token(&listing, &id, &current) {
                eprintln!(
                    "{} this revokes the credential you are using right now; the command\n   \
                     will succeed and then lose access.",
                    "!".yellow().bold()
                );
            }
        }
        let resp = client
            .delete(format!("{url}/api/admin/tokens/{id}"))
            .send()
            .await?;
        if !resp.status().is_success() {
            anyhow::bail!("could not revoke device {id}: {}", resp.status());
        }
        if json {
            println!(
                "{}",
                serde_json::to_string(&serde_json::json!({"revoked": id}))?
            );
        } else {
            println!("{} Revoked device {}", "✓".green().bold(), id.cyan());
        }
        return Ok(());
    }

    let resp = client.get(format!("{url}/api/admin/tokens")).send().await?;
    if !resp.status().is_success() {
        anyhow::bail!("could not list devices: {}", resp.status());
    }
    let body: serde_json::Value = resp.json().await?;
    let items = body["data"]["items"]
        .as_array()
        .cloned()
        .unwrap_or_default();

    if json {
        println!("{}", serde_json::to_string(&items)?);
        return Ok(());
    }
    if items.is_empty() {
        println!("{}", "No paired devices.".dimmed());
        return Ok(());
    }

    let mut rows: Vec<Vec<String>> = Vec::new();
    for item in &items {
        let revoked = item["revoked_at"].as_str().is_some();
        rows.push(vec![
            item["id"].as_str().unwrap_or("").chars().take(8).collect(),
            item["label"].as_str().unwrap_or("").to_string(),
            item["username"].as_str().unwrap_or("?").to_string(),
            item["hint"].as_str().unwrap_or("").to_string(),
            if revoked {
                "revoked".red().to_string()
            } else {
                item["last_used_at"]
                    .as_str()
                    .unwrap_or("never used")
                    .to_string()
            },
        ]);
    }

    let mut table =
        crate::table::DockerTable::new(vec!["ID", "LABEL", "USER", "TOKEN", "LAST USED"]);
    for row in rows {
        table.add_row(row);
    }
    table.print();
    Ok(())
}

/// Whether the device being revoked is the one carrying this request.
///
/// The server stores only a digest, so the comparison uses the visible hint: two
/// secrets sharing a prefix are the same secret for this purpose.
fn uses_current_token(listing: &Option<serde_json::Value>, id: &str, current: &str) -> bool {
    let Some(items) = listing
        .as_ref()
        .and_then(|body| body["data"]["items"].as_array())
    else {
        return false;
    };
    let Some(entry) = items.iter().find(|t| t["id"].as_str() == Some(id)) else {
        return false;
    };
    match entry["hint"].as_str() {
        Some(hint) => current.starts_with(hint.trim_end_matches('\u{2026}')),
        None => false,
    }
}

/// `connections.json` keeps the CLI's `host:port` form for loopback and the full
/// URL elsewhere, so a ts.net address keeps its https scheme.
fn strip_scheme(url: &str, local: bool) -> String {
    if !local {
        return url.to_string();
    }
    url.trim_start_matches("http://")
        .trim_start_matches("https://")
        .to_string()
}

/// Derive a connection name from a URL: the tailnet device label where there is
/// one (`mbp.tail1234.ts.net` → `mbp`), otherwise the host without its port.
fn default_name(url: &str) -> String {
    let authority = url
        .trim_start_matches("http://")
        .trim_start_matches("https://")
        .split('/')
        .next()
        .unwrap_or("server");
    let authority = authority
        .rsplit_once('@')
        .map(|(_, h)| h)
        .unwrap_or(authority);
    let host = strip_port(authority);

    if let Some(device) = host.strip_suffix(".ts.net") {
        if let Some(label) = device.split_once('.').map(|(label, _)| label) {
            if !label.is_empty() {
                return label.to_string();
            }
        }
    }

    if host.is_empty() {
        "server".to_string()
    } else {
        host
    }
}

/// `127.0.0.1:50051` → `127.0.0.1`, `[::1]:50051` → `::1`, `::1` → `::1`.
fn strip_port(authority: &str) -> String {
    if let Some(literal) = authority.strip_prefix('[') {
        return literal.split(']').next().unwrap_or(literal).to_string();
    }
    // Only treat a colon as a port separator when there is exactly one; an
    // unbracketed IPv6 literal has several and carries no port.
    match authority.matches(':').count() {
        1 => authority.split(':').next().unwrap_or("").to_string(),
        _ => authority.to_string(),
    }
}

fn hostname() -> String {
    std::env::var("HOSTNAME")
        .ok()
        .or_else(|| {
            std::process::Command::new("hostname")
                .output()
                .ok()
                .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        })
        .filter(|h| !h.is_empty())
        .unwrap_or_else(|| "unknown host".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_name_prefers_the_first_label() {
        assert_eq!(default_name("https://mbp.tail1234.ts.net"), "mbp");
        assert_eq!(default_name("http://127.0.0.1:50051"), "127.0.0.1");
        assert_eq!(default_name("https://server.tailnet.ts.net/"), "server");
    }

    #[test]
    fn strip_port_handles_v4_bracketed_v6_and_bare_hosts() {
        assert_eq!(strip_port("127.0.0.1:50051"), "127.0.0.1");
        assert_eq!(strip_port("[::1]:50051"), "::1");
        assert_eq!(strip_port("::1"), "::1");
        assert_eq!(strip_port("mbp.tail1234.ts.net"), "mbp.tail1234.ts.net");
        assert_eq!(strip_port("localhost"), "localhost");
    }

    #[test]
    fn loopback_addresses_are_stored_without_a_scheme() {
        assert_eq!(
            strip_scheme("http://127.0.0.1:50051", true),
            "127.0.0.1:50051"
        );
        // A tailnet address must keep https or the certificate is unusable.
        assert_eq!(
            strip_scheme("https://mbp.tail1234.ts.net", false),
            "https://mbp.tail1234.ts.net"
        );
    }
}
