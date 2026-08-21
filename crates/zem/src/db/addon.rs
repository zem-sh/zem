use anyhow::Result;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddonRegistryEntry {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
    pub homepage: String,
    pub license: String,
    pub min_zem_version: String,
    pub platforms: Vec<String>,
    pub source: String,
    pub source_url: String,
    pub installed_at: String,
    pub updated_at: String,
}

impl super::Database {
    pub async fn install_addon(&self, entry: &AddonRegistryEntry) -> Result<()> {
        let platforms = serde_json::to_string(&entry.platforms)?;
        sqlx::query(
            r#"
            INSERT INTO addon_registry (id, name, version, description, author, homepage, license, min_zem_version, platforms, source, source_url)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
            ON CONFLICT(id) DO UPDATE SET
                version = excluded.version,
                description = excluded.description,
                author = excluded.author,
                homepage = excluded.homepage,
                license = excluded.license,
                min_zem_version = excluded.min_zem_version,
                platforms = excluded.platforms,
                source = excluded.source,
                source_url = excluded.source_url,
                updated_at = strftime('%Y-%m-%dT%H:%SZ', 'now')
            "#,
        )
        .bind(&entry.id)
        .bind(&entry.name)
        .bind(&entry.version)
        .bind(&entry.description)
        .bind(&entry.author)
        .bind(&entry.homepage)
        .bind(&entry.license)
        .bind(&entry.min_zem_version)
        .bind(&platforms)
        .bind(&entry.source)
        .bind(&entry.source_url)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// Remove an addon from the registry together with everything it drove, in
    /// a single transaction: its managed collections are deleted (cascading
    /// rules/overrides/pane memberships and clearing the legacy
    /// `panes.collection` default), then the registry row is removed.
    pub async fn uninstall_addon(&self, id: &str) -> Result<()> {
        let mut tx = self.pool.begin().await?;

        Self::delete_addon_collections_in_tx(&mut tx, id).await?;

        sqlx::query("DELETE FROM addon_registry WHERE id = ?1")
            .bind(id)
            .execute(&mut *tx)
            .await?;

        tx.commit().await?;
        Ok(())
    }

    pub async fn get_installed_addons(&self) -> Result<Vec<AddonRegistryEntry>> {
        let rows = sqlx::query_as::<_, (String, String, String, String, String, String, String, String, String, String, String, String, String)>(
            "SELECT id, name, version, description, author, homepage, license, min_zem_version, platforms, source, source_url, installed_at, updated_at FROM addon_registry ORDER BY name",
        )
        .fetch_all(&self.pool)
        .await?;

        let entries = rows
            .into_iter()
            .map(|r| {
                let platforms: Vec<String> = serde_json::from_str(&r.8).unwrap_or_default();
                AddonRegistryEntry {
                    id: r.0,
                    name: r.1,
                    version: r.2,
                    description: r.3,
                    author: r.4,
                    homepage: r.5,
                    license: r.6,
                    min_zem_version: r.7,
                    platforms,
                    source: r.9,
                    source_url: r.10,
                    installed_at: r.11,
                    updated_at: r.12,
                }
            })
            .collect();

        Ok(entries)
    }

    pub async fn get_installed_addon(&self, id: &str) -> Result<Option<AddonRegistryEntry>> {
        let row = sqlx::query_as::<_, (String, String, String, String, String, String, String, String, String, String, String, String, String)>(
            "SELECT id, name, version, description, author, homepage, license, min_zem_version, platforms, source, source_url, installed_at, updated_at FROM addon_registry WHERE id = ?1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;

        Ok(row.map(|r| {
            let platforms: Vec<String> = serde_json::from_str(&r.8).unwrap_or_default();
            AddonRegistryEntry {
                id: r.0,
                name: r.1,
                version: r.2,
                description: r.3,
                author: r.4,
                homepage: r.5,
                license: r.6,
                min_zem_version: r.7,
                platforms,
                source: r.9,
                source_url: r.10,
                installed_at: r.11,
                updated_at: r.12,
            }
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;
    use crate::types::{Project, UserRole};

    /// Unique temp DB per call so parallel tests don't share a file.
    async fn test_db() -> Database {
        static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let seq = SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let path = format!("/tmp/zem_addon_test_{}_{}.db", std::process::id(), seq);
        let _ = std::fs::remove_file(&path);
        let db = Database::new(&path).await.unwrap();
        db.migrate().await.unwrap();
        db
    }

    /// Seed a user → workspace → project → tab and return (tab_id, workspace_id).
    async fn seed_tab(db: &Database) -> (i32, i32) {
        let user = db.add_user("addon-test", UserRole::User).await.unwrap();
        let ws = db
            .create_workspace("Addon Test", &user.uuid, None)
            .await
            .unwrap();
        let mut project = Project::new("P".to_string(), ws.id);
        let project = db.upsert_project(&mut project).await.unwrap();
        let tab = db.create_tab(project.id, "Tab", None).await.unwrap();
        (tab.id, ws.id)
    }

    fn sample_entry(id: &str) -> AddonRegistryEntry {
        AddonRegistryEntry {
            id: id.to_string(),
            name: "Example".to_string(),
            version: "1.0.0".to_string(),
            description: String::new(),
            author: String::new(),
            homepage: String::new(),
            license: String::new(),
            min_zem_version: String::new(),
            platforms: Vec::new(),
            source: "github".to_string(),
            source_url: "https://github.com/example/example".to_string(),
            installed_at: String::new(),
            updated_at: String::new(),
        }
    }

    #[tokio::test]
    async fn uninstall_removes_addon_managed_collections() {
        let db = test_db().await;
        let (tab_id, ws_id) = seed_tab(&db).await;

        db.install_addon(&sample_entry("com.example.demo")).await.unwrap();

        // Addon-managed collections (one declared via [[collection]], one via
        // a pane default) plus a user collection that must survive.
        db.upsert_addon_collection("com.example.demo", "Demo", "Demo Collection")
            .await
            .unwrap();
        db.upsert_addon_collection("com.example.demo", "agent", "Agents")
            .await
            .unwrap();
        let user_col = db.create_user_collection("My Stuff").await.unwrap();

        // A rule, a workspace override and a per-pane membership tied to the
        // addon's collection.
        db.set_collection_rules(
            "com.example.demo:Demo",
            &[(
                "com.example.demo".to_string(),
                "kind".to_string(),
                "demo".to_string(),
                None,
            )],
        )
        .await
        .unwrap();
        let override_item = crate::db::collections::CollectionOverride {
            workspace_id: ws_id,
            collection_id: "com.example.demo:Demo".to_string(),
            enabled: true,
        };
        db.set_workspace_collection_overrides(ws_id, &[override_item])
            .await
            .unwrap();

        // Create a pane with the addon's collection as its legacy default and
        // an explicit pane_collections membership row.
        let mut layout = crate::layout::TabLayout::new(tab_id);
        let (diff, temp_id) =
            crate::layout::tiling::new_pane(&mut layout, "demo", "a", None, serde_json::json!({}), None)
                .unwrap();
        let map = db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let pane_id = *map.get(&temp_id).unwrap();
        db.set_pane_collection_membership(pane_id, "com.example.demo:Demo", true)
            .await
            .unwrap();
        // The membership setter itself clears the matching legacy default, so
        // set it afterwards to model a stale default pointing at the addon's
        // collection that uninstall must clean up.
        sqlx::query("UPDATE panes SET collection = 'Demo' WHERE id = ?1")
            .bind(pane_id)
            .execute(db.pool())
            .await
            .unwrap();

        // Sanity: everything is present before uninstall.
        assert!(db.get_collection("com.example.demo:Demo").await.unwrap().is_some());
        assert_eq!(db.list_collection_rules("com.example.demo:Demo").await.unwrap().len(), 1);
        assert_eq!(
            db.get_workspace_collection_overrides(ws_id)
                .await
                .unwrap()
                .len(),
            1
        );
        assert_eq!(db.get_pane_collections(pane_id).await.unwrap(), vec!["com.example.demo:Demo"]);
        let pane = db.get_pane(pane_id).await.unwrap().unwrap();
        assert_eq!(pane.collection.as_deref(), Some("Demo"));

        // Uninstall → addon collections + their dependent rows are gone, the
        // legacy pane default is cleared, the user collection stays.
        db.uninstall_addon("com.example.demo").await.unwrap();

        assert!(db.get_installed_addon("com.example.demo").await.unwrap().is_none());
        assert!(db.get_collection("com.example.demo:Demo").await.unwrap().is_none());
        assert!(db.get_collection("com.example.demo:agent").await.unwrap().is_none());
        assert!(db.get_collection(&user_col.id).await.unwrap().is_some());
        assert!(db.list_collection_rules("com.example.demo:Demo").await.unwrap().is_empty());
        assert!(db.get_workspace_collection_overrides(ws_id).await.unwrap().is_empty());
        assert!(db.get_pane_collections(pane_id).await.unwrap().is_empty());
        let pane = db.get_pane(pane_id).await.unwrap().unwrap();
        assert!(pane.collection.is_none());
    }

    #[tokio::test]
    async fn uninstall_keeps_collections_from_other_addons() {
        let db = test_db().await;
        let (tab_id, _) = seed_tab(&db).await;

        db.install_addon(&sample_entry("com.example.alpha")).await.unwrap();
        db.install_addon(&sample_entry("com.example.beta")).await.unwrap();
        db.upsert_addon_collection("com.example.alpha", "Shared", "Alpha Shared")
            .await
            .unwrap();
        db.upsert_addon_collection("com.example.beta", "Shared", "Beta Shared")
            .await
            .unwrap();

        // A pane whose legacy default references the shared source id.
        let mut layout = crate::layout::TabLayout::new(tab_id);
        let (diff, temp_id) =
            crate::layout::tiling::new_pane(&mut layout, "alpha", "a", None, serde_json::json!({}), None)
                .unwrap();
        let map = db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let pane_id = *map.get(&temp_id).unwrap();
        sqlx::query("UPDATE panes SET collection = 'Shared' WHERE id = ?1")
            .bind(pane_id)
            .execute(db.pool())
            .await
            .unwrap();

        // Same source id on both addons: removing alpha must keep beta's
        // collection — and the pane keeps its legacy default because beta
        // still declares the source.
        db.uninstall_addon("com.example.alpha").await.unwrap();

        assert!(db.get_collection("com.example.alpha:Shared").await.unwrap().is_none());
        assert!(db.get_collection("com.example.beta:Shared").await.unwrap().is_some());
        let pane = db.get_pane(pane_id).await.unwrap().unwrap();
        assert_eq!(pane.collection.as_deref(), Some("Shared"));
    }

    #[tokio::test]
    async fn prune_removes_collections_of_addons_gone_from_disk() {
        let db = test_db().await;
        let (tab_id, ws_id) = seed_tab(&db).await;

        // Two addons installed; only one remains on disk (simulated by the
        // active set passed to the prune — as when the folder was deleted
        // directly from the addons dir, bypassing uninstall).
        db.install_addon(&sample_entry("com.example.gone")).await.unwrap();
        db.install_addon(&sample_entry("com.example.here")).await.unwrap();
        db.upsert_addon_collection("com.example.gone", "Gone", "Gone Col")
            .await
            .unwrap();
        db.upsert_addon_collection("com.example.here", "Here", "Here Col")
            .await
            .unwrap();
        let user_col = db.create_user_collection("My Stuff").await.unwrap();

        db.set_collection_rules(
            "com.example.gone:Gone",
            &[(
                "com.example.gone".to_string(),
                "kind".to_string(),
                "gone".to_string(),
                None,
            )],
        )
        .await
        .unwrap();
        let override_item = crate::db::collections::CollectionOverride {
            workspace_id: ws_id,
            collection_id: "com.example.gone:Gone".to_string(),
            enabled: true,
        };
        db.set_workspace_collection_overrides(ws_id, &[override_item])
            .await
            .unwrap();

        let mut layout = crate::layout::TabLayout::new(tab_id);
        let (diff, temp_id) =
            crate::layout::tiling::new_pane(&mut layout, "gone", "a", None, serde_json::json!({}), None)
                .unwrap();
        let map = db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let pane_id = *map.get(&temp_id).unwrap();
        db.set_pane_collection_membership(pane_id, "com.example.gone:Gone", true)
            .await
            .unwrap();
        sqlx::query("UPDATE panes SET collection = 'Gone' WHERE id = ?1")
            .bind(pane_id)
            .execute(db.pool())
            .await
            .unwrap();

        // Reconcile with only the surviving addon active. The core terminal
        // addon is seeded by a migration (com.zem.terminal:agent + its rule);
        // core ids are never pruned, so even though com.zem.terminal is not in
        // the active set here, its seeded collection must survive.
        let active: std::collections::HashSet<String> =
            std::collections::HashSet::from(["com.example.here".to_string()]);
        let pruned = db.prune_stale_addon_collections(&active).await.unwrap();
        assert_eq!(pruned, 1);

        // Gone addon's collection + dependents are removed; the surviving
        // addon's and the user's collections stay; the legacy pane default
        // is cleared; the seeded core collection is untouched.
        assert!(db.get_collection("com.example.gone:Gone").await.unwrap().is_none());
        assert!(db.get_collection("com.example.here:Here").await.unwrap().is_some());
        assert!(db.get_collection("com.zem.terminal:agent").await.unwrap().is_some());
        assert_eq!(
            db.list_collection_rules("com.zem.terminal:agent")
                .await
                .unwrap()
                .len(),
            1
        );
        assert!(db.get_collection(&user_col.id).await.unwrap().is_some());
        assert!(db.list_collection_rules("com.example.gone:Gone").await.unwrap().is_empty());
        assert!(db.get_workspace_collection_overrides(ws_id).await.unwrap().is_empty());
        assert!(db.get_pane_collections(pane_id).await.unwrap().is_empty());
        let pane = db.get_pane(pane_id).await.unwrap().unwrap();
        assert!(pane.collection.is_none());

        // The registry row remains (folder deletion bypassed uninstall) — the
        // prune only handles collections.
        assert!(db.get_installed_addon("com.example.gone").await.unwrap().is_some());

        // Idempotent: a second prune removes nothing new.
        let pruned = db.prune_stale_addon_collections(&active).await.unwrap();
        assert_eq!(pruned, 0);
    }
}
