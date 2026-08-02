use serde::de::DeserializeOwned;
use serde::Deserialize;

pub fn parse_payload<T: DeserializeOwned>(payload: Option<&str>) -> Result<T, String> {
    serde_json::from_str(payload.unwrap_or("{}")).map_err(|e| format!("invalid payload: {}", e))
}

/// Resolve the working directory for the current pane from the injected
/// project cwd (set by the server). Returns an error when unknown.
pub fn require_cwd(ctx: &zem_addon_sdk::AddonContext) -> Result<String, String> {
    let cwd = ctx.cwd();
    if cwd.is_empty() {
        return Err("no working directory for this project".to_string());
    }
    Ok(cwd.to_string())
}

#[derive(Deserialize)]
pub struct FilePayload {
    pub file: String,
}

#[derive(Deserialize)]
pub struct CommitPayload {
    pub message: String,
}

#[derive(Deserialize)]
pub struct DiffPayload {
    pub file: String,
    #[serde(default)]
    pub staged: bool,
}

#[derive(Deserialize)]
pub struct ResolveConflictPayload {
    pub file: String,
    pub content: String,
}

#[derive(Deserialize)]
pub struct BranchPayload {
    pub branch: String,
}

#[derive(Deserialize)]
pub struct CreateBranchPayload {
    pub name: String,
    #[serde(default)]
    pub from: Option<String>,
}

#[derive(Deserialize)]
pub struct RemotePayload {
    #[serde(default)]
    pub remote: Option<String>,
    #[serde(default)]
    pub branch: Option<String>,
}

#[derive(Deserialize)]
pub struct StashPayload {
    #[serde(default)]
    pub message: Option<String>,
    #[serde(default)]
    pub include_untracked: bool,
    #[serde(default)]
    pub files: Option<Vec<String>>,
}

#[derive(Deserialize)]
pub struct StashIndexPayload {
    pub index: usize,
}

#[derive(Deserialize)]
pub struct LogPayload {
    #[serde(default)]
    pub limit: Option<u32>,
    #[serde(default)]
    pub skip: Option<u32>,
}

#[derive(Deserialize)]
pub struct GithubTokenPayload {
    pub token: String,
}

#[derive(Deserialize)]
pub struct GithubListPayload {
    #[serde(default)]
    pub state: Option<String>,
}

#[derive(Deserialize)]
pub struct GithubPrNumberPayload {
    pub number: u64,
}

#[derive(Deserialize)]
pub struct GithubCreatePrPayload {
    pub title: String,
    #[serde(default)]
    pub head: Option<String>,
    #[serde(default)]
    pub base: Option<String>,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub draft: bool,
}

#[derive(Deserialize)]
pub struct GithubPrStatePayload {
    pub number: u64,
    pub state: String,
}

#[derive(Deserialize)]
pub struct GithubMergePayload {
    pub number: u64,
    #[serde(default)]
    pub method: Option<String>,
}
