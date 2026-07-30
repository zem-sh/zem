use serde::de::DeserializeOwned;
use serde::Deserialize;

pub fn parse_payload<T: DeserializeOwned>(payload: Option<&str>) -> Result<T, String> {
    serde_json::from_str(payload.unwrap_or("{}")).map_err(|e| format!("invalid payload: {}", e))
}

#[derive(Deserialize)]
pub struct CwdPayload {
    pub cwd: String,
}

#[derive(Deserialize)]
pub struct FilePayload {
    pub cwd: String,
    pub file: String,
}

#[derive(Deserialize)]
pub struct CommitPayload {
    pub cwd: String,
    pub message: String,
}

#[derive(Deserialize)]
pub struct DiffPayload {
    pub cwd: String,
    pub file: String,
    #[serde(default)]
    pub staged: bool,
}

#[derive(Deserialize)]
pub struct BranchPayload {
    pub cwd: String,
    pub branch: String,
}

#[derive(Deserialize)]
pub struct CreateBranchPayload {
    pub cwd: String,
    pub name: String,
    #[serde(default)]
    pub from: Option<String>,
}

#[derive(Deserialize)]
pub struct RemotePayload {
    pub cwd: String,
    #[serde(default)]
    pub remote: Option<String>,
    #[serde(default)]
    pub branch: Option<String>,
}

#[derive(Deserialize)]
pub struct StashPayload {
    pub cwd: String,
    #[serde(default)]
    pub message: Option<String>,
    #[serde(default)]
    pub include_untracked: bool,
    #[serde(default)]
    pub files: Option<Vec<String>>,
}

#[derive(Deserialize)]
pub struct StashIndexPayload {
    pub cwd: String,
    pub index: usize,
}

#[derive(Deserialize)]
pub struct LogPayload {
    pub cwd: String,
    #[serde(default)]
    pub limit: Option<u32>,
    #[serde(default)]
    pub skip: Option<u32>,
}

#[derive(Deserialize)]
pub struct RefreshPayload {
    pub cwd: String,
}
