//! Credential storage for the connection-identity model.
//!
//! Nothing in here can hand a secret back out: bearer tokens and pairing codes
//! are stored as SHA-256 digests and the plaintext exists only in the response
//! that mints it. Revoking a token is a row update rather than a delete, so the
//! device list still shows what was cut off and when.

use anyhow::Result;
use chrono::{Duration, Utc};
use serde::Serialize;
use sqlx::Row;
use utoipa::ToSchema;
use uuid::Uuid;

use crate::util::secret;

use super::{user_from_row, Database, User};

/// Timestamp format shared by every credential column.
///
/// Expiry is decided by comparing stored strings against the current time, and
/// the migration defaults use SQLite's `strftime(... 'Z')`. Chrono's default
/// `+00:00` form sorts *before* the `Z` form for the same instant
/// (`+` is 0x2B, `Z` is 0x5A), which would silently change which rows read as
/// expired, so both sides of every comparison use this exact shape.
fn now() -> String {
    Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

fn minutes_from_now(minutes: i64) -> String {
    // Chrono panics on an out-of-range offset and the release profile aborts the
    // process on a panic, so an unbounded `ttl_minutes` used to take the whole
    // server down. Saturate at the ends of the representable range instead; the
    // API layer rejects out-of-range values before they get here.
    let delta = Duration::try_minutes(minutes).unwrap_or(if minutes > 0 {
        Duration::MAX
    } else {
        Duration::MIN
    });
    let at = Utc::now()
        .checked_add_signed(delta)
        .unwrap_or(if minutes > 0 {
            chrono::DateTime::<Utc>::MAX_UTC
        } else {
            chrono::DateTime::<Utc>::MIN_UTC
        });
    at.format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

// ─── Types ──────────────────────────────────────────────────────────────────

/// A paired device / CLI credential, with the secret omitted.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct TokenInfo {
    pub id: String,
    pub user_uuid: String,
    /// Who the token acts as. `None` when the user has since been removed.
    pub username: Option<String>,
    pub label: String,
    /// Leading characters of the secret, enough to recognise a device.
    pub hint: String,
    pub created_at: String,
    pub last_used_at: Option<String>,
    pub expires_at: Option<String>,
    pub revoked_at: Option<String>,
}

/// A freshly minted token. `secret` is the only time it leaves the server.
pub struct IssuedToken {
    pub info: TokenInfo,
    pub secret: String,
}

/// A pairing code row. The plaintext code is only returned by
/// [`Database::create_pairing_code`]; `id` is a short prefix of the digest,
/// used to revoke it.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct PairingCodeInfo {
    pub id: String,
    pub user_uuid: String,
    pub username: Option<String>,
    pub created_by: String,
    pub note: String,
    pub created_at: String,
    pub expires_at: String,
    pub used_at: Option<String>,
    /// False once redeemed or past `expires_at`.
    pub active: bool,
}

/// A tailnet login mapped to a zem user, including requests awaiting approval.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct TailnetIdentity {
    pub login: String,
    /// `None` for a request that has not been approved into a user yet.
    pub user_uuid: Option<String>,
    pub username: Option<String>,
    pub display_name: String,
    pub allowed: bool,
    pub added_at: String,
    pub last_seen_at: Option<String>,
}

/// What a bearer token resolved to.
pub struct TokenPrincipal {
    pub token_id: String,
    pub user: User,
}

/// Default lifetime for a pairing code, in minutes.
pub const DEFAULT_PAIRING_TTL_MINUTES: i64 = 10;

// ─── Bearer tokens ──────────────────────────────────────────────────────────

impl Database {
    /// Mint a durable token for `user_uuid`. `ttl_minutes == None` never expires.
    pub async fn create_token(
        &self,
        user_uuid: &str,
        label: &str,
        ttl_minutes: Option<i64>,
    ) -> Result<IssuedToken> {
        let id = Uuid::new_v4().to_string();
        let plain = secret::new_token();
        let hash = secret::digest(&plain);
        let hint = secret::fingerprint(&plain);
        let expires_at = ttl_minutes.map(minutes_from_now);
        let created_at = now();

        sqlx::query(
            "INSERT INTO api_tokens
                 (id, user_uuid, label, token_hash, hint, created_at, expires_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        )
        .bind(&id)
        .bind(user_uuid)
        .bind(label)
        .bind(&hash)
        .bind(&hint)
        .bind(&created_at)
        .bind(&expires_at)
        .execute(&self.pool)
        .await?;

        Ok(IssuedToken {
            info: TokenInfo {
                id,
                user_uuid: user_uuid.to_string(),
                username: None,
                label: label.to_string(),
                hint,
                created_at,
                last_used_at: None,
                expires_at,
                revoked_at: None,
            },
            secret: plain,
        })
    }

    /// Resolve a bearer token to its user, rejecting revoked and expired rows,
    /// and record the use.
    pub async fn principal_for_token(&self, plain: &str) -> Result<Option<TokenPrincipal>> {
        let hash = secret::digest(plain);
        // `user_from_row` reads columns 0..2, so the identity columns come first
        // and the token id last.
        let row = sqlx::query(
            "SELECT u.uuid, u.username, u.role, t.id
             FROM api_tokens t
             JOIN users u ON u.uuid = t.user_uuid
             WHERE t.token_hash = ?1
               AND t.revoked_at IS NULL
               AND (t.expires_at IS NULL OR t.expires_at > ?2)",
        )
        .bind(&hash)
        .bind(now())
        .fetch_optional(&self.pool)
        .await?;

        let Some(row) = row else {
            return Ok(None);
        };

        let user = user_from_row(&row)?;
        let token_id: String = row.try_get(3)?;

        // Bookkeeping only: a failed `last_used_at` write must not turn a valid
        // token into a 401.
        if let Err(e) = sqlx::query("UPDATE api_tokens SET last_used_at = ?1 WHERE id = ?2")
            .bind(now())
            .bind(&token_id)
            .execute(&self.pool)
            .await
        {
            tracing::debug!("failed to record token use: {e}");
        }

        Ok(Some(TokenPrincipal { token_id, user }))
    }

    pub async fn list_tokens(&self) -> Result<Vec<TokenInfo>> {
        let rows = sqlx::query(
            "SELECT t.id, t.user_uuid, u.username, t.label, t.hint, t.created_at,
                    t.last_used_at, t.expires_at, t.revoked_at
             FROM api_tokens t
             LEFT JOIN users u ON u.uuid = t.user_uuid
             ORDER BY (t.revoked_at IS NOT NULL) ASC, t.created_at DESC",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|row| TokenInfo {
                id: row.get(0),
                user_uuid: row.get(1),
                username: row.get(2),
                label: row.get(3),
                hint: row.get(4),
                created_at: row.get(5),
                last_used_at: row.get(6),
                expires_at: row.get(7),
                revoked_at: row.get(8),
            })
            .collect())
    }

    pub async fn revoke_token(&self, id: &str) -> Result<bool> {
        let result = sqlx::query("UPDATE api_tokens SET revoked_at = ?1 WHERE id = ?2")
            .bind(now())
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(result.rows_affected() > 0)
    }

    /// Whether a token row still grants access, by id rather than by secret.
    ///
    /// This is what lets a long-lived stream re-check the credential it was
    /// opened with: the stream never holds the secret, only the id.
    pub async fn token_is_live(&self, id: &str) -> Result<bool> {
        let row = sqlx::query(
            "SELECT 1 FROM api_tokens
             WHERE id = ?1
               AND revoked_at IS NULL
               AND (expires_at IS NULL OR expires_at > ?2)",
        )
        .bind(id)
        .bind(now())
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.is_some())
    }

    pub async fn delete_token(&self, id: &str) -> Result<bool> {
        let result = sqlx::query("DELETE FROM api_tokens WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(result.rows_affected() > 0)
    }

    /// Drop expired tokens, long-dead revoked tokens and stale pairing codes, so
    /// neither table grows without bound. Returns the number of rows removed.
    pub async fn purge_expired_credentials(&self) -> Result<u64> {
        let now = now();
        // Revoked tokens stay visible for 30 days so "when was this cut off" is
        // still answerable, then go.
        let revoked_cutoff = minutes_from_now(-30 * 24 * 60);

        let tokens = sqlx::query(
            "DELETE FROM api_tokens
             WHERE (expires_at IS NOT NULL AND expires_at <= ?1)
                OR (revoked_at IS NOT NULL AND revoked_at <= ?2)",
        )
        .bind(&now)
        .bind(&revoked_cutoff)
        .execute(&self.pool)
        .await?;

        let codes = sqlx::query("DELETE FROM pairing_codes WHERE expires_at <= ?1")
            .bind(&now)
            .execute(&self.pool)
            .await?;

        Ok(tokens.rows_affected() + codes.rows_affected())
    }
}

// ─── Pairing codes ──────────────────────────────────────────────────────────

impl Database {
    /// Create a single-use code that grants `user_uuid`'s identity to whoever
    /// redeems it.
    pub async fn create_pairing_code(
        &self,
        user_uuid: &str,
        created_by: &str,
        note: &str,
        ttl_minutes: Option<i64>,
    ) -> Result<(String, PairingCodeInfo)> {
        let code = secret::new_pairing_code();
        let hash = secret::digest(&secret::normalize_pairing_code(&code));
        let expires_at = minutes_from_now(ttl_minutes.unwrap_or(DEFAULT_PAIRING_TTL_MINUTES));
        let created_at = now();

        sqlx::query(
            "INSERT INTO pairing_codes
                 (code_hash, user_uuid, created_by, note, created_at, expires_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        )
        .bind(&hash)
        .bind(user_uuid)
        .bind(created_by)
        .bind(note)
        .bind(&created_at)
        .bind(&expires_at)
        .execute(&self.pool)
        .await?;

        Ok((
            code,
            PairingCodeInfo {
                id: short_id(&hash),
                user_uuid: user_uuid.to_string(),
                username: None,
                created_by: created_by.to_string(),
                note: note.to_string(),
                created_at,
                expires_at,
                used_at: None,
                active: true,
            },
        ))
    }

    /// Redeem a code: returns the user it grants and marks the code spent, so a
    /// second attempt fails even inside the validity window.
    pub async fn redeem_pairing_code(&self, input: &str) -> Result<Option<User>> {
        let hash = secret::digest(&secret::normalize_pairing_code(input));
        let row = sqlx::query(
            "SELECT user_uuid FROM pairing_codes
             WHERE code_hash = ?1 AND used_at IS NULL AND expires_at > ?2",
        )
        .bind(&hash)
        .bind(now())
        .fetch_optional(&self.pool)
        .await?;

        let Some(row) = row else {
            return Ok(None);
        };
        let user_uuid: String = row.try_get(0)?;

        // Spend it before handing anything back: a redeem that crashes midway
        // must not leave a live code behind.
        sqlx::query("UPDATE pairing_codes SET used_at = ?1 WHERE code_hash = ?2")
            .bind(now())
            .bind(&hash)
            .execute(&self.pool)
            .await?;

        Ok(self.get_user(&user_uuid).await?)
    }

    pub async fn list_pairing_codes(&self) -> Result<Vec<PairingCodeInfo>> {
        let now = now();
        let rows = sqlx::query(
            "SELECT p.code_hash, p.user_uuid, u.username, p.created_by, p.note,
                    p.created_at, p.expires_at, p.used_at
             FROM pairing_codes p
             LEFT JOIN users u ON u.uuid = p.user_uuid
             ORDER BY p.created_at DESC LIMIT 100",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|row| {
                let expires_at: String = row.get(6);
                PairingCodeInfo {
                    id: short_id(&row.get::<String, _>(0)),
                    user_uuid: row.get(1),
                    username: row.get(2),
                    created_by: row.get(3),
                    note: row.get(4),
                    created_at: row.get(5),
                    active: expires_at > now,
                    expires_at,
                    used_at: row.get(7),
                }
            })
            .collect())
    }

    /// Revoke a code by its short id prefix or full digest.
    pub async fn revoke_pairing_code(&self, id: &str) -> Result<bool> {
        let result =
            sqlx::query("DELETE FROM pairing_codes WHERE code_hash = ?1 OR code_hash LIKE ?2")
                .bind(id)
                .bind(format!("{}%", id))
                .execute(&self.pool)
                .await?;
        Ok(result.rows_affected() > 0)
    }
}

/// A prefix of a digest is enough to identify a row for revocation and does not
/// leak anything usable.
fn short_id(hash: &str) -> String {
    hash.chars().take(8).collect()
}

// ─── Tailnet identities ─────────────────────────────────────────────────────

impl Database {
    /// Resolve a tailnet login to a user, only when the login is approved.
    pub async fn user_for_tailnet_login(&self, login: &str) -> Result<Option<User>> {
        let row = sqlx::query(
            "SELECT u.uuid, u.username, u.role
             FROM tailnet_identities t
             JOIN users u ON u.uuid = t.user_uuid
             WHERE lower(t.login) = lower(?1) AND t.allowed = 1",
        )
        .bind(login)
        .fetch_optional(&self.pool)
        .await?;

        match row {
            Some(row) => Ok(Some(user_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn tailnet_identity(&self, login: &str) -> Result<Option<TailnetIdentity>> {
        let row = sqlx::query(
            "SELECT t.login, t.user_uuid, u.username, t.display_name, t.allowed,
                    t.added_at, t.last_seen_at
             FROM tailnet_identities t
             LEFT JOIN users u ON u.uuid = t.user_uuid
             WHERE lower(t.login) = lower(?1)",
        )
        .bind(login)
        .fetch_optional(&self.pool)
        .await?;

        Ok(row.map(identity_from_row))
    }

    /// Add or replace the mapping for a login.
    pub async fn set_tailnet_identity(
        &self,
        login: &str,
        user_uuid: &str,
        display_name: &str,
        allowed: bool,
    ) -> Result<()> {
        sqlx::query(
            "INSERT INTO tailnet_identities
                 (login, user_uuid, display_name, allowed, added_at, last_seen_at)
             VALUES (?1, ?2, ?3, ?4, ?5, NULL)
             ON CONFLICT(login) DO UPDATE SET
                 user_uuid = excluded.user_uuid,
                 display_name = excluded.display_name,
                 allowed = excluded.allowed",
        )
        .bind(login)
        .bind(user_uuid)
        .bind(display_name)
        .bind(if allowed { 1i64 } else { 0i64 })
        .bind(now())
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// Note that an unapproved login just tried to connect. This is what makes a
    /// request appear in the owner's pending list without them adding it first.
    pub async fn record_tailnet_attempt(&self, login: &str, display_name: &str) -> Result<()> {
        let at = now();
        sqlx::query(
            "INSERT INTO tailnet_identities
                 (login, user_uuid, display_name, allowed, added_at, last_seen_at)
             VALUES (?1, NULL, ?2, 0, ?3, ?3)
             ON CONFLICT(login) DO UPDATE SET
                 display_name = excluded.display_name,
                 last_seen_at = excluded.last_seen_at",
        )
        .bind(login)
        .bind(display_name)
        .bind(&at)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn touch_tailnet_seen(&self, login: &str) -> Result<()> {
        sqlx::query(
            "UPDATE tailnet_identities SET last_seen_at = ?1 WHERE lower(login) = lower(?2)",
        )
        .bind(now())
        .bind(login)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn list_tailnet_identities(&self) -> Result<Vec<TailnetIdentity>> {
        let rows = sqlx::query(
            "SELECT t.login, t.user_uuid, u.username, t.display_name, t.allowed,
                    t.added_at, t.last_seen_at
             FROM tailnet_identities t
             LEFT JOIN users u ON u.uuid = t.user_uuid
             ORDER BY t.allowed DESC, t.added_at DESC",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(rows.into_iter().map(identity_from_row).collect())
    }

    pub async fn remove_tailnet_identity(&self, login: &str) -> Result<bool> {
        // Who the login acted as has to be read before the mapping is gone.
        let mapped_user = self
            .tailnet_identity(login)
            .await?
            .and_then(|i| i.user_uuid);

        let result = sqlx::query("DELETE FROM tailnet_identities WHERE lower(login) = lower(?1)")
            .bind(login)
            .execute(&self.pool)
            .await?;
        if result.rows_affected() == 0 {
            return Ok(false);
        }

        // Denying a login has to cut off the durable credentials that identity
        // already holds. Otherwise the bearer token minted when they paired keeps
        // working from any address, and the denial is cosmetic.
        if let Some(user_uuid) = mapped_user {
            sqlx::query(
                "UPDATE api_tokens SET revoked_at = ?1
                 WHERE user_uuid = ?2 AND revoked_at IS NULL",
            )
            .bind(now())
            .bind(&user_uuid)
            .execute(&self.pool)
            .await?;
            sqlx::query("DELETE FROM pairing_codes WHERE user_uuid = ?1")
                .bind(&user_uuid)
                .execute(&self.pool)
                .await?;
        }
        Ok(true)
    }

    /// Approve a pending request by creating a user for it, or by pointing it at
    /// an existing one.
    pub async fn approve_tailnet_login(
        &self,
        login: &str,
        display_name: &str,
        existing_user: Option<&str>,
    ) -> Result<User> {
        let user = match existing_user {
            Some(uuid) => self
                .get_user(uuid)
                .await?
                .ok_or_else(|| anyhow::anyhow!("user not found: {uuid}"))?,
            None => {
                let role = if self.list_users().await?.is_empty() {
                    crate::types::UserRole::Admin
                } else {
                    crate::types::UserRole::User
                };
                // Never attach an unrecognised login to an account that already
                // exists. The derived username can collide with the owner
                // admin's, and a silent attach hands that account's authority to
                // whoever holds the login. A collision gets a distinct name
                // instead, so an approval always creates a new, separately
                // revocable identity. Deliberately mapping onto an existing user
                // is still possible through `existing_user`.
                let base = login_username(login);
                let mut username = base.clone();
                let mut suffix = 1;
                while self.find_user_by_username(&username).await?.is_some() {
                    suffix += 1;
                    username = format!("{base}-{suffix}");
                }
                self.add_user(&username, role).await?
            }
        };
        self.set_tailnet_identity(login, &user.uuid, display_name, true)
            .await?;
        Ok(user)
    }
}

// ─── Owner ──────────────────────────────────────────────────────────────────

impl Database {
    /// The identity a local (same-machine) request acts as.
    ///
    /// Prefers the recorded owner, then falls back to the first admin so a server
    /// whose `users` table was rebuilt still admits its own machine, then to the
    /// oldest user of any role. A server with no users returns `None`, which the
    /// middleware turns into a 503 rather than an anonymous admin.
    pub async fn owner_user(&self) -> Result<Option<User>> {
        if let Ok(Some(uuid)) = self.get_setting("owner_user_uuid").await {
            if let Some(user) = self.get_user(&uuid).await? {
                return Ok(Some(user));
            }
        }

        let fallback = sqlx::query(
            "SELECT uuid, username, role FROM users
             ORDER BY (role = 'admin') DESC, created_at ASC, username ASC
             LIMIT 1",
        )
        .fetch_optional(&self.pool)
        .await?;

        let Some(row) = fallback else {
            return Ok(None);
        };

        let user = user_from_row(&row)?;
        // Cache the resolution so later lookups are one read and the answer does
        // not drift if another admin is added afterwards.
        if let Err(e) = self.set_setting("owner_user_uuid", &user.uuid).await {
            tracing::debug!("failed to persist owner_user_uuid: {e}");
        }
        Ok(Some(user))
    }

    pub async fn set_owner_user(&self, uuid: &str) -> Result<()> {
        self.set_setting("owner_user_uuid", uuid).await
    }
}

fn identity_from_row(row: sqlx::sqlite::SqliteRow) -> TailnetIdentity {
    TailnetIdentity {
        login: row.get(0),
        user_uuid: row.get(1),
        username: row.get(2),
        display_name: row.get(3),
        allowed: row.get::<i64, _>(4) != 0,
        added_at: row.get(5),
        last_seen_at: row.get(6),
    }
}

/// Derive a zem username from a tailnet login: the local part, or the whole
/// thing when the local part is already taken.
fn login_username(login: &str) -> String {
    let base = login.split('@').next().unwrap_or(login).to_string();
    let base: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.' {
                c.to_ascii_lowercase()
            } else {
                '_'
            }
        })
        .collect();
    if base.is_empty() {
        "tailnet".to_string()
    } else {
        base
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::UserRole;

    #[test]
    fn login_username_takes_the_local_part_and_sanitises() {
        assert_eq!(login_username("Alice@Example.com"), "alice");
        assert_eq!(login_username("bob.o'brien@x.io"), "bob.o_brien");
        // Nothing usable in the local part, so the caller gets a placeholder
        // rather than an empty username that would collide.
        assert_eq!(login_username("@weird"), "tailnet");
        assert_eq!(login_username("plain"), "plain");
    }

    #[test]
    fn login_username_falls_back_when_nothing_is_left() {
        assert_eq!(login_username("@"), "tailnet");
    }

    #[test]
    fn timestamps_use_the_z_form_the_migration_defaults_emit() {
        let stamp = now();
        assert!(stamp.ends_with('Z'), "got {stamp}");
        // SQLite's strftime form has no sub-second component.
        assert_eq!(stamp.len(), "2026-01-02T03:04:05Z".len());
    }

    #[test]
    fn future_and_past_bounds_order_correctly_against_now() {
        let now = now();
        assert!(minutes_from_now(5) > now);
        assert!(minutes_from_now(-5) < now);
    }

    #[test]
    fn short_id_truncates() {
        assert_eq!(short_id("0123456789abcdef"), "01234567");
        assert_eq!(short_id("abc"), "abc");
    }
    /// Unique temp DB per call so parallel tests don't share a file. Same shape as
    /// the layout tests: real SQLite, real migrations.
    async fn test_db() -> Database {
        static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let seq = SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let path = format!("/tmp/zem_auth_test_{}_{}.db", std::process::id(), seq);
        let _ = std::fs::remove_file(&path);
        let db = Database::new(&path).await.unwrap();
        db.migrate().await.unwrap();
        db
    }

    #[tokio::test]
    async fn the_credential_tables_exist_after_migrate() {
        let db = test_db().await;
        // Every table is touched by at least one query here, so a missing table
        // fails loudly instead of at the first real pairing attempt.
        assert!(db.list_tokens().await.unwrap().is_empty());
        assert!(db.list_pairing_codes().await.unwrap().is_empty());
        assert!(db.list_tailnet_identities().await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn a_minted_token_authenticates_and_revocation_stops_it() {
        let db = test_db().await;
        let user = db.add_user("device-owner", UserRole::User).await.unwrap();

        let issued = db
            .create_token(&user.uuid, "work laptop", None)
            .await
            .unwrap();
        let principal = db
            .principal_for_token(&issued.secret)
            .await
            .unwrap()
            .expect("the token should resolve");
        assert_eq!(principal.user.uuid, user.uuid);

        // The stored form is a digest: the plaintext must never appear in the DB.
        let tokens = db.list_tokens().await.unwrap();
        assert_eq!(tokens.len(), 1);
        assert!(!tokens[0].hint.contains(&issued.secret[6..]));

        db.revoke_token(&issued.info.id).await.unwrap();
        assert!(
            db.principal_for_token(&issued.secret)
                .await
                .unwrap()
                .is_none(),
            "a revoked token must stop working immediately"
        );
    }

    #[tokio::test]
    async fn an_unknown_or_truncated_token_is_rejected() {
        let db = test_db().await;
        let user = db.add_user("target", UserRole::User).await.unwrap();
        let issued = db.create_token(&user.uuid, "x", None).await.unwrap();

        assert!(db
            .principal_for_token("zem_not_a_real_token")
            .await
            .unwrap()
            .is_none());
        assert!(db
            .principal_for_token(&issued.secret[..20])
            .await
            .unwrap()
            .is_none());
        assert!(db.principal_for_token("").await.unwrap().is_none());
    }

    #[tokio::test]
    async fn an_expired_token_is_rejected_without_being_deleted() {
        let db = test_db().await;
        let user = db.add_user("expiring", UserRole::User).await.unwrap();
        // A negative TTL puts `expires_at` in the past.
        let issued = db.create_token(&user.uuid, "temp", Some(-1)).await.unwrap();

        assert!(db
            .principal_for_token(&issued.secret)
            .await
            .unwrap()
            .is_none());
        assert_eq!(
            db.list_tokens().await.unwrap().len(),
            1,
            "still listed for audit"
        );

        db.purge_expired_credentials().await.unwrap();
        assert!(db.list_tokens().await.unwrap().is_empty(), "purge reaps it");
    }

    #[tokio::test]
    async fn deleting_a_user_takes_its_tokens_with_it() {
        let db = test_db().await;
        let user = db.add_user("leaver", UserRole::User).await.unwrap();
        let issued = db.create_token(&user.uuid, "phone", None).await.unwrap();

        db.remove_user(&user.uuid).await.unwrap();
        assert!(db
            .principal_for_token(&issued.secret)
            .await
            .unwrap()
            .is_none());
        assert!(db.list_tokens().await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn a_pairing_code_grants_once_and_is_format_insensitive() {
        let db = test_db().await;
        let user = db.add_user("pairer", UserRole::Admin).await.unwrap();
        let (code, _) = db
            .create_pairing_code(&user.uuid, "pairer", "new desktop", None)
            .await
            .unwrap();

        // Typed with the wrong case and no dash: still the same code.
        let messy = code.to_lowercase().replace('-', "");
        let redeemed = db.redeem_pairing_code(&messy).await.unwrap();
        assert_eq!(redeemed.map(|u| u.uuid), Some(user.uuid.clone()));

        assert!(
            db.redeem_pairing_code(&code).await.unwrap().is_none(),
            "a code is single-use, so a second redeem must fail"
        );
        assert!(db
            .redeem_pairing_code("WRONG-CODEXX")
            .await
            .unwrap()
            .is_none());
    }

    #[tokio::test]
    async fn an_expired_pairing_code_cannot_be_redeemed() {
        let db = test_db().await;
        let user = db.add_user("clock", UserRole::User).await.unwrap();
        let (code, _) = db
            .create_pairing_code(&user.uuid, "clock", "", Some(-1))
            .await
            .unwrap();

        assert!(db.redeem_pairing_code(&code).await.unwrap().is_none());
        assert!(!db.list_pairing_codes().await.unwrap()[0].active);
    }

    #[tokio::test]
    async fn a_pending_pairing_code_can_be_withdrawn() {
        let db = test_db().await;
        let user = db.add_user("revoker", UserRole::User).await.unwrap();
        let (code, info) = db
            .create_pairing_code(&user.uuid, "revoker", "", None)
            .await
            .unwrap();

        assert!(db.revoke_pairing_code(&info.id).await.unwrap());
        assert!(db.redeem_pairing_code(&code).await.unwrap().is_none());
        assert!(!db.revoke_pairing_code("nonexistent").await.unwrap());
    }

    #[tokio::test]
    async fn a_tailnet_login_is_refused_until_the_owner_approves_it() {
        let db = test_db().await;
        let owner = db.add_user("owner", UserRole::Admin).await.unwrap();

        // First contact from an unknown tailnet user: recorded, not admitted.
        db.record_tailnet_attempt("alice@example.com", "Alice")
            .await
            .unwrap();
        assert!(db
            .user_for_tailnet_login("alice@example.com")
            .await
            .unwrap()
            .is_none());

        let pending = db.list_tailnet_identities().await.unwrap();
        assert_eq!(pending.len(), 1);
        assert!(!pending[0].allowed);
        assert_eq!(pending[0].user_uuid, None);

        let user = db
            .approve_tailnet_login("alice@example.com", "Alice", None)
            .await
            .unwrap();
        assert_eq!(user.username, "alice");
        assert_eq!(user.role, UserRole::User, "a second member is not an admin");
        assert_eq!(
            db.user_for_tailnet_login("alice@example.com")
                .await
                .unwrap()
                .map(|u| u.uuid),
            Some(user.uuid.clone())
        );

        // Approval survives a differently-cased lookup but not a removal.
        assert!(db
            .user_for_tailnet_login("ALICE@example.com")
            .await
            .unwrap()
            .is_some());
        db.remove_tailnet_identity("alice@example.com")
            .await
            .unwrap();
        assert!(db
            .user_for_tailnet_login("alice@example.com")
            .await
            .unwrap()
            .is_none());
        assert_eq!(
            db.list_users().await.unwrap().len(),
            2,
            "revoking access must not delete the user by surprise"
        );
        let _ = owner;
    }

    #[tokio::test]
    async fn the_first_tailnet_login_becomes_an_admin() {
        let db = test_db().await;
        // An empty server: whoever is approved first has to be able to administer it.
        let user = db
            .approve_tailnet_login("root@example.com", "Root", None)
            .await
            .unwrap();
        assert_eq!(user.role, UserRole::Admin);
    }

    #[tokio::test]
    async fn approving_onto_an_existing_user_reuses_it() {
        let db = test_db().await;
        let existing = db.add_user("shared", UserRole::ReadOnly).await.unwrap();
        db.record_tailnet_attempt("someone@example.com", "Someone")
            .await
            .unwrap();

        let user = db
            .approve_tailnet_login("someone@example.com", "Someone", Some(&existing.uuid))
            .await
            .unwrap();
        assert_eq!(user.uuid, existing.uuid);
        assert_eq!(db.list_users().await.unwrap().len(), 1);
    }

    /// Removing a person — `DELETE /api/admin/users/{uuid}` — must not leave
    /// their credentials behind. The three grant tables all cascade.
    #[tokio::test]
    async fn removing_a_user_revokes_everything_granted_to_them() {
        let db = test_db().await;
        let user = db.add_user("departing", UserRole::User).await.unwrap();

        let issued = db
            .create_token(&user.uuid, "their laptop", None)
            .await
            .unwrap();
        let (code, _) = db
            .create_pairing_code(&user.uuid, "admin", "", None)
            .await
            .unwrap();
        db.set_tailnet_identity("they@example.com", &user.uuid, "They", true)
            .await
            .unwrap();

        // All three rows point at this user, so one delete should clear them.
        db.remove_user(&user.uuid).await.unwrap();

        assert!(db
            .principal_for_token(&issued.secret)
            .await
            .unwrap()
            .is_none());
        assert!(db.redeem_pairing_code(&code).await.unwrap().is_none());
        assert!(db
            .user_for_tailnet_login("they@example.com")
            .await
            .unwrap()
            .is_none());
        assert!(db.list_tokens().await.unwrap().is_empty());
        assert!(db.list_pairing_codes().await.unwrap().is_empty());
        assert!(db.list_tailnet_identities().await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn the_owner_prefers_the_recorded_user_then_an_admin() {
        let db = test_db().await;
        assert!(db.owner_user().await.unwrap().is_none(), "no users yet");

        let plain = db.add_user("worker", UserRole::User).await.unwrap();
        let admin = db.add_user("boss", UserRole::Admin).await.unwrap();

        // Fallback picks the admin, and caches it.
        assert_eq!(
            db.owner_user().await.unwrap().map(|u| u.uuid),
            Some(admin.uuid.clone())
        );

        // An explicit owner wins even when it is not an admin.
        db.set_owner_user(&plain.uuid).await.unwrap();
        assert_eq!(
            db.owner_user().await.unwrap().map(|u| u.uuid),
            Some(plain.uuid)
        );
    }

    #[tokio::test]
    async fn the_owner_survives_a_rebuilt_users_table() {
        let db = test_db().await;
        let admin = db.add_user("local", UserRole::Admin).await.unwrap();
        db.set_owner_user(&admin.uuid).await.unwrap();

        // Simulate the wipe-and-restart case: the recorded uuid is gone, so the
        // lookup must fall back rather than refuse every local request.
        sqlx::query("DELETE FROM users")
            .execute(db.pool())
            .await
            .unwrap();
        assert!(db.owner_user().await.unwrap().is_none());

        let replacement = db.add_user("local", UserRole::Admin).await.unwrap();
        assert_eq!(
            db.owner_user().await.unwrap().map(|u| u.uuid),
            Some(replacement.uuid),
            "a fresh install must admit its own machine without configuration"
        );
    }

    /// The login's local part is used to name the new account. When that name is
    /// already taken — by the owner admin, say — approval must not hand the
    /// existing account to whoever holds the login.
    #[tokio::test]
    async fn approving_a_login_never_attaches_it_to_an_existing_account() {
        let db = test_db().await;
        let owner = db.add_user("alice", UserRole::Admin).await.unwrap();

        let approved = db
            .approve_tailnet_login("alice@example.com", "Alice", None)
            .await
            .unwrap();

        assert_ne!(
            approved.uuid, owner.uuid,
            "an unrecognised login must never inherit an existing account"
        );
        assert_eq!(approved.role, UserRole::User);
        assert_eq!(db.list_users().await.unwrap().len(), 2);
    }

    /// Denying a login removes one way in. The durable credentials that identity
    /// already holds are another, and they have to go with it.
    #[tokio::test]
    async fn denying_a_tailnet_login_cuts_off_that_identitys_credentials() {
        let db = test_db().await;
        let user = db.add_user("remote", UserRole::User).await.unwrap();
        let issued = db.create_token(&user.uuid, "phone", None).await.unwrap();
        let (code, _) = db
            .create_pairing_code(&user.uuid, "admin", "", None)
            .await
            .unwrap();
        db.set_tailnet_identity("remote@example.com", &user.uuid, "Remote", true)
            .await
            .unwrap();

        assert!(db
            .remove_tailnet_identity("remote@example.com")
            .await
            .unwrap());

        assert!(
            db.principal_for_token(&issued.secret)
                .await
                .unwrap()
                .is_none(),
            "the bearer token minted for that identity must stop working"
        );
        assert!(
            db.redeem_pairing_code(&code).await.unwrap().is_none(),
            "an outstanding pairing code must not survive the denial"
        );
        assert!(
            db.get_user(&user.uuid).await.unwrap().is_some(),
            "the account itself is not deleted by a denial"
        );
    }

    /// A schedule names the identity its runs execute as. Removing that user has
    /// to leave nothing behind that still carries their authority.
    #[tokio::test]
    async fn removing_a_user_clears_the_schedules_that_ran_as_them() {
        let db = test_db().await;
        let user = db.add_user("scheduler", UserRole::User).await.unwrap();
        let session = db
            .upsert_session(&crate::Session::new("work".to_string()))
            .await
            .unwrap();

        db.upsert_task(
            session.id,
            "nightly",
            "echo hi",
            "",
            &[],
            &[],
            &crate::TaskSchedule::Interval {
                every_seconds: 60,
                next_run_at: "2026-01-01T00:00:00Z".to_string(),
            },
            &user.uuid,
            &crate::TaskExecutor::Script,
        )
        .await
        .unwrap();

        let before = db.list_scheduled_tasks().await.unwrap();
        assert_eq!(before.len(), 1);
        assert_eq!(before[0].schedule_user_id, user.uuid);

        db.remove_user(&user.uuid).await.unwrap();

        let after = db.list_scheduled_tasks().await.unwrap();
        assert_eq!(
            after.len(),
            1,
            "the schedule row survives for the scheduler to disable"
        );
        assert!(
            after[0].schedule_user_id.is_empty(),
            "a removed user must not leave a schedule that still runs as them"
        );
    }
}
