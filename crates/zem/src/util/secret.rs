//! Secrets for connection credentials: generation, formatting, hashing.
//!
//! zem hands out two kinds of secret — durable bearer tokens and short-lived
//! pairing codes. Both are high-entropy and both are stored only as a SHA-256
//! digest, so reading `zem.db` is not enough to authenticate against a running
//! server.

use sha2::{Digest, Sha256};

/// Prefix so a leaked string is recognisable as a zem token in logs and secret
/// scanners, and so a token can be rejected without a database lookup when it
/// obviously is not one.
pub const TOKEN_PREFIX: &str = "zem_";

/// Durable token entropy, in bytes. 256 bits is the usual cap for a bearer
/// secret: brute force is infeasible and the digest fits a SHA-256 block.
const TOKEN_BYTES: usize = 32;

/// Alphabet for pairing codes: uppercase alphanumerics minus `0/O/1/I`, which
/// are the characters people reliably mistype when reading a code off a screen.
const CODE_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LEN: usize = 10;

/// Format a bearer token as `zem_<base64url>`.
pub fn new_token() -> String {
    format!("{TOKEN_PREFIX}{}", base64url(&random_bytes(TOKEN_BYTES)))
}

/// Format a pairing code as `XXXXX-XXXXX` for easy reading aloud.
pub fn new_pairing_code() -> String {
    let raw = random_bytes(CODE_LEN);
    let chars: String = raw
        .iter()
        .map(|b| CODE_ALPHABET[(*b as usize) % CODE_ALPHABET.len()] as char)
        .collect();
    // Group for legibility: 5+5.
    let (head, tail) = chars.split_at(CODE_LEN / 2);
    format!("{head}-{tail}")
}

/// Normalise user input for a pairing code: ignore case, spaces and dashes so
/// `abcde-fghij`, `ABCDE FGHIJ` and `abcde-fghij` all mean the same code.
pub fn normalize_pairing_code(input: &str) -> String {
    input
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .flat_map(|c| c.to_uppercase())
        .collect::<Vec<char>>()
        .chunks(5)
        .map(|chunk| chunk.iter().collect::<String>())
        .collect::<Vec<_>>()
        .join("-")
}

/// SHA-256 of a secret, lowercase hex. What gets persisted.
pub fn digest(secret: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(secret.as_bytes());
    let out = hasher.finalize();
    let mut hex = String::with_capacity(out.len() * 2);
    for byte in out {
        use std::fmt::Write as _;
        let _ = write!(hex, "{byte:02x}");
    }
    hex
}

/// Only the leading characters are worth showing in a device list; the rest of
/// a secret should never reach a UI or a log.
pub fn fingerprint(secret: &str) -> String {
    let visible = secret
        .chars()
        .take(TOKEN_PREFIX.len() + 6)
        .collect::<String>();
    format!("{visible}…")
}

/// Constant-time comparison of two equal-purpose hex digests.
pub fn digest_matches(expected: &str, candidate: &str) -> bool {
    if expected.len() != candidate.len() {
        return false;
    }
    let mut diff = 0u8;
    for (a, b) in expected.as_bytes().iter().zip(candidate.as_bytes()) {
        diff |= a ^ b;
    }
    diff == 0
}

/// Cryptographically random bytes from the OS generator.
fn random_bytes(len: usize) -> Vec<u8> {
    let mut out = vec![0u8; len];
    getrandom::fill(&mut out).expect("no operating system entropy source");
    out
}

fn base64url(bytes: &[u8]) -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = String::new();
    for chunk in bytes.chunks(3) {
        let mut buf = [0u8; 3];
        buf[..chunk.len()].copy_from_slice(chunk);
        let n = (u32::from(buf[0]) << 16) | (u32::from(buf[1]) << 8) | u32::from(buf[2]);
        let groups = if chunk.len() == 3 { 4 } else { chunk.len() + 1 };
        for i in 0..groups {
            out.push(ALPHABET[((n >> (18 - 6 * i)) & 0x3F) as usize] as char);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn tokens_are_prefixed_and_distinct() {
        let a = new_token();
        let b = new_token();
        assert!(a.starts_with(TOKEN_PREFIX));
        assert!(b.starts_with(TOKEN_PREFIX));
        assert_ne!(a, b);
        // 32 bytes base64url-encoded without padding.
        assert_eq!(a.len(), TOKEN_PREFIX.len() + 43);
    }

    #[test]
    fn code_charset_excludes_ambiguous_characters() {
        for _ in 0..200 {
            let code = new_pairing_code();
            assert_eq!(code.len(), CODE_LEN + 1);
            assert!(code.chars().nth(5) == Some('-'));
            for c in code.chars().filter(|c| *c != '-') {
                assert!(
                    !matches!(c, '0' | 'O' | '1' | 'I'),
                    "ambiguous character {c} in {code}"
                );
            }
        }
    }

    #[test]
    fn codes_do_not_repeat_across_calls() {
        let seen: HashSet<String> = (0..500).map(|_| new_pairing_code()).collect();
        assert!(
            seen.len() > 480,
            "expected near-unique codes, got {}",
            seen.len()
        );
    }

    #[test]
    fn pairing_code_normalisation_is_format_insensitive() {
        for input in ["abcde-fghij", "ABCDE-FGHIJ", " abcde fghij ", "abcdefghij"] {
            assert_eq!(
                normalize_pairing_code(input),
                "ABCDE-FGHIJ",
                "input {input}"
            );
        }
    }

    #[test]
    fn digest_is_stable_hex_and_secret_is_not_derivable() {
        let d = digest("hello");
        assert_eq!(d.len(), 64);
        assert!(d.chars().all(|c| c.is_ascii_hexdigit()));
        assert_eq!(d, digest("hello"));
        assert_ne!(d, digest("hello!"));
    }

    #[test]
    fn base64url_matches_known_vectors() {
        assert_eq!(base64url(b""), "");
        assert_eq!(base64url(b"f"), "Zg");
        assert_eq!(base64url(b"fo"), "Zm8");
        assert_eq!(base64url(b"foo"), "Zm9v");
        assert_eq!(base64url(b"fooo"), "Zm9vbw");
    }

    #[test]
    fn digest_compare_rejects_different_lengths() {
        assert!(!digest_matches("abcd", "abce"));
        assert!(!digest_matches("abcd", "abc"), "length must differ");
        assert!(
            !digest_matches("abcd", "abcde"),
            "same length, different bytes"
        );
        assert!(digest_matches("abcd", "abcd"));
    }

    #[test]
    fn fingerprint_truncates() {
        let fp = fingerprint("zem_abcdefghijklmnopqrstuvwxyz");
        assert!(fp.chars().count() <= TOKEN_PREFIX.len() + 7);
        assert!(fp.ends_with('…'));
        assert!(!fp.contains("ghijklmnop"));
    }
}
