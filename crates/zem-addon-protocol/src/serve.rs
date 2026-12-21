//! A pane's local origin: the requests a client serves for a pane's iframe,
//! framed to the addon that answers them.
//!
//! A pane that renders in an iframe needs a real HTTP origin to load from, and
//! the client serving it usually cannot reach the network the pane's content
//! lives on. So the client serves that origin itself and carries every request
//! it receives to the addon over the pane's stream, and the addon answers.
//!
//! One stream carries many requests at once, so every frame names the request it
//! belongs to:
//!
//! ```text
//! [u8 kind][u32 stream][u32 length][payload]
//! ```
//!
//! A request is `REQUEST_HEAD` (JSON: method, path, headers), any number of
//! `REQUEST_BODY` chunks, then `REQUEST_END`. The answer is `RESPONSE_HEAD`
//! (JSON: status, headers), `RESPONSE_BODY` chunks and `RESPONSE_END` — or a
//! single `ERROR`. `CANCEL` abandons a request the client no longer wants,
//! because its iframe navigated away.
//!
//! `ORIGIN` is the one frame that belongs to no request: the client sends it
//! once, on stream zero, to say which origin it is serving and which text color
//! the app it belongs to uses. An addon that renders a page of its own — an
//! error page, say — needs both, and cannot read them from the iframe.
//!
//! A client may serve several origins for one pane, each opened for a key the
//! addon chose, and every request says which of them it arrived on. An addon
//! that wants an origin it does not have yet asks for one with `ORIGIN_REQUEST`,
//! naming the key; the client answers on the same stream with `ORIGIN`, or with
//! `ERROR` when it cannot serve one.
//!
//! The client never interprets a request: the path and headers go to the addon
//! as the browser sent them, and the addon decides what they mean.
//!
//! A tunnel is the same idea for bytes rather than requests. The client asks
//! for one with `TUNNEL_OPEN` (JSON: host, port); the addon answers
//! `TUNNEL_OPENED` once it holds a socket to that host, or `ERROR` when it
//! cannot reach it. After that `TUNNEL_DATA` carries bytes in both directions
//! and `TUNNEL_CLOSE` ends one direction, so the other can still drain. What
//! travels through a tunnel is opaque here: the client asks for a socket to a
//! host, and the addon decides what that is worth.

use serde::{Deserialize, Serialize};

pub const REQUEST_HEAD: u8 = 1;
pub const REQUEST_BODY: u8 = 2;
pub const REQUEST_END: u8 = 3;
pub const RESPONSE_HEAD: u8 = 4;
pub const RESPONSE_BODY: u8 = 5;
pub const RESPONSE_END: u8 = 6;
pub const ERROR: u8 = 7;
pub const CANCEL: u8 = 8;
pub const ORIGIN: u8 = 9;
pub const ORIGIN_REQUEST: u8 = 10;
pub const TUNNEL_OPEN: u8 = 11;
pub const TUNNEL_OPENED: u8 = 12;
pub const TUNNEL_DATA: u8 = 13;
pub const TUNNEL_CLOSE: u8 = 14;

/// `kind` + `stream` + `length`.
pub const HEADER_LEN: usize = 9;

/// A frame larger than this is a protocol error rather than a slow sender: no
/// single chunk either side sends is anywhere near it, and buffering more would
/// only let a broken peer grow the other side's memory.
pub const MAX_FRAME_LEN: usize = 16 * 1024 * 1024;

/// The stream an [`ORIGIN`] frame is sent on when it announces what a client is
/// serving. Request streams start at one.
pub const ORIGIN_STREAM: u32 = 0;

/// One decoded frame.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Frame {
    pub kind: u8,
    pub stream: u32,
    pub payload: Vec<u8>,
}

/// Encode one frame.
pub fn encode(kind: u8, stream: u32, payload: &[u8]) -> Vec<u8> {
    let mut frame = Vec::with_capacity(HEADER_LEN + payload.len());
    frame.push(kind);
    frame.extend_from_slice(&stream.to_be_bytes());
    frame.extend_from_slice(&(payload.len() as u32).to_be_bytes());
    frame.extend_from_slice(payload);
    frame
}

/// Re-assemble frames from the arbitrary byte chunks a stream delivers them in.
#[derive(Default)]
pub struct Decoder {
    buffer: Vec<u8>,
}

impl Decoder {
    /// Feed what arrived and take every frame that is now complete. A frame
    /// larger than [`MAX_FRAME_LEN`] ends the conversation rather than growing
    /// the buffer: the frames decoded before it are returned, and the rest of
    /// the message is dropped.
    pub fn push(&mut self, bytes: &[u8]) -> Vec<Frame> {
        self.buffer.extend_from_slice(bytes);
        let mut frames = Vec::new();
        let mut offset = 0;
        while self.buffer.len() - offset >= HEADER_LEN {
            let length = u32::from_be_bytes([
                self.buffer[offset + 5],
                self.buffer[offset + 6],
                self.buffer[offset + 7],
                self.buffer[offset + 8],
            ]) as usize;
            if length > MAX_FRAME_LEN {
                self.buffer.clear();
                return frames;
            }
            if self.buffer.len() - offset - HEADER_LEN < length {
                break;
            }
            frames.push(Frame {
                kind: self.buffer[offset],
                stream: u32::from_be_bytes([
                    self.buffer[offset + 1],
                    self.buffer[offset + 2],
                    self.buffer[offset + 3],
                    self.buffer[offset + 4],
                ]),
                payload: self.buffer[offset + HEADER_LEN..offset + HEADER_LEN + length].to_vec(),
            });
            offset += HEADER_LEN + length;
        }
        if offset > 0 {
            self.buffer.drain(..offset);
        }
        frames
    }
}

/// What the client asks for, as the browser asked for it.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServeRequestHead {
    pub method: String,
    /// The request target on the origin: the path, and the query when there is
    /// one. Never an absolute URL — the addon places it.
    pub path: String,
    pub headers: Vec<(String, String)>,
    /// The origin this request arrived on, `http://127.0.0.1:<port>`. A client
    /// that serves several origins for one pane says which of them it was; one
    /// that serves a single origin may leave it out, and the addon reads the
    /// origin it was told about instead.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origin: Option<String>,
    /// The key the origin this request arrived on was opened for. An addon that
    /// asked for origins by key reads this to tell which of its sites a request
    /// came from.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
}

/// What the addon answers with, before the body follows.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServeResponseHead {
    pub status: u16,
    pub headers: Vec<(String, String)>,
}

/// Why a request could not be answered at all.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServeError {
    pub message: String,
}

/// What the client is serving, and what it looks like.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ServeOrigin {
    /// The origin the pane's iframe loads from, `http://127.0.0.1:<port>`.
    pub origin: String,
    /// The app's text color, for a page the addon renders itself: the iframe is
    /// on this origin, not the app's, so it cannot read the app's own colors.
    #[serde(default)]
    pub foreground: Option<String>,
    /// The key this origin was opened for, when it was opened for one.
    #[serde(default)]
    pub key: Option<String>,
}

/// An addon asking the client for an origin to serve a key of its own.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ServeOriginRequest {
    /// The key the origin is wanted for. The client decides what a key is worth
    /// — whether an origin is kept for it, and for how long — and answers with
    /// the origin it serves for that key.
    pub key: String,
}

/// The socket a client wants a tunnel to.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServeTunnelOpen {
    pub host: String,
    pub port: u16,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_frame_round_trips() {
        let frame = encode(REQUEST_HEAD, 3, b"hi");
        assert_eq!(frame[0], REQUEST_HEAD);
        assert_eq!(&frame[1..5], &3u32.to_be_bytes());
        assert_eq!(&frame[5..9], &2u32.to_be_bytes());
        assert_eq!(&frame[9..], b"hi");

        let frames = Decoder::default().push(&frame);
        assert_eq!(
            frames,
            vec![Frame {
                kind: REQUEST_HEAD,
                stream: 3,
                payload: b"hi".to_vec(),
            }]
        );
    }

    #[test]
    fn frames_split_across_messages_are_reassembled() {
        let mut bytes = encode(RESPONSE_HEAD, 1, b"head");
        bytes.extend(encode(RESPONSE_END, 1, &[]));

        let mut decoder = Decoder::default();
        let mut frames = Vec::new();
        for byte in &bytes {
            frames.extend(decoder.push(&[*byte]));
        }
        assert_eq!(
            frames.iter().map(|frame| frame.kind).collect::<Vec<_>>(),
            vec![RESPONSE_HEAD, RESPONSE_END]
        );
        assert_eq!(frames[0].payload, b"head");
    }

    #[test]
    fn several_frames_in_one_message_come_out_in_order() {
        let mut bytes = Vec::new();
        for stream in 1..=4u32 {
            bytes.extend(encode(REQUEST_BODY, stream, b"chunk"));
        }
        let frames = Decoder::default().push(&bytes);
        assert_eq!(
            frames.iter().map(|frame| frame.stream).collect::<Vec<_>>(),
            vec![1, 2, 3, 4]
        );
    }

    #[test]
    fn a_frame_larger_than_the_cap_ends_the_conversation() {
        let mut bytes = encode(REQUEST_HEAD, 1, b"first");
        bytes.extend_from_slice(&[
            RESPONSE_BODY,
            0,
            0,
            0,
            1,
            0xFF,
            0xFF,
            0xFF,
            0xFF, // a length no sender can honour
        ]);

        let frames = Decoder::default().push(&bytes);
        assert_eq!(frames.len(), 1, "what was decoded before it still counts");
        assert_eq!(frames[0].payload, b"first");
        // The buffer is dropped, so the next message starts clean.
        assert!(Decoder::default().push(&bytes[..HEADER_LEN]).is_empty());
    }

    #[test]
    fn the_heads_carry_what_the_browser_sent() {
        let head: ServeRequestHead = serde_json::from_slice(
            br#"{"method":"GET","path":"/a/b?c=1","headers":[["accept","text/html"]]}"#,
        )
        .expect("a request head");
        assert_eq!(head.method, "GET");
        assert_eq!(head.path, "/a/b?c=1");
        assert_eq!(head.headers, vec![("accept".into(), "text/html".into())]);
        // A client that serves one origin says nothing about which one.
        assert_eq!(head.origin, None);
        assert_eq!(head.key, None);

        let answer = ServeResponseHead {
            status: 200,
            headers: vec![("content-type".into(), "text/html".into())],
        };
        let json = serde_json::to_vec(&answer).expect("a response head");
        let back: ServeResponseHead = serde_json::from_slice(&json).expect("it round trips");
        assert_eq!(back.status, 200);
        assert_eq!(back.headers, answer.headers);
    }

    #[test]
    fn a_request_says_which_origin_it_arrived_on() {
        let head = ServeRequestHead {
            method: "GET".to_string(),
            path: "/a".to_string(),
            headers: Vec::new(),
            origin: Some("http://127.0.0.1:5001".to_string()),
            key: Some("https://example.test".to_string()),
        };
        let json = serde_json::to_vec(&head).expect("a request head");
        let back: ServeRequestHead = serde_json::from_slice(&json).expect("it round trips");
        assert_eq!(back.origin.as_deref(), Some("http://127.0.0.1:5001"));
        assert_eq!(back.key.as_deref(), Some("https://example.test"));
    }

    #[test]
    fn an_origin_without_a_color_is_still_an_origin() {
        let origin: ServeOrigin =
            serde_json::from_slice(br#"{"origin":"http://127.0.0.1:5000"}"#).expect("an origin");
        assert_eq!(origin.origin, "http://127.0.0.1:5000");
        assert_eq!(origin.foreground, None);
        assert_eq!(origin.key, None);
    }

    #[test]
    fn an_addon_asks_for_an_origin_by_key() {
        let frame = encode(
            ORIGIN_REQUEST,
            1 << 30,
            &serde_json::to_vec(&ServeOriginRequest {
                key: "https://example.test".to_string(),
            })
            .expect("an origin request"),
        );
        let frames = Decoder::default().push(&frame);
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0].kind, ORIGIN_REQUEST);
        let request: ServeOriginRequest =
            serde_json::from_slice(&frames[0].payload).expect("an origin request");
        assert_eq!(request.key, "https://example.test");
    }

    #[test]
    fn a_tunnel_names_the_socket_it_wants() {
        let frame = encode(
            TUNNEL_OPEN,
            4,
            &serde_json::to_vec(&ServeTunnelOpen {
                host: "example.test".to_string(),
                port: 443,
            })
            .expect("a tunnel open"),
        );
        let frames = Decoder::default().push(&frame);
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0].kind, TUNNEL_OPEN);
        assert_eq!(frames[0].stream, 4);
        let open: ServeTunnelOpen =
            serde_json::from_slice(&frames[0].payload).expect("a tunnel open");
        assert_eq!(open.host, "example.test");
        assert_eq!(open.port, 443);
    }

    #[test]
    fn every_tunnel_kind_is_its_own_number() {
        // A kind that collided with a request's would make the addon answer a
        // request it was never asked, so the numbers are asserted rather than
        // left to whatever they happen to be.
        let kinds = [
            TUNNEL_OPEN,
            TUNNEL_OPENED,
            TUNNEL_DATA,
            TUNNEL_CLOSE,
            REQUEST_HEAD,
            REQUEST_BODY,
            REQUEST_END,
            RESPONSE_HEAD,
            RESPONSE_BODY,
            RESPONSE_END,
            ERROR,
            CANCEL,
            ORIGIN,
            ORIGIN_REQUEST,
        ];
        let mut seen = std::collections::BTreeSet::new();
        for kind in kinds {
            assert!(seen.insert(kind), "kind {kind} is used twice");
        }
    }
}
