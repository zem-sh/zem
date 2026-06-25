use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;

type HmacSha256 = Hmac<Sha256>;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbToken {
    pub pane_id: i32,
    pub db_tables: Vec<String>,
    pub db_access: String,
}

#[derive(Debug, Clone)]
pub struct TokenManager {
    secret: Vec<u8>,
}

impl TokenManager {
    pub fn new(secret: &[u8]) -> Self {
        Self {
            secret: secret.to_vec(),
        }
    }

    pub fn generate_secret() -> Vec<u8> {
        use ring::rand::SecureRandom;
        let rng = ring::rand::SystemRandom::new();
        let mut secret = vec![0u8; 32];
        rng.fill(&mut secret).expect("failed to generate random secret");
        secret
    }

    pub fn mint(&self, pane_id: i32, db_tables: Vec<String>, db_access: &str) -> String {
        let token = DbToken {
            pane_id,
            db_tables,
            db_access: db_access.to_string(),
        };
        let payload = serde_json::to_string(&token).expect("failed to serialize token");
        let payload_bytes = payload.as_bytes();

        let mut mac = HmacSha256::new_from_slice(&self.secret)
            .expect("HMAC can take key of any size");
        mac.update(payload_bytes);
        let signature = mac.finalize().into_bytes();

        // Format: base64(payload).base64(signature)
        use base64::Engine;
        let payload_b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(payload_bytes);
        let sig_b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(signature);
        format!("{}.{}", payload_b64, sig_b64)
    }

    pub fn validate(&self, token_str: &str) -> Result<DbToken, String> {
        let parts: Vec<&str> = token_str.splitn(2, '.').collect();
        if parts.len() != 2 {
            return Err("invalid token format".to_string());
        }

        use base64::Engine;
        let payload_bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
            .decode(parts[0])
            .map_err(|e| format!("invalid token payload encoding: {}", e))?;
        let signature = base64::engine::general_purpose::URL_SAFE_NO_PAD
            .decode(parts[1])
            .map_err(|e| format!("invalid token signature encoding: {}", e))?;

        let mut mac = HmacSha256::new_from_slice(&self.secret)
            .expect("HMAC can take key of any size");
        mac.update(&payload_bytes);
        mac.verify_slice(&signature)
            .map_err(|_| "invalid token signature".to_string())?;

        let token: DbToken = serde_json::from_slice(&payload_bytes)
            .map_err(|e| format!("invalid token payload: {}", e))?;
        Ok(token)
    }

    pub fn check_table_access(&self, token: &DbToken, table: &str) -> Result<(), String> {
        if !token.db_tables.iter().any(|t| t == table) {
            return Err(format!("access to table '{}' not permitted", table));
        }
        Ok(())
    }

    pub fn check_write_access(&self, token: &DbToken) -> Result<(), String> {
        if token.db_access == "readonly" || token.db_access == "none" {
            return Err("write access not permitted".to_string());
        }
        Ok(())
    }

    pub fn check_read_access(&self, token: &DbToken) -> Result<(), String> {
        if token.db_access == "none" {
            return Err("read access not permitted".to_string());
        }
        Ok(())
    }
}
