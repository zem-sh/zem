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

    pub async fn uninstall_addon(&self, id: &str) -> Result<()> {
        sqlx::query("DELETE FROM addon_registry WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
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
                let platforms: Vec<String> =
                    serde_json::from_str(&r.8).unwrap_or_default();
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
            let platforms: Vec<String> =
                serde_json::from_str(&r.8).unwrap_or_default();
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
