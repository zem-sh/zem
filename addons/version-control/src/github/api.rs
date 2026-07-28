use crate::github::types::*;
use git2::Repository;
use reqwest::blocking::{Client, RequestBuilder};
use reqwest::header::{ACCEPT, AUTHORIZATION, HeaderMap, HeaderValue, USER_AGENT};

use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

const GITHUB_API_BASE: &str = "https://api.github.com";
const GITHUB_API_VERSION: &str = "2022-11-28";
const GITHUB_JSON_ACCEPT: &str = "application/vnd.github+json";
const USER_AGENT_VALUE: &str = "ZemVersionControl";
const GITHUB_REQUEST_INTERVAL: Duration = Duration::from_millis(200);

static GITHUB_REQUEST_GATE: LazyLock<Mutex<Instant>> = LazyLock::new(|| Mutex::new(Instant::now()));

#[derive(Debug, Clone)]
struct RepoSlug {
    owner: String,
    name: String,
}

struct GitHubApi {
    client: Client,
    github_token: Option<String>,
}

impl GitHubApi {
    fn new(github_token: Option<String>) -> Result<Self, String> {
        let client = Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .map_err(|e| format!("Failed to create HTTP client: {}", e))?;

        Ok(Self {
            client,
            github_token: github_token.filter(|token| !token.trim().is_empty()),
        })
    }

    fn new_authenticated(github_token: Option<String>) -> Result<Self, String> {
        if github_token.is_none() || github_token.as_deref().map(str::trim).unwrap_or("").is_empty()
        {
            return Err("GitHub token is required".to_string());
        }
        Self::new(github_token)
    }

    fn headers(&self) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(ACCEPT, HeaderValue::from_static(GITHUB_JSON_ACCEPT));
        headers.insert(USER_AGENT, HeaderValue::from_static(USER_AGENT_VALUE));
        if let Some(token) = &self.github_token {
            if let Ok(val) = HeaderValue::from_str(&format!("Bearer {}", token)) {
                headers.insert(AUTHORIZATION, val);
            }
        }
        headers
    }

    fn get(&self, path: &str) -> Result<RequestBuilder, String> {
        self.throttle()?;
        Ok(self
            .client
            .get(format!("{}{}", GITHUB_API_BASE, path))
            .headers(self.headers()))
    }

    fn post(&self, path: &str) -> Result<RequestBuilder, String> {
        self.throttle()?;
        Ok(self
            .client
            .post(format!("{}{}", GITHUB_API_BASE, path))
            .headers(self.headers()))
    }

    fn patch(&self, path: &str) -> Result<RequestBuilder, String> {
        self.throttle()?;
        Ok(self
            .client
            .patch(format!("{}{}", GITHUB_API_BASE, path))
            .headers(self.headers()))
    }

    fn put(&self, path: &str) -> Result<RequestBuilder, String> {
        self.throttle()?;
        Ok(self
            .client
            .put(format!("{}{}", GITHUB_API_BASE, path))
            .headers(self.headers()))
    }

    fn delete(&self, path: &str) -> Result<RequestBuilder, String> {
        self.throttle()?;
        Ok(self
            .client
            .delete(format!("{}{}", GITHUB_API_BASE, path))
            .headers(self.headers()))
    }

    fn throttle(&self) -> Result<(), String> {
        let mut gate = GITHUB_REQUEST_GATE
            .lock()
            .map_err(|e| format!("Failed to acquire request gate: {}", e))?;
        let elapsed = gate.elapsed();
        if elapsed < GITHUB_REQUEST_INTERVAL {
            std::thread::sleep(GITHUB_REQUEST_INTERVAL - elapsed);
        }
        *gate = Instant::now();
        Ok(())
    }
}

fn discover_repo_slug(cwd: &str) -> Result<RepoSlug, String> {
    let repo = Repository::discover(cwd).map_err(|e| format!("Failed to discover repository: {}", e))?;

    let remote = repo
        .find_remote("origin")
        .map_err(|e| format!("No 'origin' remote found: {}", e))?;

    let url = remote
        .url()
        .ok_or_else(|| "Remote 'origin' has no URL".to_string())?;

    parse_github_slug(url)
}

fn parse_github_slug(url: &str) -> Result<RepoSlug, String> {
    // Handle SSH: git@github.com:owner/repo.git
    if url.contains("github.com:") {
        let without_prefix = url.split("github.com:").nth(1).unwrap_or("");
        let path = without_prefix.trim_end_matches(".git");
        let parts: Vec<&str> = path.split('/').collect();
        if parts.len() >= 2 {
            return Ok(RepoSlug {
                owner: parts[0].to_string(),
                name: parts[1].to_string(),
            });
        }
    }

    // Handle HTTPS: https://github.com/owner/repo.git
    if url.contains("github.com/") {
        let without_host = url.split("github.com/").nth(1).unwrap_or("");
        let path = without_host.trim_end_matches(".git").trim_end_matches('/');
        let parts: Vec<&str> = path.split('/').collect();
        if parts.len() >= 2 {
            return Ok(RepoSlug {
                owner: parts[0].to_string(),
                name: parts[1].to_string(),
            });
        }
    }

    Err("Could not parse GitHub owner/repo from remote URL".to_string())
}

pub fn github_check_auth(github_token: Option<String>) -> Result<GitHubAuthStatus, String> {
    if github_token.is_none() || github_token.as_deref().map(str::trim).unwrap_or("").is_empty() {
        return Ok(GitHubAuthStatus::NotAuthenticated);
    }
    let api = GitHubApi::new_authenticated(github_token)?;
    let resp = api
        .get("/user")?
        .send()
        .map_err(|e| format!("Request failed: {}", e))?;
    if resp.status().is_success() {
        Ok(GitHubAuthStatus::Authenticated)
    } else {
        Ok(GitHubAuthStatus::NotAuthenticated)
    }
}

pub fn github_list_prs(
    github_token: Option<String>,
    cwd: String,
    filter: Option<String>,
) -> Result<Vec<PullRequest>, String> {
    let api = GitHubApi::new_authenticated(github_token)?;
    let slug = discover_repo_slug(&cwd)?;
    let filter = filter.unwrap_or_else(|| "all".to_string());

    let path = match filter.as_str() {
        "my-prs" => {
            let user_resp = api.get("/user")?.send().map_err(|e| e.to_string())?;
            if !user_resp.status().is_success() {
                return Err("Failed to get current user".to_string());
            }
            let user: serde_json::Value = user_resp.json().map_err(|e| e.to_string())?;
            let username = user["login"].as_str().unwrap_or("");
            format!(
                "/repos/{}/{}/pulls?state=open&head={}:{}",
                slug.owner, slug.name, username, ""
            )
        }
        _ => format!("/repos/{}/{}/pulls?state=open", slug.owner, slug.name),
    };

    let resp = api.get(&path)?.send().map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        let status = resp.status();
        return Err(format!("GitHub API error: {}", status));
    }

    let prs: Vec<serde_json::Value> = resp.json().map_err(|e| e.to_string())?;

    Ok(prs
        .iter()
        .map(|pr| PullRequest {
            number: pr["number"].as_i64().unwrap_or(0),
            title: pr["title"].as_str().unwrap_or("").to_string(),
            state: pr["state"].as_str().unwrap_or("").to_string(),
            author: pr["user"]["login"].as_str().unwrap_or("").to_string(),
            created_at: pr["created_at"].as_str().map(String::from),
            updated_at: pr["updated_at"].as_str().map(String::from),
            url: pr["html_url"].as_str().map(String::from),
        })
        .collect())
}

pub fn github_get_pr_details(
    github_token: Option<String>,
    cwd: String,
    pr_number: i64,
) -> Result<PullRequestDetails, String> {
    let api = GitHubApi::new_authenticated(github_token)?;
    let slug = discover_repo_slug(&cwd)?;

    let path = format!("/repos/{}/{}/pulls/{}", slug.owner, slug.name, pr_number);
    let resp = api.get(&path)?.send().map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("GitHub API error: {}", resp.status()));
    }

    let pr: serde_json::Value = resp.json().map_err(|e| e.to_string())?;

    Ok(PullRequestDetails {
        number: pr["number"].as_i64().unwrap_or(0),
        title: pr["title"].as_str().unwrap_or("").to_string(),
        state: pr["state"].as_str().unwrap_or("").to_string(),
        author: pr["user"]["login"].as_str().unwrap_or("").to_string(),
        body: pr["body"].as_str().map(String::from),
        created_at: pr["created_at"].as_str().map(String::from),
        updated_at: pr["updated_at"].as_str().map(String::from),
        url: pr["html_url"].as_str().map(String::from),
        additions: pr["additions"].as_i64(),
        deletions: pr["deletions"].as_i64(),
        changed_files: pr["changed_files"].as_i64(),
    })
}

pub fn github_create_pull_request(
    github_token: Option<String>,
    cwd: String,
    title: String,
    body: Option<String>,
    head: String,
    base: String,
) -> Result<PullRequestDetails, String> {
    let api = GitHubApi::new_authenticated(github_token)?;
    let slug = discover_repo_slug(&cwd)?;

    let path = format!("/repos/{}/{}/pulls", slug.owner, slug.name);
    let mut payload = serde_json::json!({
        "title": title,
        "head": head,
        "base": base,
    });
    if let Some(b) = body {
        payload["body"] = serde_json::json!(b);
    }

    let resp = api
        .post(&path)?
        .json(&payload)
        .send()
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("GitHub API error: {}", resp.status()));
    }

    let pr: serde_json::Value = resp.json().map_err(|e| e.to_string())?;

    Ok(PullRequestDetails {
        number: pr["number"].as_i64().unwrap_or(0),
        title: pr["title"].as_str().unwrap_or("").to_string(),
        state: pr["state"].as_str().unwrap_or("").to_string(),
        author: pr["user"]["login"].as_str().unwrap_or("").to_string(),
        body: pr["body"].as_str().map(String::from),
        created_at: pr["created_at"].as_str().map(String::from),
        updated_at: pr["updated_at"].as_str().map(String::from),
        url: pr["html_url"].as_str().map(String::from),
        additions: pr["additions"].as_i64(),
        deletions: pr["deletions"].as_i64(),
        changed_files: pr["changed_files"].as_i64(),
    })
}

pub fn github_merge_pull_request(
    github_token: Option<String>,
    cwd: String,
    pr_number: i64,
    method: Option<String>,
) -> Result<serde_json::Value, String> {
    let api = GitHubApi::new_authenticated(github_token)?;
    let slug = discover_repo_slug(&cwd)?;

    let path = format!(
        "/repos/{}/{}/pulls/{}/merge",
        slug.owner, slug.name, pr_number
    );
    let merge_method = method.unwrap_or_else(|| "squash".to_string());
    let payload = serde_json::json!({
        "merge_method": merge_method,
    });

    let resp = api
        .put(&path)?
        .json(&payload)
        .send()
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("GitHub API error: {}", resp.status()));
    }

    resp.json().map_err(|e| e.to_string())
}

pub fn github_close_pull_request(
    github_token: Option<String>,
    cwd: String,
    pr_number: i64,
) -> Result<serde_json::Value, String> {
    let api = GitHubApi::new_authenticated(github_token)?;
    let slug = discover_repo_slug(&cwd)?;

    let path = format!("/repos/{}/{}/pulls/{}", slug.owner, slug.name, pr_number);
    let payload = serde_json::json!({
        "state": "closed",
    });

    let resp = api
        .patch(&path)?
        .json(&payload)
        .send()
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("GitHub API error: {}", resp.status()));
    }

    resp.json().map_err(|e| e.to_string())
}

pub fn github_add_pr_comment(
    github_token: Option<String>,
    cwd: String,
    pr_number: i64,
    body: String,
) -> Result<serde_json::Value, String> {
    let api = GitHubApi::new_authenticated(github_token)?;
    let slug = discover_repo_slug(&cwd)?;

    let path = format!(
        "/repos/{}/{}/issues/{}/comments",
        slug.owner, slug.name, pr_number
    );
    let payload = serde_json::json!({
        "body": body,
    });

    let resp = api
        .post(&path)?
        .json(&payload)
        .send()
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("GitHub API error: {}", resp.status()));
    }

    resp.json().map_err(|e| e.to_string())
}

pub fn github_list_issues(
    github_token: Option<String>,
    cwd: String,
    state: Option<String>,
) -> Result<Vec<Issue>, String> {
    let api = GitHubApi::new_authenticated(github_token)?;
    let slug = discover_repo_slug(&cwd)?;
    let state = state.unwrap_or_else(|| "open".to_string());

    let path = format!(
        "/repos/{}/{}/issues?state={}",
        slug.owner, slug.name, state
    );
    let resp = api.get(&path)?.send().map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("GitHub API error: {}", resp.status()));
    }

    let issues: Vec<serde_json::Value> = resp.json().map_err(|e| e.to_string())?;

    Ok(issues
        .iter()
        .filter(|i| i["pull_request"].is_null())
        .map(|i| Issue {
            number: i["number"].as_i64().unwrap_or(0),
            title: i["title"].as_str().unwrap_or("").to_string(),
            state: i["state"].as_str().unwrap_or("").to_string(),
            author: i["user"]["login"].as_str().unwrap_or("").to_string(),
            url: i["html_url"].as_str().map(String::from),
            updated_at: i["updated_at"].as_str().map(String::from),
        })
        .collect())
}

pub fn github_list_workflows(
    github_token: Option<String>,
    cwd: String,
) -> Result<Vec<Workflow>, String> {
    let api = GitHubApi::new_authenticated(github_token)?;
    let slug = discover_repo_slug(&cwd)?;

    let path = format!("/repos/{}/{}/actions/workflows", slug.owner, slug.name);
    let resp = api.get(&path)?.send().map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("GitHub API error: {}", resp.status()));
    }

    let data: serde_json::Value = resp.json().map_err(|e| e.to_string())?;
    let workflows = data["workflows"].as_array().cloned().unwrap_or_default();

    Ok(workflows
        .iter()
        .map(|w| Workflow {
            id: w["id"].as_i64().unwrap_or(0),
            name: w["name"].as_str().unwrap_or("").to_string(),
            path: w["path"].as_str().map(String::from),
            state: w["state"].as_str().map(String::from),
        })
        .collect())
}

pub fn github_list_workflow_runs(
    github_token: Option<String>,
    cwd: String,
    per_page: Option<u32>,
) -> Result<Vec<WorkflowRun>, String> {
    let api = GitHubApi::new_authenticated(github_token)?;
    let slug = discover_repo_slug(&cwd)?;
    let per_page = per_page.unwrap_or(20);

    let path = format!(
        "/repos/{}/{}/actions/runs?per_page={}",
        slug.owner, slug.name, per_page
    );
    let resp = api.get(&path)?.send().map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("GitHub API error: {}", resp.status()));
    }

    let data: serde_json::Value = resp.json().map_err(|e| e.to_string())?;
    let runs = data["workflow_runs"].as_array().cloned().unwrap_or_default();

    Ok(runs
        .iter()
        .map(|r| WorkflowRun {
            id: r["id"].as_i64().unwrap_or(0),
            name: r["name"].as_str().map(String::from),
            display_title: r["display_title"].as_str().map(String::from),
            status: r["status"].as_str().map(String::from),
            conclusion: r["conclusion"].as_str().map(String::from),
            created_at: r["created_at"].as_str().map(String::from),
            updated_at: r["updated_at"].as_str().map(String::from),
            url: r["html_url"].as_str().map(String::from),
            head_branch: r["head_branch"].as_str().map(String::from),
        })
        .collect())
}
