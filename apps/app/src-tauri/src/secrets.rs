//! OS keychain for the secrets the client holds: per-server bearer tokens and
//! the host-bridge pairing token. The web client keeps these in browser
//! storage; the desktop shell has a real keychain, so it uses it.
//!
//! Keys are namespaced strings (`server-token:<id>`, `host-token`) under the
//! single `zem` service, so every client of this machine's keychain shares
//! one namespace with obvious ownership. The web layer builds the keys; this
//! module is the secure map they live in.

use keyring::Entry;

const SERVICE: &str = "zem";

fn entry(key: &str) -> Result<Entry, String> {
    if key.is_empty() || key.len() > 256 {
        return Err("secret key must be 1–256 characters".to_string());
    }
    Entry::new(SERVICE, key).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn secure_put(key: String, value: String) -> Result<(), String> {
    entry(&key)?.set_password(&value).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn secure_get(key: String) -> Result<Option<String>, String> {
    match entry(&key)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub fn secure_delete(key: String) -> Result<(), String> {
    match entry(&key)?.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Exercises the real OS keychain under a test-scoped key; the entry is
    /// removed again whether or not the round trip succeeded.
    #[test]
    fn put_get_delete_round_trip() {
        let key = format!("test-token:{}", std::process::id());
        let result = (|| -> Result<(), String> {
            secure_put(key.clone(), "secret-value".to_string())?;
            assert_eq!(secure_get(key.clone())?, Some("secret-value".to_string()));
            secure_delete(key.clone())?;
            assert_eq!(secure_get(key.clone())?, None);
            Ok(())
        })();

        let _ = secure_delete(key);
        result.expect("keychain round trip");
    }

    #[test]
    fn get_of_a_missing_key_is_none_not_an_error() {
        let key = format!("test-missing:{}", std::process::id());
        assert_eq!(secure_get(key).expect("get"), None);
    }
}
