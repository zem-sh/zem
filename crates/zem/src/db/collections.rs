use anyhow::Result;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Collection {
    pub id: String,
    pub name: String,
    pub managed_by: String,
    pub addon_id: Option<String>,
    pub source_id: Option<String>,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CollectionRule {
    pub id: i64,
    pub collection_id: String,
    pub addon_id: String,
    pub match_key: String,
    pub match_value: String,
    pub priority: i32,
    /// Optional workspace scope. `None` = applies to all workspaces.
    pub workspace_id: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CollectionOverride {
    pub workspace_id: i32,
    pub collection_id: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EffectiveCollection {
    pub id: String,
    pub name: String,
    pub managed_by: String,
    pub addon_id: Option<String>,
    pub enabled: bool,
    pub is_global: bool,
}

fn slugify(name: &str) -> String {
    let mut slug = String::new();
    for c in name.chars() {
        if c.is_alphanumeric() {
            slug.push(c.to_ascii_lowercase());
        } else if !slug.ends_with('-') && !slug.is_empty() {
            slug.push('-');
        }
    }
    while slug.ends_with('-') {
        slug.pop();
    }
    slug
}

impl super::Database {
    pub async fn list_collections(&self) -> Result<Vec<Collection>> {
        let rows = sqlx::query_as::<_, (String, String, String, Option<String>, Option<String>, bool)>(
            "SELECT id, name, managed_by, addon_id, source_id, enabled FROM collections ORDER BY managed_by, name",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|r| Collection {
                id: r.0,
                name: r.1,
                managed_by: r.2,
                addon_id: r.3,
                source_id: r.4,
                enabled: r.5,
            })
            .collect())
    }

    pub async fn get_collection(&self, id: &str) -> Result<Option<Collection>> {
        let row = sqlx::query_as::<_, (String, String, String, Option<String>, Option<String>, bool)>(
            "SELECT id, name, managed_by, addon_id, source_id, enabled FROM collections WHERE id = ?1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;

        Ok(row.map(|r| Collection {
            id: r.0,
            name: r.1,
            managed_by: r.2,
            addon_id: r.3,
            source_id: r.4,
            enabled: r.5,
        }))
    }

    /// Create a user-managed collection. The id is slugified from the name and
    /// made unique by appending a numeric suffix on collision.
    pub async fn create_user_collection(&self, name: &str) -> Result<Collection> {
        let base = slugify(name);
        let base = if base.is_empty() {
            "collection".to_string()
        } else {
            base
        };

        let mut id = base.clone();
        let mut n = 2;
        loop {
            let existing = self.get_collection(&id).await?;
            if existing.is_none() {
                break;
            }
            id = format!("{}-{}", base, n);
            n += 1;
        }

        sqlx::query("INSERT INTO collections (id, name, managed_by) VALUES (?1, ?2, 'user')")
            .bind(&id)
            .bind(name)
            .execute(&self.pool)
            .await?;

        Ok(Collection {
            id,
            name: name.to_string(),
            managed_by: "user".to_string(),
            addon_id: None,
            source_id: None,
            enabled: true,
        })
    }

    pub async fn update_collection(
        &self,
        id: &str,
        name: Option<&str>,
        enabled: Option<bool>,
    ) -> Result<()> {
        if let Some(name) = name {
            sqlx::query("UPDATE collections SET name = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?2")
                .bind(name)
                .bind(id)
                .execute(&self.pool)
                .await?;
        }
        if let Some(enabled) = enabled {
            sqlx::query("UPDATE collections SET enabled = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?2")
                .bind(enabled)
                .bind(id)
                .execute(&self.pool)
                .await?;
        }
        Ok(())
    }

    pub async fn delete_collection(&self, id: &str) -> Result<()> {
        sqlx::query("DELETE FROM collections WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// Upsert an addon-managed collection row (auto-registered from a manifest).
    pub async fn upsert_addon_collection(
        &self,
        addon_id: &str,
        source_id: &str,
        name: &str,
    ) -> Result<()> {
        let id = format!("{}:{}", addon_id, source_id);
        let name = if name.trim().is_empty() {
            source_id
        } else {
            name
        };
        sqlx::query(
            "INSERT INTO collections (id, name, managed_by, addon_id, source_id)
             VALUES (?1, ?2, 'addon', ?3, ?4)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, addon_id = excluded.addon_id, source_id = excluded.source_id",
        )
        .bind(&id)
        .bind(name)
        .bind(addon_id)
        .bind(source_id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// All addon-managed collection rows as (full_id, addon_id, source_id).
    pub async fn addon_collection_infos(&self) -> Result<Vec<(String, String, String)>> {
        let rows = sqlx::query_as::<_, (String, String, String)>(
            "SELECT id, addon_id, source_id FROM collections WHERE managed_by = 'addon' AND addon_id IS NOT NULL AND source_id IS NOT NULL",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    /// Delete an addon's managed collections within a caller-owned transaction.
    ///
    /// `collection_rules`, `collection_overrides` and `pane_collections` rows
    /// cascade away with their FK `ON DELETE CASCADE`. The legacy
    /// `panes.collection` source-id reference is also cleared for the removed
    /// sources — unless another addon declares the same source id, in which
    /// case those panes keep their reference.
    pub(crate) async fn delete_addon_collections_in_tx(
        tx: &mut sqlx::Transaction<'_, sqlx::sqlite::Sqlite>,
        addon_id: &str,
    ) -> Result<()> {
        let source_ids: Vec<String> = sqlx::query_scalar(
            "SELECT source_id FROM collections WHERE managed_by = 'addon' AND addon_id = ?1 AND source_id IS NOT NULL",
        )
        .bind(addon_id)
        .fetch_all(&mut **tx)
        .await?;

        for source in &source_ids {
            sqlx::query(
                "UPDATE panes SET collection = NULL WHERE collection = ?1 AND NOT EXISTS (
                    SELECT 1 FROM collections c
                    WHERE c.managed_by = 'addon' AND c.source_id = ?1 AND c.addon_id != ?2
                )",
            )
            .bind(source)
            .bind(addon_id)
            .execute(&mut **tx)
            .await?;
        }

        sqlx::query("DELETE FROM collections WHERE managed_by = 'addon' AND addon_id = ?1")
            .bind(addon_id)
            .execute(&mut **tx)
            .await?;

        Ok(())
    }

    /// Remove addon-managed collections whose addon is no longer present — e.g.
    /// the addon folder was deleted directly from disk, bypassing the uninstall
    /// flow. `active_addon_ids` is the set of addons currently loaded by the
    /// addon manager; every addon-managed collection row owned by an id outside
    /// that set is deleted (cascading rules/overrides/pane memberships, plus
    /// the legacy `panes.collection` cleanup).
    ///
    /// Core addon ids (`com.zem.*`) are never pruned: they cannot be
    /// uninstalled, so a missing id here means a transient load failure — and
    /// their migration-seeded collections (e.g. the terminal "Agents" row and
    /// its rule) must not be destroyed by a flaky boot.
    /// Returns the number of addon ids whose collections were removed.
    pub async fn prune_stale_addon_collections(
        &self,
        active_addon_ids: &std::collections::HashSet<String>,
    ) -> Result<u64> {
        let stale: Vec<String> = sqlx::query_scalar::<_, String>(
            "SELECT DISTINCT addon_id FROM collections WHERE managed_by = 'addon' AND addon_id IS NOT NULL",
        )
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .filter(|addon_id| {
            !active_addon_ids.contains(addon_id)
                && !crate::addon_manager::AddonManager::is_core_addon(addon_id)
        })
        .collect();

        if stale.is_empty() {
            return Ok(0);
        }

        let mut tx = self.pool.begin().await?;
        for addon_id in &stale {
            Self::delete_addon_collections_in_tx(&mut tx, addon_id).await?;
        }
        tx.commit().await?;

        Ok(stale.len() as u64)
    }

    // ── Rules ──────────────────────────────────────────────────────────────

    pub async fn list_collection_rules(&self, collection_id: &str) -> Result<Vec<CollectionRule>> {
        let rows = sqlx::query_as::<_, (i64, String, String, String, String, i32, Option<i32>)>(
            "SELECT id, collection_id, addon_id, match_key, match_value, priority, workspace_id FROM collection_rules WHERE collection_id = ?1 ORDER BY priority, id",
        )
        .bind(collection_id)
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|r| CollectionRule {
                id: r.0,
                collection_id: r.1,
                addon_id: r.2,
                match_key: r.3,
                match_value: r.4,
                priority: r.5,
                workspace_id: r.6,
            })
            .collect())
    }

    pub async fn all_collection_rules(&self) -> Result<Vec<CollectionRule>> {
        let rows = sqlx::query_as::<_, (i64, String, String, String, String, i32, Option<i32>)>(
            "SELECT id, collection_id, addon_id, match_key, match_value, priority, workspace_id FROM collection_rules ORDER BY priority, id",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|r| CollectionRule {
                id: r.0,
                collection_id: r.1,
                addon_id: r.2,
                match_key: r.3,
                match_value: r.4,
                priority: r.5,
                workspace_id: r.6,
            })
            .collect())
    }

    /// Replace all rules for a collection. `rules` is
    /// (addon_id, match_key, match_value, workspace_id).
    pub async fn set_collection_rules(
        &self,
        collection_id: &str,
        rules: &[(String, String, String, Option<i32>)],
    ) -> Result<()> {
        let mut tx = self.pool.begin().await?;

        sqlx::query("DELETE FROM collection_rules WHERE collection_id = ?1")
            .bind(collection_id)
            .execute(&mut *tx)
            .await?;

        for (i, (addon_id, match_key, match_value, workspace_id)) in rules.iter().enumerate() {
            sqlx::query(
                "INSERT INTO collection_rules (collection_id, addon_id, match_key, match_value, priority, workspace_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            )
            .bind(collection_id)
            .bind(addon_id)
            .bind(match_key)
            .bind(match_value)
            .bind(i as i32)
            .bind(workspace_id)
            .execute(&mut *tx)
            .await?;
        }

        tx.commit().await?;
        Ok(())
    }

    // ── Per-pane explicit assignments ──────────────────────────────────────

    pub async fn get_pane_collections(&self, pane_id: i32) -> Result<Vec<String>> {
        let rows = sqlx::query_scalar::<_, String>(
            "SELECT collection_id FROM pane_collections WHERE pane_id = ?1 ORDER BY collection_id",
        )
        .bind(pane_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    pub async fn set_pane_collection_membership(
        &self,
        pane_id: i32,
        collection_id: &str,
        enabled: bool,
    ) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("DELETE FROM pane_collections WHERE pane_id = ?1 AND collection_id = ?2")
            .bind(pane_id)
            .bind(collection_id)
            .execute(&mut *tx)
            .await?;
        // Clear only a matching legacy static default. Other pane and preset
        // collection assignments remain untouched.
        let legacy_source = collection_id
            .split_once(':')
            .map(|(_, source)| source)
            .unwrap_or(collection_id);
        sqlx::query("UPDATE panes SET collection = NULL WHERE id = ?1 AND collection = ?2")
            .bind(pane_id)
            .bind(legacy_source)
            .execute(&mut *tx)
            .await?;
        if enabled {
            sqlx::query("INSERT INTO pane_collections (pane_id, collection_id) VALUES (?1, ?2)")
                .bind(pane_id)
                .bind(collection_id)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    pub async fn set_pane_collections(&self, pane_id: i32, collections: &[String]) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("DELETE FROM pane_collections WHERE pane_id = ?1")
            .bind(pane_id)
            .execute(&mut *tx)
            .await?;
        // Only assign collections that exist on this server. Presets can
        // reference collections from addons not installed here (or ones that
        // were deleted), and the FK would otherwise reject the insert.
        let existing: std::collections::HashSet<String> =
            sqlx::query_scalar::<_, String>("SELECT id FROM collections")
                .fetch_all(&mut *tx)
                .await?
                .into_iter()
                .collect();
        for c in collections {
            if existing.contains(c) {
                sqlx::query(
                    "INSERT INTO pane_collections (pane_id, collection_id) VALUES (?1, ?2)",
                )
                .bind(pane_id)
                .bind(c)
                .execute(&mut *tx)
                .await?;
            }
        }
        tx.commit().await?;
        Ok(())
    }

    /// All explicit assignments as `pane_id -> collection ids` (for batch reads).
    pub async fn all_pane_collections(
        &self,
    ) -> Result<std::collections::HashMap<i32, Vec<String>>> {
        let rows = sqlx::query_as::<_, (i32, String)>(
            "SELECT pane_id, collection_id FROM pane_collections",
        )
        .fetch_all(&self.pool)
        .await?;
        let mut map: std::collections::HashMap<i32, Vec<String>> = std::collections::HashMap::new();
        for (pane_id, collection_id) in rows {
            map.entry(pane_id).or_default().push(collection_id);
        }
        Ok(map)
    }

    /// Resolve a pane's full membership (default + rules + explicit) purely from
    /// the DB. Used by preset save and clone paths where the addon manager is
    /// not available. The pane's addon id is recovered by matching the pane's
    /// default collection source id (or, failing that, the pane kind) against
    /// the addon-managed collection rows, so rules keyed by the addon's manifest
    /// id still match. Panes whose addon declares neither a default collection
    /// nor a matching source id will only match rules keyed by the pane kind.
    pub async fn resolve_pane_collections_for_pane(
        &self,
        pane: &crate::Pane,
    ) -> Result<Vec<String>> {
        let rules = self.all_collection_rules().await?;
        let addon_infos = self.addon_collection_infos().await?;
        let explicit = self.get_pane_collections(pane.id).await?;
        let workspace_id = self.workspace_id_for_tab(pane.tab_id).await?;

        let pane_addon_id = pane
            .collection
            .as_deref()
            .or(Some(pane.kind.as_str()))
            .and_then(|raw| {
                let matches: Vec<&String> = addon_infos
                    .iter()
                    .filter(|(_, _, sid)| sid == raw)
                    .map(|(_, aid, _)| aid)
                    .collect();
                if matches.len() == 1 {
                    Some(matches[0].clone())
                } else {
                    None
                }
            });

        Ok(resolve_pane_collections(
            &pane.kind,
            pane.cwd.as_deref(),
            &pane.name,
            &pane.status.to_string(),
            &pane.extra,
            pane.collection.as_deref(),
            pane_addon_id.as_deref(),
            workspace_id,
            &addon_infos,
            &rules,
            &explicit,
        ))
    }

    // ── Workspace overrides ────────────────────────────────────────────────

    pub async fn get_workspace_collection_overrides(
        &self,
        workspace_id: i32,
    ) -> Result<Vec<CollectionOverride>> {
        let rows = sqlx::query_as::<_, (i32, String, bool)>(
            "SELECT workspace_id, collection_id, enabled FROM collection_overrides WHERE workspace_id = ?1 ORDER BY collection_id",
        )
        .bind(workspace_id)
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|r| CollectionOverride {
                workspace_id: r.0,
                collection_id: r.1,
                enabled: r.2,
            })
            .collect())
    }

    pub async fn set_workspace_collection_overrides(
        &self,
        workspace_id: i32,
        overrides: &[CollectionOverride],
    ) -> Result<()> {
        let mut tx = self.pool.begin().await?;

        sqlx::query("DELETE FROM collection_overrides WHERE workspace_id = ?1")
            .bind(workspace_id)
            .execute(&mut *tx)
            .await?;

        for o in overrides {
            sqlx::query(
                "INSERT INTO collection_overrides (workspace_id, collection_id, enabled) VALUES (?1, ?2, ?3)",
            )
            .bind(o.workspace_id)
            .bind(&o.collection_id)
            .bind(o.enabled)
            .execute(&mut *tx)
            .await?;
        }

        tx.commit().await?;
        Ok(())
    }

    /// Effective collections for a workspace: global `enabled` merged with
    /// per-workspace overrides (override wins).
    pub async fn list_effective_collections(
        &self,
        workspace_id: Option<i32>,
    ) -> Result<Vec<EffectiveCollection>> {
        let collections = self.list_collections().await?;
        let overrides = if let Some(ws_id) = workspace_id {
            self.get_workspace_collection_overrides(ws_id).await?
        } else {
            Vec::new()
        };

        Ok(collections
            .into_iter()
            .map(|c| {
                let override_item = overrides.iter().find(|o| o.collection_id == c.id);
                EffectiveCollection {
                    id: c.id,
                    name: c.name,
                    managed_by: c.managed_by,
                    addon_id: c.addon_id,
                    enabled: override_item.map(|o| o.enabled).unwrap_or(c.enabled),
                    is_global: override_item.is_none(),
                }
            })
            .collect())
    }
}

/// Resolve the collection membership for a pane.
///
/// A pane belongs to:
///   1. its addon-declared default collection (`panes.collection`, a raw
///      manifest collection id) mapped to the registered addon collection row;
///   2. every collection whose rule matches the pane's state.
///
/// Order is preserved (default first, then rules by priority) and duplicates
/// are removed.
#[allow(clippy::too_many_arguments)]
pub fn resolve_pane_collections(
    pane_kind: &str,
    pane_cwd: Option<&str>,
    pane_name: &str,
    pane_status: &str,
    extra: &serde_json::Value,
    default_collection: Option<&str>,
    pane_addon_id: Option<&str>,
    pane_workspace_id: Option<i32>,
    addon_infos: &[(String, String, String)],
    rules: &[CollectionRule],
    explicit: &[String],
) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut seen = std::collections::HashSet::new();

    if let (Some(raw), Some(addon_id)) = (default_collection, pane_addon_id) {
        if !raw.is_empty() {
            if let Some((full_id, _, _)) = addon_infos
                .iter()
                .find(|(_, aid, sid)| aid == addon_id && sid == raw)
            {
                if seen.insert(full_id.clone()) {
                    out.push(full_id.clone());
                }
            }
        }
    }

    let mut matched: Vec<&CollectionRule> = rules
        .iter()
        .filter(|r| {
            let addon_match = match pane_addon_id {
                Some(aid) => r.addon_id == aid || r.addon_id == pane_kind,
                None => r.addon_id == pane_kind,
            };
            let workspace_match = match r.workspace_id {
                None => true,
                Some(ws) => pane_workspace_id == Some(ws),
            };
            addon_match
                && workspace_match
                && rule_matches(r, pane_kind, pane_cwd, pane_name, pane_status, extra)
        })
        .collect();
    matched.sort_by_key(|r| r.priority);

    for r in matched {
        if seen.insert(r.collection_id.clone()) {
            out.push(r.collection_id.clone());
        }
    }

    for id in explicit {
        if seen.insert(id.clone()) {
            out.push(id.clone());
        }
    }

    out
}

fn rule_matches(
    rule: &CollectionRule,
    pane_kind: &str,
    pane_cwd: Option<&str>,
    pane_name: &str,
    pane_status: &str,
    extra: &serde_json::Value,
) -> bool {
    let key = rule.match_key.trim();
    if key.is_empty() {
        return true;
    }

    let want = &rule.match_value;
    let value: Option<String> = if let Some(path) = key.strip_prefix("extra.") {
        json_path_get(extra, path).map(|v| match v {
            serde_json::Value::String(s) => s.clone(),
            other => other.to_string(),
        })
    } else {
        match key {
            "cwd" => pane_cwd.map(|s| s.to_string()),
            "name" => Some(pane_name.to_string()),
            "kind" => Some(pane_kind.to_string()),
            "status" => Some(pane_status.to_string()),
            _ => None,
        }
    };

    match value {
        Some(v) => want.is_empty() || v == *want,
        None => false,
    }
}

fn json_path_get<'a>(value: &'a serde_json::Value, path: &str) -> Option<&'a serde_json::Value> {
    let mut cur = value;
    for part in path.split('.') {
        cur = cur.get(part)?;
    }
    Some(cur)
}
