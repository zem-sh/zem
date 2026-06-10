use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct User {
    pub uuid: String,
    pub username: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UsersFile {
    pub users: Vec<User>,
}

pub struct UserManager {
    path: PathBuf,
    users: UsersFile,
}

impl UserManager {
    pub fn new(home_dir: &PathBuf) -> Result<Self> {
        let path = home_dir.join("users.json");
        let users = if path.exists() {
            let data = fs::read_to_string(&path)
                .context("failed to read users.json")?;
            serde_json::from_str(&data)
                .context("failed to parse users.json")?
        } else {
            UsersFile { users: Vec::new() }
        };
        Ok(Self { path, users })
    }

    pub fn add_user(&mut self, username: &str) -> Result<User> {
        if self.users.users.iter().any(|u| u.username == username) {
            anyhow::bail!("user '{}' already exists", username);
        }
        let user = User {
            uuid: Uuid::new_v4().to_string(),
            username: username.to_string(),
        };
        self.users.users.push(user.clone());
        self.save()?;
        Ok(user)
    }

    pub fn remove_user(&mut self, uuid: &str) -> Result<User> {
        let idx = self.users.users.iter().position(|u| u.uuid == uuid)
            .ok_or_else(|| anyhow::anyhow!("user not found: {}", uuid))?;
        let user = self.users.users.remove(idx);
        self.save()?;
        Ok(user)
    }

    pub fn get_user(&self, uuid: &str) -> Option<&User> {
        self.users.users.iter().find(|u| u.uuid == uuid)
    }

    pub fn list_users(&self) -> &[User] {
        &self.users.users
    }

    pub fn validate_user(&self, uuid: &str) -> Result<&User> {
        self.get_user(uuid)
            .ok_or_else(|| anyhow::anyhow!("invalid user UUID: {}", uuid))
    }

    fn save(&self) -> Result<()> {
        let data = serde_json::to_string_pretty(&self.users)
            .context("failed to serialize users")?;
        fs::write(&self.path, data)
            .context("failed to write users.json")?;
        Ok(())
    }
}
