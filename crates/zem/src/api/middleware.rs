use std::net::SocketAddr;
use std::sync::Arc;

use axum::extract::connect_info::ConnectInfo;
use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Extension;

use super::context::AppContext;
use super::token::{TokenRegistry, WsToken};
use super::trust::{ClientInfo, Transport};
use crate::db::{Database, User};
use crate::types::UserRole;

/// The authenticated caller, resolved by [`auth_middleware`].
///
/// Handlers never learn the caller from a client-supplied value: `uuid` is what
/// the server decided the transport implies.
#[derive(Clone, Debug)]
pub struct AuthUser {
    pub uuid: String,
    pub username: String,
    pub role: UserRole,
    /// How the caller got here. `Local` is the machine's owner.
    pub transport: Transport,
    /// The bearer token this caller presented, when it presented one.
    ///
    /// Long-lived streams keep this and re-check it, so revoking a device ends
    /// the sockets that device already opened instead of only the next request.
    pub credential: Option<String>,
    /// The tailnet login this caller was relayed with, when it arrived through
    /// `tailscale serve`. Denying that login has to end the streams it opened.
    pub tailnet_login: Option<String>,
}

impl AuthUser {
    pub fn caller_context(&self) -> zem_addon_protocol::CallerContext {
        zem_addon_protocol::CallerContext {
            user_uuid: self.uuid.clone(),
            role: match self.role {
                UserRole::Admin => zem_addon_protocol::CallerRole::Admin,
                UserRole::User => zem_addon_protocol::CallerRole::User,
                UserRole::ReadOnly => zem_addon_protocol::CallerRole::ReadOnly,
            },
        }
    }

    pub fn from_user(user: User, transport: Transport, credential: Option<String>) -> Self {
        Self {
            uuid: user.uuid,
            username: user.username,
            role: user.role,
            transport,
            credential,
            tailnet_login: None,
        }
    }

    /// Local and tailnet callers both arrive over a socket the operator chose to
    /// trust; a token holder is a remote device.
    pub fn is_owner_transport(&self) -> bool {
        !matches!(self.transport, Transport::External)
    }
}

impl<S> FromRequestParts<S> for AuthUser
where
    S: Send + Sync,
{
    type Rejection = Response;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        parts
            .extensions
            .get::<AuthUser>()
            .cloned()
            .ok_or_else(|| (StatusCode::UNAUTHORIZED, "Not authenticated").into_response())
    }
}

/// Reachable without proving who you are.
///
/// `/api/info` is what a client queries before it has any credential, to decide
/// whether this is a zem server and how to reach it. `/api/auth/pair` redeems a
/// pairing code — the code *is* the credential, so it cannot require one.
const PUBLIC_PATHS: &[&str] = &["/api/info", "/api/auth/pair"];

fn is_public(path: &str) -> bool {
    PUBLIC_PATHS.contains(&path)
}

/// Pull a `zem_…` bearer token out of the `Authorization` header.
pub fn bearer_token(headers: &HeaderMap) -> Option<String> {
    let value = headers
        .get(axum::http::header::AUTHORIZATION)?
        .to_str()
        .ok()?;
    let (scheme, token) = value.split_once(' ')?;
    if !scheme.eq_ignore_ascii_case("bearer") {
        return None;
    }
    let token = token.trim();
    if token.is_empty() {
        return None;
    }
    Some(token.to_string())
}

/// Cross-origin behaviour plus identity resolution, in one place.
///
/// CORS lives here rather than in a separate outer layer because the origin
/// decision and the identity decision read the same policy, and because a
/// rejected request still has to carry `Access-Control-Allow-Origin` or a
/// browser reports a CORS failure instead of the 401/403 that actually happened.
///
/// The list is reflective rather than static: the tailnet hostname zem may be
/// called from is discovered after startup, when `tailscale serve` is enabled.
/// Nothing is echoed for an origin the policy does not accept, so a foreign
/// page's fetch fails in the browser as well as at this middleware.
pub async fn auth_middleware(
    Extension(ctx): Extension<Arc<AppContext>>,
    Extension(token_registry): Extension<TokenRegistry>,
    req: axum::extract::Request,
    next: axum::middleware::Next,
) -> Response {
    // Classify the transport first: whether an origin is acceptable depends on
    // where the request came from, and the peer address is needed for that.
    let peer = req
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|info| info.0);
    let client = ClientInfo::classify(peer, req.headers());

    let origin = req
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let allowed_origin = origin.as_deref().filter(|origin| {
        ctx.access
            .origin_policy()
            .allows_for(Some(origin), client.transport)
    });

    let mut response = if req.method() == Method::OPTIONS {
        preflight(allowed_origin)
    } else {
        authenticate(ctx, token_registry, client, req, next).await
    };

    if let Some(origin) = allowed_origin {
        // `Vary` because the answer differs per origin; without it a shared cache
        // could hand one site's permissive response to another.
        let headers = response.headers_mut();
        if let Ok(value) = HeaderValue::from_str(origin) {
            headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, value);
        }
        headers.insert(header::VARY, HeaderValue::from_static("Origin"));
    }
    response
}

/// Answer a CORS preflight. The inner service is never reached: a preflight
/// carries no credential by definition.
fn preflight(allowed_origin: Option<&str>) -> Response {
    let Some(origin) = allowed_origin else {
        return (StatusCode::FORBIDDEN, "Origin not allowed").into_response();
    };
    let mut response = (StatusCode::NO_CONTENT, "").into_response();
    let headers = response.headers_mut();
    if let Ok(value) = HeaderValue::from_str(origin) {
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, value);
    }
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, POST, PUT, DELETE, OPTIONS"),
    );
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static("content-type, authorization"),
    );
    headers.insert(
        header::ACCESS_CONTROL_MAX_AGE,
        HeaderValue::from_static("600"),
    );
    headers.insert(header::VARY, HeaderValue::from_static("Origin"));
    response
}

async fn authenticate(
    ctx: Arc<AppContext>,
    token_registry: TokenRegistry,
    client: ClientInfo,
    mut req: axum::extract::Request,
    next: axum::middleware::Next,
) -> Response {
    let path = req.uri().path().to_string();
    let peer = client.peer;
    req.extensions_mut().insert(client.clone());

    // Loopback-classified traffic must address a name this server answers for.
    // This is the DNS-rebinding guard: the peer genuinely is this machine, so
    // `Host` is the only signal that the caller meant zem rather than some name
    // that was just pointed at 127.0.0.1.
    // A token-authenticated request from elsewhere carries no ambient trust, so
    // its `Host` (often an operator's load balancer) is not our problem.
    if !matches!(client.transport, Transport::External)
        && !ctx.access.host_policy().allows(
            req.headers()
                .get(header::HOST)
                .and_then(|v| v.to_str().ok()),
        )
    {
        tracing::warn!(
            peer = ?peer,
            host = ?req.headers().get(header::HOST).and_then(|v| v.to_str().ok()),
            path = %path,
            "rejected request addressing an unknown host"
        );
        return (
            StatusCode::MISDIRECTED_REQUEST,
            "Request addressed to a host this server is not configured for",
        )
            .into_response();
    }

    // A browser origin that is not one of the app's own is refused outright,
    // including on the public routes — those are exactly what an
    // unauthenticated attacker can reach.
    if !ctx.access.origin_policy().allows_for(
        req.headers()
            .get(header::ORIGIN)
            .and_then(|v| v.to_str().ok()),
        client.transport,
    ) {
        tracing::warn!(
            origin = ?req.headers().get(header::ORIGIN).and_then(|v| v.to_str().ok()),
            transport = ?client.transport,
            path = %path,
            "rejected request from a foreign origin"
        );
        return (StatusCode::FORBIDDEN, "Origin not allowed").into_response();
    }

    // The bootstrap routes carry their own proof (a pairing code) or none
    // (`/api/info`), so they stop here with the transport recorded.
    if is_public(&path) {
        return next.run(req).await;
    }

    let is_ws = path.contains("/ws/");

    // WebSockets need a one-time token minted by an authenticated REST call.
    // Two reasons: browsers do not apply CORS to a WebSocket handshake, so
    // without it any page could open a socket to a trusted loopback server; and
    // the token carries the resource the socket is allowed to stream.
    //
    // A browser also cannot attach an `Authorization` header to a WebSocket
    // handshake, so for a *remote* connection that token is the credential
    // rather than an extra check on top of one.
    let (auth_user, ws_token) = if is_ws && matches!(client.transport, Transport::External) {
        match remote_ws_identity(&ctx, &token_registry, req.uri().query()).await {
            Ok(pair) => pair,
            Err(response) => return response,
        }
    } else {
        let auth_user = match authorize(&ctx, &client, req.headers()).await {
            Ok(user) => user,
            Err(response) => return response,
        };
        let ws_token = if is_ws {
            match verify_ws_token(&ctx.db, &token_registry, &auth_user, req.uri().query()).await {
                Ok(token) => Some(token),
                Err(response) => return response,
            }
        } else {
            None
        };
        (auth_user, ws_token)
    };

    if let Some(ws_token) = ws_token {
        // Handlers use this to enforce the token's resource binding.
        req.extensions_mut().insert(ws_token);
    }

    req.extensions_mut().insert(auth_user);
    next.run(req).await
}

/// Authenticate a remote WebSocket from its one-time token alone.
///
/// The token is only ever issued by `/api/auth/ws-token`, which requires an
/// already-authenticated REST call — so possessing an unconsumed one proves the
/// caller held the bearer token moments ago. It is single-use and expires in
/// seconds, which bounds the window in which a stolen value is useful.
async fn remote_ws_identity(
    ctx: &Arc<AppContext>,
    token_registry: &TokenRegistry,
    query: Option<&str>,
) -> Result<(AuthUser, Option<WsToken>), Response> {
    let Some(token_id) = TokenRegistry::from_query(query) else {
        return Err((
            StatusCode::UNAUTHORIZED,
            "A remote WebSocket needs a one-time token",
        )
            .into_response());
    };

    let ws_token = match token_registry.consume(&token_id).await {
        Some(token) => token,
        None => {
            tracing::warn!("remote WebSocket token not found or already used: {token_id}");
            return Err((StatusCode::UNAUTHORIZED, "Invalid or already used token").into_response());
        }
    };

    if !parent_credential_is_live(&ctx.db, &ws_token).await {
        tracing::warn!(user = %ws_token.user_uuid, "remote WebSocket token outlived the credential that minted it");
        return Err((
            StatusCode::UNAUTHORIZED,
            "The credential that issued this token is no longer valid",
        )
            .into_response());
    }

    let user = ctx
        .db
        .get_user(&ws_token.user_uuid)
        .await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Failed to verify user").into_response())?
        .ok_or_else(|| {
            (StatusCode::UNAUTHORIZED, "Token belongs to a removed user").into_response()
        })?;

    Ok((
        AuthUser::from_user(user, Transport::External, ws_token.parent_token_id.clone()),
        Some(ws_token),
    ))
}

/// Confirm the bearer token that minted a one-time WebSocket token is still
/// live.
///
/// A one-time token outlives the credential behind it by up to a minute, so
/// without this a device revoked inside that window can still open a stream.
async fn parent_credential_is_live(db: &Database, ws_token: &WsToken) -> bool {
    match ws_token.parent_token_id.as_deref() {
        // A failed read fails closed: an unknown credential is not a live one.
        Some(id) => db.token_is_live(id).await.unwrap_or(false),
        // Loopback and tailnet callers hold no bearer token to revoke.
        None => true,
    }
}

/// How often an open stream re-checks that the identity behind it still exists.
pub const STREAM_REVALIDATE_INTERVAL: std::time::Duration = std::time::Duration::from_secs(15);

/// Whether the identity behind a stream may still hold it open.
///
/// A stream is authorised once and then lives as long as its socket, so every
/// way that authority can be withdrawn has to be re-checked here: the account
/// removed, the device's token revoked or expired, or the tailnet login denied.
pub async fn identity_still_valid(db: &Database, auth: &AuthUser) -> bool {
    if db.get_user(&auth.uuid).await.ok().flatten().is_none() {
        return false;
    }
    if let Some(id) = auth.credential.as_deref() {
        if !db.token_is_live(id).await.unwrap_or(false) {
            return false;
        }
    }
    if let Some(login) = auth.tailnet_login.as_deref() {
        // The mapping is what authorises a tailnet caller, so removing it has to
        // end the stream — and so does re-pointing it at another account.
        match db.user_for_tailnet_login(login).await {
            Ok(Some(user)) if user.uuid == auth.uuid => {}
            _ => return false,
        }
    }
    true
}

/// A task that ends once the stream's identity is gone. Adding it to a handler's
/// `select!` closes the socket when the user is removed or the token behind the
/// stream is revoked, instead of leaving an already-open stream driving the PTY.
pub fn spawn_stream_watchdog(db: Arc<Database>, auth: &AuthUser) -> tokio::task::JoinHandle<()> {
    let auth = auth.clone();
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(STREAM_REVALIDATE_INTERVAL);
        // The first tick fires immediately; the handshake has just authorised.
        tick.tick().await;
        loop {
            tick.tick().await;
            if !identity_still_valid(&db, &auth).await {
                tracing::info!(
                    user = %auth.uuid,
                    "closing stream: identity removed or credential revoked"
                );
                break;
            }
        }
    })
}

/// Outcome of classifying a caller, before any side effects run.
#[derive(Debug)]
pub enum Identity {
    /// Resolved to a stored user, with the bearer token that proved it when the
    /// caller presented one.
    Authenticated {
        user: User,
        token_id: Option<String>,
    },
    /// A tailnet login the owner has not approved. Carries the login and its
    /// display name so the caller can be recorded and announced.
    UnapprovedTailnet { login: String, display_name: String },
    /// Rejected outright. Kept separate from `UnapprovedTailnet` because the
    /// caller differs: no token is a client error to fix by pairing, a missing
    /// owner is a server error to fix by initialising.
    Rejected(Rejection),
}

#[derive(Debug, PartialEq, Eq)]
pub enum Rejection {
    /// Reached the listener from elsewhere with no bearer token.
    TokenRequired,
    /// Presented a token that is unknown, revoked or expired.
    TokenInvalid,
    /// The server has no user to act as yet.
    NoOwner,
    /// A database read failed.
    LookupFailed,
}

/// Decide who is calling, from the transport alone.
///
/// Pure with respect to the database: side effects (recording an attempt,
/// announcing it to the owner, logging) belong to the caller, so this can be
/// exercised against a temp database without a whole running server.
pub async fn resolve_identity(db: &Database, client: &ClientInfo, headers: &HeaderMap) -> Identity {
    match client.transport {
        // Same machine. The CLI, the desktop shell and a local browser all land
        // here, and none of them configure an identity.
        Transport::Local => match db.owner_user().await {
            Ok(Some(user)) => Identity::Authenticated {
                user,
                token_id: None,
            },
            Ok(None) => Identity::Rejected(Rejection::NoOwner),
            Err(_) => Identity::Rejected(Rejection::LookupFailed),
        },

        // Relayed by `tailscale serve`, which strips any client-supplied
        // `Tailscale-*` headers before adding its own.
        Transport::Tailnet => {
            let login = client.tailnet_login.clone().unwrap_or_default();
            let display_name = client.tailnet_display.clone().unwrap_or_default();
            match db.user_for_tailnet_login(&login).await {
                Ok(Some(user)) => {
                    let _ = db.touch_tailnet_seen(&login).await;
                    Identity::Authenticated {
                        user,
                        token_id: None,
                    }
                }
                Ok(None) => Identity::UnapprovedTailnet {
                    login,
                    display_name,
                },
                Err(_) => Identity::Rejected(Rejection::LookupFailed),
            }
        }

        // Reached the listener directly from elsewhere: nothing but a token.
        Transport::External => {
            let Some(token) = bearer_token(headers) else {
                return Identity::Rejected(Rejection::TokenRequired);
            };
            match db.principal_for_token(&token).await {
                Ok(Some(principal)) => Identity::Authenticated {
                    user: principal.user,
                    token_id: Some(principal.token_id),
                },
                Ok(None) => Identity::Rejected(Rejection::TokenInvalid),
                Err(_) => Identity::Rejected(Rejection::LookupFailed),
            }
        }
    }
}

/// Turn an [`Identity`] into the `AuthUser` a handler needs, or an HTTP response.
async fn authorize(
    ctx: &Arc<AppContext>,
    client: &ClientInfo,
    headers: &HeaderMap,
) -> Result<AuthUser, Response> {
    match resolve_identity(&ctx.db, client, headers).await {
        Identity::Authenticated { user, token_id } => {
            let mut auth = AuthUser::from_user(user, client.transport, token_id);
            auth.tailnet_login = client.tailnet_login.clone();
            Ok(auth)
        }
        Identity::UnapprovedTailnet {
            login,
            display_name,
        } => {
            // Surface the attempt so the owner can approve it, instead of the
            // client just seeing a dead 403 with nothing to act on.
            if let Err(e) = ctx.db.record_tailnet_attempt(&login, &display_name).await {
                tracing::warn!("failed to record tailnet access request: {e}");
            }
            ctx.broadcast_event(
                "access_requested",
                &serde_json::json!({ "login": login, "display_name": display_name }),
            );
            tracing::info!(login = %login, "tailnet access not approved");
            Err((
                StatusCode::FORBIDDEN,
                "This tailnet login has not been approved for this server",
            )
                .into_response())
        }
        Identity::Rejected(rejection) => {
            let (status, message) = match rejection {
                Rejection::TokenRequired => (
                    StatusCode::UNAUTHORIZED,
                    "A bearer token is required to connect from another machine",
                ),
                Rejection::TokenInvalid => (StatusCode::UNAUTHORIZED, "Invalid token"),
                Rejection::NoOwner => (
                    StatusCode::SERVICE_UNAVAILABLE,
                    "Server has no owner identity yet",
                ),
                Rejection::LookupFailed => {
                    (StatusCode::INTERNAL_SERVER_ERROR, "Failed to verify caller")
                }
            };
            if status == StatusCode::UNAUTHORIZED {
                tracing::warn!(transport = ?client.transport, %message, "rejected request");
            }
            Err((status, message).into_response())
        }
    }
}

/// Consume the one-time WebSocket token and confirm it was minted by this very
/// identity.
async fn verify_ws_token(
    db: &Database,
    token_registry: &TokenRegistry,
    auth_user: &AuthUser,
    query: Option<&str>,
) -> Result<WsToken, Response> {
    let token_id = query.and_then(|q| {
        q.split('&').find_map(|pair| {
            let mut parts = pair.splitn(2, '=');
            match (parts.next()?, parts.next()?) {
                ("token", value) => Some(value.to_string()),
                _ => None,
            }
        })
    });

    let Some(token_id) = token_id else {
        return Err((StatusCode::UNAUTHORIZED, "Missing token").into_response());
    };

    let ws_token = match token_registry.consume(&token_id).await {
        Some(token) => token,
        None => {
            tracing::warn!("WebSocket token not found or already used: {token_id}");
            return Err((StatusCode::UNAUTHORIZED, "Invalid or already used token").into_response());
        }
    };

    if ws_token.user_uuid != auth_user.uuid {
        tracing::warn!(
            user = %auth_user.username,
            "WebSocket token was minted by a different identity"
        );
        return Err((
            StatusCode::FORBIDDEN,
            "Token does not belong to this connection",
        )
            .into_response());
    }

    if !parent_credential_is_live(db, &ws_token).await {
        tracing::warn!(
            user = %auth_user.username,
            "WebSocket token outlived the credential that minted it"
        );
        return Err((
            StatusCode::UNAUTHORIZED,
            "The credential that issued this token is no longer valid",
        )
            .into_response());
    }

    Ok(ws_token)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::trust::loopback_addr;
    use crate::db::Database;
    use axum::http::HeaderMap;

    #[test]
    fn caller_context_uses_authenticated_identity_and_role() {
        for (role, expected) in [
            (UserRole::Admin, zem_addon_protocol::CallerRole::Admin),
            (UserRole::User, zem_addon_protocol::CallerRole::User),
            (UserRole::ReadOnly, zem_addon_protocol::CallerRole::ReadOnly),
        ] {
            let auth = AuthUser {
                uuid: "authenticated-user".into(),
                username: "display-name".into(),
                role,
                transport: Transport::External,
                credential: None,
                tailnet_login: None,
            };
            let caller = auth.caller_context();
            assert_eq!(caller.user_uuid, auth.uuid);
            assert_eq!(caller.role, expected);
        }
    }

    fn headers_with(value: &str) -> HeaderMap {
        let mut h = HeaderMap::new();
        h.insert(axum::http::header::AUTHORIZATION, value.parse().unwrap());
        h
    }

    #[test]
    fn bearer_accepts_any_case_scheme_and_trims() {
        assert_eq!(
            bearer_token(&headers_with("Bearer zem_abc")).as_deref(),
            Some("zem_abc")
        );
        assert_eq!(
            bearer_token(&headers_with("bearer zem_abc")).as_deref(),
            Some("zem_abc")
        );
        assert_eq!(
            bearer_token(&headers_with("BEARER   zem_abc  ")).as_deref(),
            Some("zem_abc")
        );
    }

    #[test]
    fn bearer_rejects_other_schemes_and_empties() {
        assert!(bearer_token(&headers_with("Basic dXNlcjpwYXNz")).is_none());
        assert!(bearer_token(&headers_with("Bearer")).is_none());
        assert!(bearer_token(&headers_with("Bearer ")).is_none());
        assert!(bearer_token(&HeaderMap::new()).is_none());
    }

    #[test]
    fn only_the_bootstrap_routes_are_public() {
        assert!(is_public("/api/info"));
        assert!(is_public("/api/auth/pair"));
        // Everything that names or acts on state still needs an identity.
        assert!(!is_public("/api/user/info"));
        assert!(!is_public("/api/auth/ws-token"));
        assert!(!is_public("/api/admin/users"));
        assert!(!is_public("/ws/events"));
    }

    // ── Identity resolution ──────────────────────────────────────────────
    //
    // These are the security semantics of the whole redesign, exercised against
    // a real database rather than mocked.

    async fn test_db() -> Database {
        static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let seq = SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let path = format!("/tmp/zem_mw_test_{}_{}.db", std::process::id(), seq);
        let _ = std::fs::remove_file(&path);
        let db = Database::new(&path).await.unwrap();
        db.migrate().await.unwrap();
        db
    }

    fn local() -> ClientInfo {
        ClientInfo {
            transport: Transport::Local,
            tailnet_login: None,
            tailnet_display: None,
            peer: Some(loopback_addr()),
        }
    }

    fn tailnet(login: &str) -> ClientInfo {
        ClientInfo {
            transport: Transport::Tailnet,
            tailnet_login: Some(login.to_string()),
            tailnet_display: Some(login.to_string()),
            peer: Some(loopback_addr()),
        }
    }

    fn external() -> ClientInfo {
        ClientInfo {
            transport: Transport::External,
            tailnet_login: None,
            tailnet_display: None,
            peer: Some("203.0.113.7:40000".parse().unwrap()),
        }
    }

    #[tokio::test]
    async fn a_local_caller_is_the_owner_with_no_credential_at_all() {
        let db = test_db().await;
        let owner = db.add_user("local", UserRole::Admin).await.unwrap();

        let identity = resolve_identity(&db, &local(), &HeaderMap::new()).await;
        assert!(
            matches!(&identity, Identity::Authenticated { user, .. } if user.uuid == owner.uuid),
            "loopback must resolve to the owner unasked, got {identity:?}"
        );
    }

    /// The old header must stop being an impersonation switch.
    #[tokio::test]
    async fn a_client_supplied_user_header_changes_nothing() {
        let db = test_db().await;
        let owner = db.add_user("local", UserRole::Admin).await.unwrap();
        db.add_user("someone-else", UserRole::ReadOnly)
            .await
            .unwrap();

        let mut headers = HeaderMap::new();
        headers.insert(
            "X-User-UUID",
            "714587b9-4f7d-4b98-b8e9-1a2b3c4d5e6f".parse().unwrap(),
        );

        let identity = resolve_identity(&db, &local(), &headers).await;
        assert!(
            matches!(&identity, Identity::Authenticated { user, .. } if user.uuid == owner.uuid),
            "the header must be ignored, got {identity:?}"
        );
    }

    #[tokio::test]
    async fn a_local_caller_is_refused_when_the_server_has_no_identity() {
        let db = test_db().await;
        let identity = resolve_identity(&db, &local(), &HeaderMap::new()).await;
        assert!(
            matches!(identity, Identity::Rejected(Rejection::NoOwner)),
            "an uninitialised server must not hand out anonymous admin, got {identity:?}"
        );
    }

    #[tokio::test]
    async fn an_unapproved_tailnet_login_is_not_admitted() {
        let db = test_db().await;
        db.add_user("local", UserRole::Admin).await.unwrap();

        let identity =
            resolve_identity(&db, &tailnet("alice@example.com"), &HeaderMap::new()).await;
        assert!(
            matches!(identity, Identity::UnapprovedTailnet { ref login, .. }
                if login == "alice@example.com"),
            "got {identity:?}"
        );

        // Approving it flips the answer, and only for that login.
        db.approve_tailnet_login("alice@example.com", "Alice", None)
            .await
            .unwrap();
        let identity =
            resolve_identity(&db, &tailnet("alice@example.com"), &HeaderMap::new()).await;
        assert!(matches!(identity, Identity::Authenticated { .. }));

        let identity =
            resolve_identity(&db, &tailnet("mallory@example.com"), &HeaderMap::new()).await;
        assert!(matches!(identity, Identity::UnapprovedTailnet { .. }));
    }

    #[tokio::test]
    async fn a_remote_caller_needs_a_token_and_a_bad_one_does_not_help() {
        let db = test_db().await;
        let user = db.add_user("remote", UserRole::User).await.unwrap();

        assert!(matches!(
            resolve_identity(&db, &external(), &HeaderMap::new()).await,
            Identity::Rejected(Rejection::TokenRequired)
        ));

        let issued = db.create_token(&user.uuid, "phone", None).await.unwrap();
        let mut headers = HeaderMap::new();
        headers.insert(
            axum::http::header::AUTHORIZATION,
            format!("Bearer {}", issued.secret).parse().unwrap(),
        );
        let identity = resolve_identity(&db, &external(), &headers).await;
        assert!(
            matches!(&identity, Identity::Authenticated { user: u, .. } if u.uuid == user.uuid),
            "got {identity:?}"
        );

        // Revocation takes effect on the next request.
        db.revoke_token(&issued.info.id).await.unwrap();
        assert!(matches!(
            resolve_identity(&db, &external(), &headers).await,
            Identity::Rejected(Rejection::TokenInvalid)
        ));
    }

    /// Being on the tailnet is not the same as being the owner: a tailnet user
    /// gets the role they were approved with, not the admin account.
    #[tokio::test]
    async fn a_tailnet_user_does_not_become_the_owner() {
        let db = test_db().await;
        let owner = db.add_user("local", UserRole::Admin).await.unwrap();
        let guest = db.add_user("guest", UserRole::ReadOnly).await.unwrap();
        db.set_tailnet_identity("bob@example.com", &guest.uuid, "Bob", true)
            .await
            .unwrap();

        let identity = resolve_identity(&db, &tailnet("bob@example.com"), &HeaderMap::new()).await;
        match identity {
            Identity::Authenticated { user, .. } => {
                assert_eq!(user.uuid, guest.uuid);
                assert_ne!(user.uuid, owner.uuid);
                assert_eq!(user.role, UserRole::ReadOnly);
            }
            other => panic!("expected authentication, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn the_ws_token_must_belong_to_the_resolved_identity() {
        let db = test_db().await;
        let registry = TokenRegistry::new();
        let owner = AuthUser {
            uuid: "owner-uuid".to_string(),
            username: "local".to_string(),
            role: UserRole::Admin,
            transport: Transport::Local,
            credential: None,
            tailnet_login: None,
        };
        let id = registry
            .insert(WsToken {
                id: "t1".to_string(),
                user_uuid: "someone-else".to_string(),
                kind: "events".to_string(),
                resource_id: None,
                parent_token_id: None,
                expires_at: std::time::Instant::now() + WsToken::lifetime(),
            })
            .await;

        let response = verify_ws_token(&db, &registry, &owner, Some(&format!("token={id}")))
            .await
            .expect_err("a token minted for another identity must not be accepted");
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
    }

    #[tokio::test]
    async fn a_ws_token_is_consumed_and_bound_to_its_resource() {
        let db = test_db().await;
        let registry = TokenRegistry::new();
        let owner = AuthUser {
            uuid: "owner-uuid".to_string(),
            username: "local".to_string(),
            role: UserRole::Admin,
            transport: Transport::Local,
            credential: None,
            tailnet_login: None,
        };
        let id = registry
            .insert(WsToken {
                id: "t2".to_string(),
                user_uuid: "owner-uuid".to_string(),
                kind: "pane".to_string(),
                resource_id: Some(7),
                parent_token_id: None,
                expires_at: std::time::Instant::now() + WsToken::lifetime(),
            })
            .await;

        let token = verify_ws_token(&db, &registry, &owner, Some(&format!("token={id}")))
            .await
            .expect("valid token");
        assert!(token.for_resource("pane", 7));
        assert!(
            !token.for_resource("pane", 8),
            "cannot be pointed at another pane"
        );

        let again = verify_ws_token(&db, &registry, &owner, Some(&format!("token={id}")))
            .await
            .expect_err("one-time use");
        assert_eq!(again.status(), StatusCode::UNAUTHORIZED);
    }

    /// A one-time token is minted by an authenticated call and stays redeemable
    /// for a minute. If the device behind it is revoked inside that window, the
    /// token must not open a stream.
    #[tokio::test]
    async fn a_ws_token_does_not_outlive_the_credential_that_minted_it() {
        let db = test_db().await;
        let user = db.add_user("device", UserRole::User).await.unwrap();
        let issued = db.create_token(&user.uuid, "phone", None).await.unwrap();

        let registry = TokenRegistry::new();
        let auth = AuthUser {
            uuid: user.uuid.clone(),
            username: user.username.clone(),
            role: UserRole::User,
            transport: Transport::External,
            credential: Some(issued.info.id.clone()),
            tailnet_login: None,
        };
        let id = registry
            .insert(WsToken {
                id: "t3".to_string(),
                user_uuid: user.uuid.clone(),
                kind: "pane".to_string(),
                resource_id: Some(7),
                parent_token_id: Some(issued.info.id.clone()),
                expires_at: std::time::Instant::now() + WsToken::lifetime(),
            })
            .await;

        db.revoke_token(&issued.info.id).await.unwrap();

        let response = verify_ws_token(&db, &registry, &auth, Some(&format!("token={id}")))
            .await
            .expect_err("a revoked credential must not open a stream through its one-time token");
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }

    /// The same rule for a stream that is already open: re-checking the identity
    /// is what lets a revocation or a user removal close it.
    #[tokio::test]
    async fn an_open_stream_loses_its_identity_when_the_credential_is_revoked() {
        let db = test_db().await;
        let user = db.add_user("device", UserRole::User).await.unwrap();
        let issued = db.create_token(&user.uuid, "phone", None).await.unwrap();

        let mut auth = AuthUser {
            uuid: user.uuid.clone(),
            username: user.username.clone(),
            role: UserRole::User,
            transport: Transport::External,
            credential: Some(issued.info.id.clone()),
            tailnet_login: None,
        };

        assert!(identity_still_valid(&db, &auth).await);

        db.revoke_token(&issued.info.id).await.unwrap();
        assert!(
            !identity_still_valid(&db, &auth).await,
            "a revoked credential must end the streams it opened"
        );

        // A loopback caller holds no credential, so only removal ends its streams.
        auth.credential = None;
        assert!(identity_still_valid(&db, &auth).await);
        db.remove_user(&user.uuid).await.unwrap();
        assert!(!identity_still_valid(&db, &auth).await);
    }

    /// Denying a tailnet login removes the mapping that authorises the caller, so
    /// a stream opened through it must not outlive the approval.
    #[tokio::test]
    async fn an_open_stream_ends_when_its_tailnet_login_is_denied() {
        let db = test_db().await;
        let user = db.add_user("tailnet-member", UserRole::User).await.unwrap();
        db.set_tailnet_identity("member@example.com", &user.uuid, "Member", true)
            .await
            .unwrap();

        let auth = AuthUser {
            uuid: user.uuid.clone(),
            username: user.username.clone(),
            role: UserRole::User,
            transport: Transport::Tailnet,
            credential: None,
            tailnet_login: Some("member@example.com".to_string()),
        };
        assert!(identity_still_valid(&db, &auth).await);

        db.remove_tailnet_identity("member@example.com")
            .await
            .unwrap();
        assert!(
            !identity_still_valid(&db, &auth).await,
            "a denied login must end the streams it opened"
        );
    }
}
