//! The bearer tokens this host holds for the servers it is paired with.
//!
//! The browser never sees one: it talks to this host, and this host talks to the
//! server with the credential it was paired with. Keys live under the same `zem`
//! service and `server-token:<address>` shape the desktop shell uses, so both
//! surfaces share one keychain namespace with obvious ownership.

use keyring::Entry;

/// Where this host keeps the tokens it was paired with.
///
/// Behind a seam because a keychain is a machine service: a box without one (a
/// container, a CI runner) cannot answer at all, and a test must not write to
/// the real one.
pub trait TokenStore: Send + Sync + std::fmt::Debug {
    /// The token for `address`, or `None` when this host was never paired with
    /// it. A server on this machine needs none: it recognises the connection by
    /// its socket.
    fn get(&self, address: &str) -> Result<Option<String>, String>;

    /// Store (or replace) the token for `address`.
    fn put(&self, address: &str, token: &str) -> Result<(), String>;

    /// Forget the token for `address`. A missing entry is not an error.
    fn delete(&self, address: &str) -> Result<(), String>;
}

/// The OS keychain.
#[derive(Debug, Clone, Copy, Default)]
pub struct Keychain;

const SERVICE: &str = "zem";
const TOKEN_PREFIX: &str = "server-token:";

/// The keychain key for one server's bearer token.
pub fn token_key(address: &str) -> String {
    format!("{TOKEN_PREFIX}{address}")
}

fn entry(key: &str) -> Result<Entry, String> {
    if key.is_empty() || key.len() > 256 {
        return Err("secret key must be 1–256 characters".to_string());
    }
    Entry::new(SERVICE, key).map_err(|e| e.to_string())
}

impl TokenStore for Keychain {
    fn get(&self, address: &str) -> Result<Option<String>, String> {
        match entry(&token_key(address))?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    fn put(&self, address: &str, token: &str) -> Result<(), String> {
        entry(&token_key(address))?
            .set_password(token)
            .map_err(|e| e.to_string())
    }

    fn delete(&self, address: &str) -> Result<(), String> {
        match entry(&token_key(address))?.delete_credential() {
            Ok(()) => Ok(()),
            Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_token_key_is_namespaced_by_address() {
        assert_eq!(
            token_key("http://127.0.0.1:50051"),
            "server-token:http://127.0.0.1:50051"
        );
    }

    /// A test-scoped address, so a run can never touch a real server's token.
    fn scratch_address(label: &str) -> String {
        format!("http://keychain-test.invalid/{label}/{}", std::process::id())
    }

    /// Ignored by default: it writes to this machine's keychain, which a headless
    /// box has no way to answer. Run it with `cargo test -p zem-web -- --ignored`.
    #[test]
    #[ignore = "needs this machine's keychain"]
    fn put_get_delete_round_trip() {
        let address = scratch_address("round-trip");
        let result = (|| -> Result<(), String> {
            Keychain.put(&address, "secret-value")?;
            assert_eq!(Keychain.get(&address)?, Some("secret-value".to_string()));
            Keychain.delete(&address)?;
            assert_eq!(Keychain.get(&address)?, None);
            Ok(())
        })();

        let _ = Keychain.delete(&address);
        result.expect("keychain round trip");
    }

    #[test]
    #[ignore = "needs this machine's keychain"]
    fn get_of_a_missing_token_is_none_not_an_error() {
        let address = scratch_address("missing");
        let _ = Keychain.delete(&address);
        assert_eq!(Keychain.get(&address).expect("get"), None);
    }
}
