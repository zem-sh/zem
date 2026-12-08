//! `~/.zem/connections.json` — the server list, and which one is focused.
//!
//! One file, shared with the CLI: it holds the address book *and* the pointer
//! to the server that is in use. `focused` is a name, and the CLI already
//! treats it as the default target for every command that reaches a server, so
//! a browser switching servers moves what `zem` talks to and `zem focus set`
//! moves the browser. There is no second file and no private state.
//!
//! The CLI owns the schema: an object whose `servers`, when present, is an
//! array of objects with string `name` and `address`. A write that does not
//! match is refused rather than normalised, so a client can never leave the CLI
//! with a file it cannot read. This host edits entries one at a time and leaves
//! every other field alone, so anything the CLI adds later survives — and
//! because the CLI rewrites the file from its own struct, this host adds no keys
//! of its own: they would be erased on the CLI's next write.

use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::home;

/// Directory under `$HOME` holding the server's data.
pub const DATA_DIR: &str = ".zem";
/// The server list inside [`DATA_DIR`].
pub const CONNECTIONS_FILE: &str = "connections.json";
/// The name the CLI points at when `focused` is not set.
pub const DEFAULT_FOCUSED: &str = "local";

/// `~/.zem`.
pub fn data_dir() -> PathBuf {
    home().join(DATA_DIR)
}

/// `~/.zem/connections.json`.
pub fn connections_path() -> PathBuf {
    data_dir().join(CONNECTIONS_FILE)
}

/// One entry of the shared server list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Connection {
    pub name: String,
    pub address: String,
}

/// Read the server list. `Ok(None)` means no file has been written yet, which
/// is the normal state on a machine that has never run a server.
pub fn read(path: &Path) -> Result<Option<String>, String> {
    match std::fs::read_to_string(path) {
        Ok(contents) => Ok(Some(contents)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

/// Replace the server list after checking it against the CLI's schema. The
/// write is atomic: a reader never sees a half-written file.
pub fn write(path: &Path, data: &str) -> Result<(), String> {
    let value: serde_json::Value =
        serde_json::from_str(data).map_err(|e| format!("not valid JSON: {e}"))?;
    validate(&value)?;
    write_atomic(path, data.as_bytes())
}

/// The list in file order. A missing file is an empty list; a file this host
/// cannot read is an error rather than a silently empty list.
///
/// Addresses come back as absolute URLs: the file keeps the CLI's `host:port`
/// spelling, which a client cannot fetch with.
pub fn list(path: &Path) -> Result<Vec<Connection>, String> {
    let value = load(path)?;
    let Some(servers) = value.get("servers").and_then(|servers| servers.as_array()) else {
        return Ok(Vec::new());
    };
    Ok(servers
        .iter()
        .filter_map(|entry| {
            Some(Connection {
                name: entry.get("name")?.as_str()?.to_string(),
                address: absolute_url(entry.get("address")?.as_str()?),
            })
        })
        .collect())
}

/// An address as an absolute URL.
///
/// `connections.json` stores `host:port` for a server on this machine — the
/// CLI's form — while a client needs a scheme to fetch with, and a bare
/// `ts.net` name already implies https or the tailnet certificate is useless.
/// This is the rule `zem`'s own `connect_url` applies, so both read one file.
pub fn absolute_url(address: &str) -> String {
    let address = address.trim();
    if address.starts_with("http://") || address.starts_with("https://") {
        return address.trim_end_matches('/').to_string();
    }
    let scheme = if address.ends_with(".ts.net") { "https" } else { "http" };
    format!("{scheme}://{address}")
}

/// Add an entry, or replace the one with the same address. Every other field in
/// the file is left exactly as it was.
pub fn upsert(path: &Path, connection: &Connection) -> Result<(), String> {
    let mut value = load(path)?;
    if !value.is_object() {
        return Err("connections must be a JSON object".to_string());
    }
    let servers = value
        .as_object_mut()
        .and_then(|object| {
            object
                .entry("servers")
                .or_insert_with(|| serde_json::json!([]))
                .as_array_mut()
        })
        .ok_or_else(|| "servers must be an array".to_string())?;

    let entry = serde_json::json!({
        "name": connection.name,
        "address": connection.address,
    });
    let wanted = absolute_url(&connection.address);
    match servers.iter_mut().find(|existing| {
        existing
            .get("address")
            .and_then(|address| address.as_str())
            .is_some_and(|address| absolute_url(address) == wanted)
    }) {
        // The same server, however it is spelled: the file keeps the spelling
        // it had — the CLI's — and only the name changes.
        Some(existing) => {
            if let Some(object) = existing.as_object_mut() {
                object.insert("name".to_string(), serde_json::json!(connection.name));
            }
        }
        None => servers.push(entry),
    }
    store(path, &value)
}

/// Remove the entry with this address. `Ok(false)` when it was not there.
pub fn remove(path: &Path, address: &str) -> Result<bool, String> {
    let mut value = load(path)?;
    let Some(servers) = value
        .get_mut("servers")
        .and_then(|servers| servers.as_array_mut())
    else {
        return Ok(false);
    };
    let wanted = absolute_url(address);
    let before = servers.len();
    servers.retain(|entry| {
        entry
            .get("address")
            .and_then(|address| address.as_str())
            .is_none_or(|existing| absolute_url(existing) != wanted)
    });
    if servers.len() == before {
        return Ok(false);
    }
    store(path, &value)?;
    Ok(true)
}

/// The focused connection's name, exactly as the file spells it. `None` when
/// `focused` is absent or null — which the CLI reads as [`DEFAULT_FOCUSED`].
pub fn read_focused(path: &Path) -> Result<Option<String>, String> {
    let value = load(path)?;
    Ok(value
        .get("focused")
        .and_then(|focused| focused.as_str())
        .map(str::to_string))
}

/// Focus a connection by name, or focus nothing. Every other field in the file
/// is left as it was.
pub fn write_focused(path: &Path, name: Option<&str>) -> Result<(), String> {
    let mut value = load(path)?;
    let Some(object) = value.as_object_mut() else {
        return Err("connections must be a JSON object".to_string());
    };
    match name {
        Some(name) => {
            object.insert("focused".to_string(), serde_json::json!(name));
        }
        None => {
            object.remove("focused");
        }
    }
    store(path, &value)
}

/// The address this host is connected to: the focused connection's, or `None`
/// when nothing in the list carries that name.
pub fn active_address(path: &Path) -> Result<Option<String>, String> {
    let focused = read_focused(path)?.unwrap_or_else(|| DEFAULT_FOCUSED.to_string());
    Ok(list(path)?
        .into_iter()
        .find(|server| server.name == focused)
        .map(|server| server.address))
}

/// The name of the connection with this address, whatever spelling the file
/// uses for it.
pub fn name_for_address(path: &Path, address: &str) -> Result<Option<String>, String> {
    let wanted = absolute_url(address);
    Ok(list(path)?
        .into_iter()
        .find(|server| server.address == wanted)
        .map(|server| server.name))
}

/// Whether this machine has no address book yet.
///
/// The file existing is what stops the host from inventing one: a machine whose
/// book is empty has still been given one, and the CLI's own `focused` decides
/// what it points at.
pub fn is_virgin(path: &Path) -> bool {
    !path.exists()
}

// ─── Internals ────────────────────────────────────────────────────────────

fn validate(value: &serde_json::Value) -> Result<(), String> {
    if !value.is_object() {
        return Err("connections must be a JSON object".to_string());
    }
    if let Some(servers) = value.get("servers") {
        let Some(servers) = servers.as_array() else {
            return Err("servers must be an array".to_string());
        };
        for entry in servers {
            if !entry.is_object()
                || entry.get("name").and_then(|v| v.as_str()).is_none()
                || entry.get("address").and_then(|v| v.as_str()).is_none()
            {
                return Err("every server needs a string name and address".to_string());
            }
        }
    }
    Ok(())
}

/// The file as JSON. A missing or empty file is an empty object.
fn load(path: &Path) -> Result<serde_json::Value, String> {
    match read(path)? {
        None => Ok(serde_json::json!({})),
        Some(contents) if contents.trim().is_empty() => Ok(serde_json::json!({})),
        Some(contents) => {
            serde_json::from_str(&contents).map_err(|e| format!("not valid JSON: {e}"))
        }
    }
}

/// Validate and write a document this host edited.
fn store(path: &Path, value: &serde_json::Value) -> Result<(), String> {
    validate(value)?;
    let data = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    write_atomic(path, data.as_bytes())
}

fn write_atomic(path: &Path, data: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, data).map_err(|e| e.to_string())?;
    std::fs::rename(&temp, path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "zem-web-connections-{label}-{}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).expect("scratch dir");
        dir.join("connections.json")
    }

    #[test]
    fn an_address_is_read_as_an_absolute_url() {
        // The CLI's spelling for a server on this machine.
        assert_eq!(absolute_url("127.0.0.1:50051"), "http://127.0.0.1:50051");
        assert_eq!(absolute_url("localhost:50051"), "http://localhost:50051");
        // A bare tailnet name already means https.
        assert_eq!(
            absolute_url("host.tailnet.ts.net"),
            "https://host.tailnet.ts.net"
        );
        // An address that already carries a scheme is left alone.
        assert_eq!(absolute_url("http://127.0.0.1:50051"), "http://127.0.0.1:50051");
        assert_eq!(absolute_url("https://host.ts.net/"), "https://host.ts.net");
    }

    #[test]
    fn the_cli_spelling_and_the_absolute_one_are_the_same_server() {
        let path = scratch("spelling");
        write(
            &path,
            r#"{"servers":[{"name":"local","address":"127.0.0.1:50051"}]}"#,
        )
        .expect("write");

        // A client is handed a URL it can fetch with, and post back.
        let listed = list(&path).expect("list");
        assert_eq!(listed[0].address, "http://127.0.0.1:50051");

        // Re-adding it under the absolute spelling renames the entry rather than
        // adding a second one, and leaves the CLI's spelling in the file.
        upsert(
            &path,
            &Connection {
                name: "renamed".to_string(),
                address: "http://127.0.0.1:50051".to_string(),
            },
        )
        .expect("upsert");
        let value = load(&path).expect("load");
        let servers = value["servers"].as_array().expect("array");
        assert_eq!(servers.len(), 1);
        assert_eq!(servers[0]["name"], "renamed");
        assert_eq!(servers[0]["address"], "127.0.0.1:50051");

        // Removing it by the absolute spelling removes the CLI's entry.
        assert!(remove(&path, "http://127.0.0.1:50051").expect("remove"));
        assert!(list(&path).expect("list").is_empty());
    }

    #[test]
    fn the_focused_connection_decides_which_server_is_in_use() {
        let path = scratch("focused");
        write(
            &path,
            r#"{"servers":[{"name":"local","address":"127.0.0.1:50051"},{"name":"staging","address":"host.ts.net"}]}"#,
        )
        .expect("write");

        // The CLI's default when nothing is focused is `local`.
        assert_eq!(read_focused(&path).expect("read"), None);
        assert_eq!(
            active_address(&path).expect("active").as_deref(),
            Some("http://127.0.0.1:50051")
        );

        // Focusing another one moves the pointer — and the CLI with it.
        write_focused(&path, Some("staging")).expect("focus");
        assert_eq!(read_focused(&path).expect("read").as_deref(), Some("staging"));
        assert_eq!(
            active_address(&path).expect("active").as_deref(),
            Some("https://host.ts.net")
        );

        // A name that is not in the list points at nothing.
        write_focused(&path, Some("gone")).expect("focus");
        assert_eq!(active_address(&path).expect("active"), None);

        // Focusing nothing is the same as never having focused.
        write_focused(&path, None).expect("clear");
        assert_eq!(read_focused(&path).expect("read"), None);
        assert_eq!(
            active_address(&path).expect("active").as_deref(),
            Some("http://127.0.0.1:50051")
        );
    }

    #[test]
    fn focusing_leaves_every_other_field_alone() {
        let path = scratch("focus-preserve");
        write(
            &path,
            r#"{"servers":[{"name":"local","address":"127.0.0.1:50051","workspace_id":7}],"something_new":true}"#,
        )
        .expect("write");

        write_focused(&path, Some("local")).expect("focus");
        let value = load(&path).expect("load");
        assert_eq!(value["focused"], "local");
        assert_eq!(value["servers"][0]["workspace_id"], 7);
        assert_eq!(value["something_new"], true);
    }

    #[test]
    fn a_connection_can_be_found_by_either_spelling_of_its_address() {
        let path = scratch("by-address");
        write(
            &path,
            r#"{"servers":[{"name":"my box","address":"127.0.0.1:50051"}]}"#,
        )
        .expect("write");

        assert_eq!(
            name_for_address(&path, "http://127.0.0.1:50051")
                .expect("name")
                .as_deref(),
            Some("my box")
        );
        assert_eq!(
            name_for_address(&path, "127.0.0.1:50051")
                .expect("name")
                .as_deref(),
            Some("my box")
        );
        assert_eq!(
            name_for_address(&path, "http://127.0.0.1:50061").expect("name"),
            None
        );
    }

    #[test]
    fn a_machine_with_no_address_book_is_virgin() {
        let path = scratch("virgin");
        assert!(is_virgin(&path));

        write(&path, r#"{"servers":[]}"#).expect("write");
        assert!(!is_virgin(&path));
    }
}
