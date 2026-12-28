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
pub struct EffectiveActionPosition {
    pub addon_id: String,
    pub item_id: String,
    pub item_type: String,
    pub location: String,
    pub sort_order: i32,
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

    pub async fn get_effective_positions(&self) -> Result<Vec<EffectiveActionPosition>> {
        let global = self.get_global_positions().await?;

        let mut items: Vec<EffectiveActionPosition> = global
            .into_iter()
            .map(|g| EffectiveActionPosition {
                addon_id: g.addon_id,
                item_id: g.item_id,
                item_type: g.item_type,
                location: g.location,
                sort_order: g.sort_order,
            })
            .collect();

        items.sort_by_key(|i| i.sort_order);
        Ok(items)
    }
}
