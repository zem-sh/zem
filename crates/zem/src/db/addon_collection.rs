use anyhow::Result;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddonCollectionSetting {
    pub addon_id: String,
    pub collection_id: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddonCollectionOverride {
    pub workspace_id: i32,
    pub addon_id: String,
    pub collection_id: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EffectiveAddonCollection {
    pub addon_id: String,
    pub collection_id: String,
    pub enabled: bool,
    pub is_global: bool,
}

impl super::Database {
    pub async fn get_global_addon_collection_settings(&self) -> Result<Vec<AddonCollectionSetting>> {
        let rows = sqlx::query_as::<_, (String, String, bool)>(
            "SELECT addon_id, collection_id, enabled FROM addon_collection_settings ORDER BY collection_id",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|r| AddonCollectionSetting {
                addon_id: r.0,
                collection_id: r.1,
                enabled: r.2,
            })
            .collect())
    }

    pub async fn set_global_addon_collection_settings(&self, settings: &[AddonCollectionSetting]) -> Result<()> {
        let mut tx = self.pool.begin().await?;

        sqlx::query("DELETE FROM addon_collection_settings")
            .execute(&mut *tx)
            .await?;

        for s in settings {
            sqlx::query(
                "INSERT INTO addon_collection_settings (addon_id, collection_id, enabled) VALUES (?1, ?2, ?3)",
            )
            .bind(&s.addon_id)
            .bind(&s.collection_id)
            .bind(s.enabled)
            .execute(&mut *tx)
            .await?;
        }

        tx.commit().await?;
        Ok(())
    }

    pub async fn get_workspace_addon_collection_overrides(&self, workspace_id: i32) -> Result<Vec<AddonCollectionOverride>> {
        let rows = sqlx::query_as::<_, (i32, String, String, bool)>(
            "SELECT workspace_id, addon_id, collection_id, enabled FROM addon_collection_overrides WHERE workspace_id = ?1 ORDER BY collection_id",
        )
        .bind(workspace_id)
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|r| AddonCollectionOverride {
                workspace_id: r.0,
                addon_id: r.1,
                collection_id: r.2,
                enabled: r.3,
            })
            .collect())
    }

    pub async fn set_workspace_addon_collection_overrides(&self, workspace_id: i32, overrides: &[AddonCollectionOverride]) -> Result<()> {
        let mut tx = self.pool.begin().await?;

        sqlx::query("DELETE FROM addon_collection_overrides WHERE workspace_id = ?1")
            .bind(workspace_id)
            .execute(&mut *tx)
            .await?;

        for o in overrides {
            sqlx::query(
                "INSERT INTO addon_collection_overrides (workspace_id, addon_id, collection_id, enabled) VALUES (?1, ?2, ?3, ?4)",
            )
            .bind(o.workspace_id)
            .bind(&o.addon_id)
            .bind(&o.collection_id)
            .bind(o.enabled)
            .execute(&mut *tx)
            .await?;
        }

        tx.commit().await?;
        Ok(())
    }

    pub async fn get_effective_addon_collection_settings(&self, workspace_id: Option<i32>) -> Result<Vec<EffectiveAddonCollection>> {
        let global = self.get_global_addon_collection_settings().await?;

        let overrides = if let Some(ws_id) = workspace_id {
            self.get_workspace_addon_collection_overrides(ws_id).await?
        } else {
            vec![]
        };

        let items: Vec<EffectiveAddonCollection> = global
            .into_iter()
            .map(|g| {
                let override_item = overrides.iter().find(|o| {
                    o.addon_id == g.addon_id && o.collection_id == g.collection_id
                });
                EffectiveAddonCollection {
                    addon_id: g.addon_id,
                    collection_id: g.collection_id,
                    enabled: override_item.map(|o| o.enabled).unwrap_or(g.enabled),
                    is_global: override_item.is_none(),
                }
            })
            .collect();

        Ok(items)
    }
}
