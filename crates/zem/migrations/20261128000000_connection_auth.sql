-- Connection credentials.
--
-- zem used to authenticate a caller by the user UUID it put in `X-User-UUID`.
-- A UUID is an identifier, not a secret, so that header was an impersonation
-- switch rather than authentication. Identity is now derived from the transport
-- (loopback = this machine's owner, `tailscale serve` headers = a tailnet
-- login), and anything that reaches the listener from elsewhere presents one of
-- these.

-- Durable bearer tokens, one per paired device or CLI. Only the SHA-256 of the
-- secret is stored, so a database dump cannot be replayed against the server.
CREATE TABLE IF NOT EXISTS api_tokens (
    id TEXT PRIMARY KEY,
    user_uuid TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
    label TEXT NOT NULL DEFAULT '',
    token_hash TEXT NOT NULL UNIQUE,
    -- Leading characters of the plaintext, for recognising a device in a list.
    hint TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    last_used_at TEXT,
    expires_at TEXT,
    revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS api_tokens_user ON api_tokens(user_uuid);

-- Single-use, short-lived codes that turn an unauthenticated "I want to pair"
-- into a durable token. Hashed for the same reason as the tokens above.
CREATE TABLE IF NOT EXISTS pairing_codes (
    code_hash TEXT PRIMARY KEY,
    user_uuid TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
    created_by TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    expires_at TEXT NOT NULL,
    used_at TEXT
);

-- Tailnet login -> zem user. `allowed` is 0 for a request the owner has not
-- approved yet, so an unknown tailnet user gets a pending entry rather than
-- silently becoming a member of the workspace. `user_uuid` is NULL while a
-- request is still pending, because there is no user to point at yet.
CREATE TABLE IF NOT EXISTS tailnet_identities (
    login TEXT PRIMARY KEY,
    user_uuid TEXT REFERENCES users(uuid) ON DELETE CASCADE,
    display_name TEXT NOT NULL DEFAULT '',
    allowed INTEGER NOT NULL DEFAULT 1 CHECK (allowed IN (0, 1)),
    added_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    last_seen_at TEXT
);
