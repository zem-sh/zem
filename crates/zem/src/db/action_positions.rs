use anyhow::Result;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActionPosition {
    pub addon_id: String,
    pub item_type: String,
    pub item_id: String,
    pub location: String,
    pub sort_order: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActionWorkspaceOverride {
    pub workspace_id: i32,
    pub addon_id: String,
    pub item_type: String,
    pub item_id: String,
    pub location: String,
    pub sort_order: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EffectiveActionPosition {
    pub addon_id: String,
    pub item_id: String,
    pub item_type: String,
    pub location: String,
    pub sort_order: i32,
    pub is_global: bool,
}

impl super::Database {
    pub async fn get_global_positions(&self) -> Result<Vec<ActionPosition>> {
        let rows = sqlx::query_as::<_, (String, String, String, String, i32)>(
            "SELECT addon_id, item_type, item_id, location, sort_order FROM action_positions ORDER BY sort_order",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|r| ActionPosition {
                addon_id: r.0,
                item_type: r.1,
                item_id: r.2,
                location: r.3,
                sort_order: r.4,
            })
            .collect())
    }

    pub async fn set_global_positions(&self, positions: &[ActionPosition]) -> Result<()> {
        let mut tx = self.pool.begin().await?;

        sqlx::query("DELETE FROM action_positions")
            .execute(&mut *tx)
            .await?;

        for s in positions {
            sqlx::query(
                "INSERT INTO action_positions (addon_id, item_type, item_id, location, sort_order) VALUES (?1, ?2, ?3, ?4, ?5)",
            )
            .bind(&s.addon_id)
            .bind(&s.item_type)
            .bind(&s.item_id)
            .bind(&s.location)
            .bind(s.sort_order)
            .execute(&mut *tx)
            .await?;
        }

        tx.commit().await?;
        Ok(())
    }

    pub async fn get_workspace_overrides(
        &self,
        workspace_id: i32,
    ) -> Result<Vec<ActionWorkspaceOverride>> {
        let rows = sqlx::query_as::<_, (i32, String, String, String, String, i32)>(
            "SELECT workspace_id, addon_id, item_type, item_id, location, sort_order FROM action_workspace_overrides WHERE workspace_id = ?1 ORDER BY sort_order",
        )
        .bind(workspace_id)
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|r| ActionWorkspaceOverride {
                workspace_id: r.0,
                addon_id: r.1,
                item_type: r.2,
                item_id: r.3,
                location: r.4,
                sort_order: r.5,
            })
            .collect())
    }

    pub async fn set_workspace_overrides(
        &self,
        workspace_id: i32,
        overrides: &[ActionWorkspaceOverride],
    ) -> Result<()> {
        let mut tx = self.pool.begin().await?;

        sqlx::query("DELETE FROM action_workspace_overrides WHERE workspace_id = ?1")
            .bind(workspace_id)
            .execute(&mut *tx)
            .await?;

        for o in overrides {
            sqlx::query(
                "INSERT INTO action_workspace_overrides (workspace_id, addon_id, item_type, item_id, location, sort_order) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            )
            .bind(o.workspace_id)
            .bind(&o.addon_id)
            .bind(&o.item_type)
            .bind(&o.item_id)
            .bind(&o.location)
            .bind(o.sort_order)
            .execute(&mut *tx)
            .await?;
        }

        tx.commit().await?;
        Ok(())
    }

    pub async fn get_effective_positions(
        &self,
        workspace_id: Option<i32>,
    ) -> Result<Vec<EffectiveActionPosition>> {
        let global = self.get_global_positions().await?;

        let overrides = if let Some(ws_id) = workspace_id {
            self.get_workspace_overrides(ws_id).await?
        } else {
            vec![]
        };

        let mut items: Vec<EffectiveActionPosition> = global
            .into_iter()
            .map(|g| {
                let override_item = overrides.iter().find(|o| {
                    o.addon_id == g.addon_id && o.item_type == g.item_type && o.item_id == g.item_id
                });
                EffectiveActionPosition {
                    addon_id: g.addon_id,
                    item_id: g.item_id,
                    item_type: g.item_type,
                    location: override_item
                        .map(|o| o.location.clone())
                        .unwrap_or(g.location),
                    sort_order: override_item.map(|o| o.sort_order).unwrap_or(g.sort_order),
                    is_global: override_item.is_none(),
                }
            })
            .collect();

        items.sort_by_key(|i| i.sort_order);
        Ok(items)
    }
}
