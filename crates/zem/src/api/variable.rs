use axum::extract::{Extension, Query};
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use utoipa::IntoParams;

use super::api_types::{
    validate_name, ApiResponse, ListResponse, SetVariableBody, MAX_BODY_LEN, MAX_VALUE_LEN,
};
use super::context::AppContext;
use super::guard::{check_access, Permission};
use super::helpers::{bad_request, not_found, Result};
use super::middleware::AuthUser;

use crate::types::Variable;

/// Ceiling on a rendered text: far above any real expanded command, and low
/// enough that the worst case stays a bounded allocation.
const MAX_RENDERED_LEN: usize = 262_144;

pub fn router() -> Router<()> {
    Router::new()
        .route(
            "/",
            get(list_variables)
                .put(set_variable)
                .delete(remove_variable),
        )
        .route("/resolve", get(resolve_variables))
        .route("/render", post(render_variables))
}

#[derive(Deserialize, IntoParams)]
pub struct VarQuery {
    pid: Option<i32>,
    pane: Option<i32>,
    key: Option<String>,
    environment: Option<String>,
}

/// Resolve the session and environment a variable lookup targets. When a pane
/// id is given, both are derived from the pane itself (pane → tab → session,
/// session's active environment) so a pane can never read another session's
/// variables; an explicit `environment` name may still override the env.
async fn resolve_scope(
    ctx: &AppContext,
    pid: Option<i32>,
    pane: Option<i32>,
    environment: Option<String>,
) -> Result<(i32, String)> {
    let (session_id, env) = if let Some(pane_id) = pane {
        let session_id = super::helpers::get_session_id_for_pane(&ctx.db, pane_id)
            .await
            .ok_or_else(|| not_found("pane not found"))?;
        let env = match environment {
            Some(name) => name,
            None => ctx
                .db
                .resolve_environment_for_session(session_id)
                .await
                .map_err(|_| not_found("session not found"))?,
        };
        (session_id, env)
    } else {
        (
            pid.unwrap_or(0),
            environment.unwrap_or_else(|| "development".to_string()),
        )
    };
    Ok((session_id, env))
}

/// Replace `[[KEY]]` placeholders with resolved values. Unresolved keys are
/// left verbatim and reported so callers can show them.
pub(crate) fn render_text(text: &str, vars: &std::collections::HashMap<String, String>) -> (String, Vec<String>) {
    let mut out = String::with_capacity(text.len());
    let mut unresolved = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find("[[") {
        out.push_str(&rest[..start]);
        let after = &rest[start + 2..];
        match after.find("]]") {
            Some(end) => {
                let key = after[..end].trim();
                match vars.get(key) {
                    Some(value) => out.push_str(value),
                    None => {
                        if !unresolved.iter().any(|k: &String| k == key) {
                            unresolved.push(key.to_string());
                        }
                        out.push_str(&rest[start..start + 2 + end + 2]);
                    }
                }
                rest = &after[end + 2..];
            }
            None => {
                out.push_str(&rest[start..]);
                rest = "";
                break;
            }
        }
    }
    out.push_str(rest);
    (out, unresolved)
}

#[cfg(test)]
mod tests {
    use super::render_text;
    use std::collections::HashMap;

    fn vars(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect()
    }

    #[test]
    fn substitutes_known_keys() {
        let (out, unresolved) = render_text(
            "env is [[ENV]] on [[HOST]]",
            &vars(&[("ENV", "staging"), ("HOST", "db-1")]),
        );
        assert_eq!(out, "env is staging on db-1");
        assert!(unresolved.is_empty());
    }

    #[test]
    fn leaves_unknown_keys_verbatim_and_reports_them() {
        let (out, unresolved) = render_text("hello [[MISSING]] [[A]]", &vars(&[("A", "1")]));
        assert_eq!(out, "hello [[MISSING]] 1");
        assert_eq!(unresolved, vec!["MISSING".to_string()]);
    }

    #[test]
    fn reports_each_unresolved_key_once() {
        let (_, unresolved) = render_text("[[X]] and [[X]]", &HashMap::new());
        assert_eq!(unresolved, vec!["X".to_string()]);
    }

    #[test]
    fn trims_whitespace_inside_brackets() {
        let (out, _) = render_text("[[ ENV ]]", &vars(&[("ENV", "staging")]));
        assert_eq!(out, "staging");
    }

    #[test]
    fn unterminated_bracket_is_left_alone() {
        let (out, unresolved) = render_text("no closing [[here", &HashMap::new());
        assert_eq!(out, "no closing [[here");
        assert!(unresolved.is_empty());
    }

    #[test]
    fn plain_text_is_untouched() {
        let (out, unresolved) = render_text("nothing special", &HashMap::new());
        assert_eq!(out, "nothing special");
        assert!(unresolved.is_empty());
    }
}

#[utoipa::path(get, path = "/api/variable", tag = "variables",
    params(("pid" = Option<i32>, Query), ("key" = Option<String>, Query), ("environment" = Option<String>, Query)),
    responses((status = 200, body = ApiResponse<ListResponse<Variable>>))
)]
pub async fn list_variables(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<VarQuery>,
) -> Result<Json<ApiResponse<ListResponse<Variable>>>> {
    let pid = params.pid.unwrap_or(0);
    let env = params.environment.as_deref().unwrap_or("development");

    if let Some(key) = &params.key {
        let var = ctx
            .db
            .get_variable(pid, env, key)
            .await?
            .ok_or_else(|| not_found("variable not found"))?;
        Ok(Json(ApiResponse {
            data: ListResponse { items: vec![var] },
        }))
    } else {
        let vars = ctx
            .db
            .list_variables(pid, params.environment.as_deref())
            .await?;
        Ok(Json(ApiResponse {
            data: ListResponse { items: vars },
        }))
    }
}

/// What a variable lookup resolved to, and from where. The session and
/// environment are part of the answer so a client can tell which environment
/// it is looking at and can match server events (`variable_updated`,
/// `environment_changed`) against what it is showing.
#[derive(Serialize, utoipa::ToSchema)]
pub struct ResolvedVariables {
    pub session_id: i32,
    pub environment: String,
    pub variables: std::collections::HashMap<String, String>,
}

#[utoipa::path(get, path = "/api/variable/resolve", tag = "variables",
    params(("pid" = Option<i32>, Query), ("pane" = Option<i32>, Query), ("environment" = Option<String>, Query)),
    responses((status = 200, body = ApiResponse<ResolvedVariables>))
)]
pub async fn resolve_variables(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<VarQuery>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<ResolvedVariables>>> {
    check_access(&auth, &Permission::Read)?;
    let (session_id, env) = resolve_scope(&ctx, params.pid, params.pane, params.environment).await?;
    let variables = ctx.db.resolve_variable(session_id, &env).await?;
    Ok(Json(ApiResponse {
        data: ResolvedVariables {
            session_id,
            environment: env,
            variables,
        },
    }))
}

#[derive(Deserialize, utoipa::ToSchema)]
pub struct RenderBody {
    pub pane_id: i32,
    pub text: String,
    pub environment: Option<String>,
}

#[derive(serde::Serialize, utoipa::ToSchema)]
pub struct RenderResponse {
    pub text: String,
    pub session_id: i32,
    pub environment: String,
    pub unresolved: Vec<String>,
}

#[utoipa::path(post, path = "/api/variable/render", tag = "variables",
    request_body = RenderBody,
    responses((status = 200, body = ApiResponse<RenderResponse>))
)]
pub async fn render_variables(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<RenderBody>,
) -> Result<Json<ApiResponse<RenderResponse>>> {
    check_access(&auth, &Permission::Read)?;
    // Every `[[KEY]]` in the text expands to that variable's whole value, so the
    // rendered result is `text × largest value`, not `text + value`. Without a
    // bound, one read-only request multiplies every stored variable into a
    // string the server has to build and ship.
    if body.text.len() > MAX_BODY_LEN {
        return Err(bad_request(format!(
            "text exceeds maximum length of {MAX_BODY_LEN}"
        )));
    }
    let (session_id, env) = resolve_scope(
        &ctx,
        None,
        Some(body.pane_id),
        body.environment.clone(),
    )
    .await?;
    let vars = ctx.db.resolve_variable(session_id, &env).await?;
    let placeholders = body.text.matches("[[").count();
    let largest_value = vars.values().map(|v| v.len()).max().unwrap_or(0);
    if body
        .text
        .len()
        .saturating_add(placeholders.saturating_mul(largest_value))
        > MAX_RENDERED_LEN
    {
        return Err(bad_request(format!(
            "rendered text would exceed maximum length of {MAX_RENDERED_LEN}"
        )));
    }
    let (text, unresolved) = render_text(&body.text, &vars);
    Ok(Json(ApiResponse {
        data: RenderResponse {
            text,
            session_id,
            environment: env,
            unresolved,
        },
    }))
}

#[utoipa::path(put, path = "/api/variable", tag = "variables",
    request_body = SetVariableBody,
    responses((status = 200, body = ApiResponse<Variable>))
)]
pub async fn set_variable(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<SetVariableBody>,
) -> Result<Json<ApiResponse<Variable>>> {
    validate_name(&body.key).map_err(bad_request)?;
    if body.value.len() > MAX_VALUE_LEN {
        return Err(bad_request(format!(
            "value exceeds maximum length of {}",
            MAX_VALUE_LEN
        )));
    }
    check_access(&auth, &Permission::Write)?;
    let env = body
        .environment
        .unwrap_or_else(|| "development".to_string());
    let var = ctx
        .db
        .set_variable(body.session_id, &env, &body.key, &body.value)
        .await?;

    let event_payload = serde_json::json!({
        "session_id": body.session_id,
        "key": body.key,
        "environment": env,
    });
    ctx.addon_manager
        .fire_app_event("variable_updated", &event_payload)
        .await;
    ctx.broadcast_event("variable_updated", &event_payload);

    tracing::info!(
        session_id = body.session_id,
        key = %body.key,
        environment = %env,
        user = %auth.username,
        "variable set"
    );

    Ok(Json(ApiResponse { data: var }))
}

#[utoipa::path(delete, path = "/api/variable", tag = "variables",
    params(("pid" = Option<i32>, Query), ("key" = Option<String>, Query), ("environment" = Option<String>, Query)),
    responses((status = 204), (status = 404))
)]
pub async fn remove_variable(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<VarQuery>,
    auth: AuthUser,
) -> Result<StatusCode> {
    let pid = params.pid.unwrap_or(0);
    let key = params.key.unwrap_or_default();
    let env = params.environment.as_deref().unwrap_or("development");

    check_access(&auth, &Permission::Write)?;

    ctx.db.remove_variable(pid, env, &key).await?;

    let event_payload = serde_json::json!({ "session_id": pid, "key": key, "environment": env });
    ctx.addon_manager
        .fire_app_event("variable_deleted", &event_payload)
        .await;
    ctx.broadcast_event("variable_deleted", &event_payload);

    tracing::info!(
        session_id = pid,
        key = %key,
        environment = %env,
        user = %auth.username,
        "variable removed"
    );

    Ok(StatusCode::NO_CONTENT)
}
