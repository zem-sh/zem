use anyhow::Result;

use super::Database;

impl Database {
    pub async fn get_setting(&self, key: &str) -> Result<Option<String>> {
        let row = sqlx::query_as::<_, (String,)>("SELECT value FROM app_settings WHERE key = ?1")
            .bind(key)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.map(|r| r.0))
    }

    pub async fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        sqlx::query(
            "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        .bind(key)
        .bind(value)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// Server-wide default layout engine for new tabs. Falls back to tiling
    /// while the setting is unset or blank.
    pub async fn default_layout_type(&self) -> Result<String> {
        Ok(self
            .get_setting(crate::layout::DEFAULT_LAYOUT_SETTING_KEY)
            .await?
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| crate::layout::LAYOUT_TYPE_TILING.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::Database;

    async fn test_db() -> Database {
        static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let seq = SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let path = format!("/tmp/zem_settings_test_{}_{}.db", std::process::id(), seq);
        let _ = std::fs::remove_file(&path);
        let db = Database::new(&path).await.unwrap();
        db.migrate().await.unwrap();
        db
    }

    #[tokio::test]
    async fn default_layout_is_tiling_until_set() {
        let db = test_db().await;
        assert_eq!(db.default_layout_type().await.unwrap(), "tiling");

        // Any engine id round-trips verbatim — an add-on layout is
        // `<addon>:<layout>` and must survive untouched.
        db.set_setting(crate::layout::DEFAULT_LAYOUT_SETTING_KEY, "floating")
            .await
            .unwrap();
        assert_eq!(db.default_layout_type().await.unwrap(), "floating");

        db.set_setting(crate::layout::DEFAULT_LAYOUT_SETTING_KEY, "acme:layout")
            .await
            .unwrap();
        assert_eq!(db.default_layout_type().await.unwrap(), "acme:layout");

        // A blank value falls back to the built-in tiling engine.
        db.set_setting(crate::layout::DEFAULT_LAYOUT_SETTING_KEY, "  ")
            .await
            .unwrap();
        assert_eq!(db.default_layout_type().await.unwrap(), "tiling");
    }
}
