use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub enum GitHubAuthStatus {
    Authenticated,
    NotAuthenticated,
}

#[derive(Serialize)]
pub struct PullRequest {
    pub number: i64,
    pub title: String,
    pub state: String,
    pub author: String,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub url: Option<String>,
}

#[derive(Serialize)]
pub struct PullRequestDetails {
    pub number: i64,
    pub title: String,
    pub state: String,
    pub author: String,
    pub body: Option<String>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub url: Option<String>,
    pub additions: Option<i64>,
    pub deletions: Option<i64>,
    pub changed_files: Option<i64>,
}

#[derive(Serialize)]
pub struct Issue {
    pub number: i64,
    pub title: String,
    pub state: String,
    pub author: String,
    pub url: Option<String>,
    pub updated_at: Option<String>,
}

#[derive(Serialize)]
pub struct Workflow {
    pub id: i64,
    pub name: String,
    pub path: Option<String>,
    pub state: Option<String>,
}

#[derive(Serialize)]
pub struct WorkflowRun {
    pub id: i64,
    pub name: Option<String>,
    pub display_title: Option<String>,
    pub status: Option<String>,
    pub conclusion: Option<String>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub url: Option<String>,
    pub head_branch: Option<String>,
}
