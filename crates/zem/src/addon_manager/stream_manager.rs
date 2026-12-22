use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};

use tokio::sync::{mpsc, Mutex};

use crate::PaneOutputEvent;

/// The protocol consumer attached to a pane stream.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StreamKind {
    /// A terminal/WebSocket client.
    Pane,
    /// The server-owned HTTP origin listener.
    Serve,
}

/// A single attached client's stream and last-reported grid size.
pub(crate) struct StreamEntry {
    #[allow(dead_code)]
    pub tx: mpsc::Sender<PaneOutputEvent>,
    pub kind: StreamKind,
    pub cols: u16,
    pub rows: u16,
    pub width_px: u16,
    pub height_px: u16,
    /// The client's measured cell width, in the same space as `width_px`.
    /// Zero when the client did not report one.
    pub cell_w: u16,
    /// The client's measured cell height. Zero when not reported.
    pub cell_h: u16,
}

/// The PTY grid size for a pane.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PaneSize {
    pub cols: u16,
    pub rows: u16,
    pub width_px: u16,
    pub height_px: u16,
}

pub struct PaneStreamManager {
    active_streams: Mutex<HashMap<i32, HashMap<u64, StreamEntry>>>,
    applied_size: Mutex<HashMap<i32, PaneSize>>,
    next_stream_id: AtomicU64,
}

impl PaneStreamManager {
    pub fn new() -> Self {
        Self {
            active_streams: Mutex::new(HashMap::new()),
            applied_size: Mutex::new(HashMap::new()),
            next_stream_id: AtomicU64::new(1),
        }
    }

    /// Register a regular pane client. Multiple WebSocket clients may attach
    /// to the same pane simultaneously.
    pub async fn register(&self, pane_id: i32, tx: mpsc::Sender<PaneOutputEvent>) -> u64 {
        self.register_with_kind(pane_id, tx, StreamKind::Pane)
            .await
    }

    /// Register a stream with its protocol kind. The kind is what lets the
    /// server and WebSocket attach paths enforce incompatible ownership.
    pub async fn register_with_kind(
        &self,
        pane_id: i32,
        tx: mpsc::Sender<PaneOutputEvent>,
        kind: StreamKind,
    ) -> u64 {
        let stream_id = self.next_stream_id.fetch_add(1, Ordering::Relaxed);
        let mut streams = self.active_streams.lock().await;
        streams.entry(pane_id).or_default().insert(
            stream_id,
            StreamEntry {
                tx,
                kind,
                cols: 0,
                rows: 0,
                width_px: 0,
                height_px: 0,
                cell_w: 0,
                cell_h: 0,
            },
        );
        stream_id
    }

    /// Record a client's reported grid size and return the new minimum size
    /// across all attached clients if it differs from the last applied size.
    ///
    /// `cell_w`/`cell_h` are the client's measured cell metrics. They let the
    /// pixel extent be rebuilt from the grid that actually wins the minimum,
    /// instead of forwarding a `width_px` that was measured against a
    /// different (possibly stale) grid.
    #[allow(clippy::too_many_arguments)]
    pub async fn record_resize(
        &self,
        pane_id: i32,
        stream_id: u64,
        cols: u16,
        rows: u16,
        width_px: u16,
        height_px: u16,
        cell_w: u16,
        cell_h: u16,
    ) -> Option<PaneSize> {
        {
            let mut streams = self.active_streams.lock().await;
            if let Some(entry) = streams
                .get_mut(&pane_id)
                .and_then(|m| m.get_mut(&stream_id))
            {
                entry.cols = cols;
                entry.rows = rows;
                entry.width_px = width_px;
                entry.height_px = height_px;
                entry.cell_w = cell_w;
                entry.cell_h = cell_h;
            }
        }
        self.recompute_min(pane_id).await
    }

    /// Remove a single client from a pane, returning the new minimum size if
    /// it changed after the client left.
    pub async fn unregister(&self, pane_id: i32, stream_id: u64) -> Option<PaneSize> {
        {
            let mut streams = self.active_streams.lock().await;
            if let Some(clients) = streams.get_mut(&pane_id) {
                clients.remove(&stream_id);
                if clients.is_empty() {
                    streams.remove(&pane_id);
                }
            }
        }
        self.recompute_min(pane_id).await
    }

    /// Remove all clients for a pane (pane destroyed).
    pub async fn unregister_all(&self, pane_id: i32) {
        {
            let mut streams = self.active_streams.lock().await;
            streams.remove(&pane_id);
        }
        let mut applied = self.applied_size.lock().await;
        applied.remove(&pane_id);
    }

    /// Recompute the minimum grid size across all attached clients for a pane
    /// and, if it changed, persist it and return it so the caller can apply it.
    async fn recompute_min(&self, pane_id: i32) -> Option<PaneSize> {
        // Snapshot the fields the decision needs. The entries live behind the
        // mutex, so the borrow cannot outlive the guard.
        #[derive(Clone, Copy)]
        struct Client {
            stream_id: u64,
            cols: u16,
            rows: u16,
            width_px: u16,
            height_px: u16,
            cell_w: u16,
            cell_h: u16,
        }

        let clients: Vec<Client> = {
            let mut streams = self.active_streams.lock().await;
            // Drop clients whose output relay is gone: they can never report
            // again, but their last size would still count towards the minimum
            // below and pin the pane to a stale grid forever.
            if let Some(entries) = streams.get_mut(&pane_id) {
                entries.retain(|_, entry| !entry.tx.is_closed());
            }
            if streams.get(&pane_id).is_some_and(|m| m.is_empty()) {
                streams.remove(&pane_id);
            }
            streams
                .get(&pane_id)
                .map(|m| {
                    m.iter()
                        .filter(|(_, e)| e.cols > 0 && e.rows > 0)
                        .map(|(id, e)| Client {
                            stream_id: *id,
                            cols: e.cols,
                            rows: e.rows,
                            width_px: e.width_px,
                            height_px: e.height_px,
                            cell_w: e.cell_w,
                            cell_h: e.cell_h,
                        })
                        .collect()
                })
                .unwrap_or_default()
        };

        if clients.is_empty() {
            return None;
        }

        // Each dimension is decided by one client, and that client also supplies
        // the pixel extent for it. Taking `cols` from one client and
        // `width_px` from another produces a grid no view ever had: the pane
        // then renders, say, 66 columns inside the 733px that belonged to a
        // 38-column measurement. The stream id is the tie-break because
        // `HashMap` iteration order is unstable and an oscillating winner would
        // make the pane flip between two sizes on every event.
        let width_client = clients
            .iter()
            .min_by_key(|c| (c.cols, c.stream_id))
            .copied();
        let height_client = clients
            .iter()
            .min_by_key(|c| (c.rows, c.stream_id))
            .copied();

        let min_cols = width_client.map(|c| c.cols).unwrap_or(0);
        let min_rows = height_client.map(|c| c.rows).unwrap_or(0);

        // Prefer rebuilding the extent from the cell metrics: a client's
        // reported `width_px` can lag one frame behind its own grid, whereas
        // `cols * cell_w` is always consistent with the `cols` that won.
        let width_px = match width_client {
            Some(c) if c.cell_w > 0 => {
                (min_cols as u32 * c.cell_w as u32).min(u16::MAX as u32) as u16
            }
            Some(c) => c.width_px,
            None => 0,
        };
        let height_px = match height_client {
            Some(c) if c.cell_h > 0 => {
                (min_rows as u32 * c.cell_h as u32).min(u16::MAX as u32) as u16
            }
            Some(c) => c.height_px,
            None => 0,
        };

        let size = PaneSize {
            cols: min_cols,
            rows: min_rows,
            width_px,
            height_px,
        };

        let mut applied = self.applied_size.lock().await;
        if applied.get(&pane_id) == Some(&size) {
            return None;
        }
        applied.insert(pane_id, size);
        Some(size)
    }

    pub async fn has_stream(&self, pane_id: i32) -> bool {
        let streams = self.active_streams.lock().await;
        streams
            .get(&pane_id)
            .map(|m| !m.is_empty())
            .unwrap_or(false)
    }

    pub async fn has_serve_stream(&self, pane_id: i32) -> bool {
        let streams = self.active_streams.lock().await;
        streams.get(&pane_id).is_some_and(|clients| {
            clients
                .values()
                .any(|entry| entry.kind == StreamKind::Serve)
        })
    }

    pub async fn has_pane_stream(&self, pane_id: i32) -> bool {
        let streams = self.active_streams.lock().await;
        streams.get(&pane_id).is_some_and(|clients| {
            clients
                .values()
                .any(|entry| entry.kind == StreamKind::Pane)
        })
    }

    pub async fn active_count(&self) -> usize {
        let streams = self.active_streams.lock().await;
        streams.values().filter(|m| !m.is_empty()).count()
    }

    pub async fn shutdown_all(&self) {
        let streams = {
            let mut s = self.active_streams.lock().await;
            std::mem::take(&mut *s)
        };
        {
            let mut s = self.applied_size.lock().await;
            s.clear();
        }
        for (pane_id, clients) in streams {
            tracing::info!(
                "closing {} stream(s) for pane {} during shutdown",
                clients.len(),
                pane_id
            );
            drop(clients);
        }
    }
}

impl Default for PaneStreamManager {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Attach a client and keep its receiver alive, returning the stream id.
    async fn attach(mgr: &PaneStreamManager, pane_id: i32) -> (u64, mpsc::Receiver<PaneOutputEvent>) {
        let (tx, rx) = mpsc::channel(1);
        let id = mgr.register(pane_id, tx).await;
        (id, rx)
    }

    #[tokio::test]
    async fn serve_and_pane_stream_kinds_are_distinct() {
        let mgr = PaneStreamManager::new();
        let (serve_tx, _serve_rx) = mpsc::channel(1);
        mgr.register_with_kind(1, serve_tx, StreamKind::Serve)
            .await;
        assert!(mgr.has_serve_stream(1).await);
        assert!(!mgr.has_pane_stream(1).await);

        let (pane_tx, _pane_rx) = mpsc::channel(1);
        mgr.register_with_kind(2, pane_tx, StreamKind::Pane)
            .await;
        assert!(mgr.has_pane_stream(2).await);
        assert!(!mgr.has_serve_stream(2).await);
    }

    /// A client whose reported pixel extent disagrees with its own grid must not
    /// get that extent applied. This is the shape that pinned panes: 66 columns
    /// arriving with the 733px a 38-column grid had measured.
    #[tokio::test]
    async fn resize_extent_is_rebuilt_from_the_winning_grid() {
        let mgr = PaneStreamManager::new();
        let (id, _rx) = attach(&mgr, 1).await;

        let size = mgr
            .record_resize(1, id, 66, 11, 733, 347, 19, 31)
            .await
            .expect("first resize applies");

        assert_eq!(size.cols, 66);
        assert_eq!(size.width_px, 66 * 19, "stale 733px must not survive");
        assert_eq!(size.height_px, 11 * 31);
    }

    /// With several clients attached the grid is the smallest one, and the
    /// extent must describe *that* grid rather than a larger sibling's.
    #[tokio::test]
    async fn minimum_grid_keeps_a_matching_extent() {
        let mgr = PaneStreamManager::new();
        let (big_id, _big_rx) = attach(&mgr, 1).await;
        let (small_id, _small_rx) = attach(&mgr, 1).await;

        mgr.record_resize(1, big_id, 66, 11, 1254, 341, 19, 31)
            .await;
        let size = mgr
            .record_resize(1, small_id, 38, 11, 722, 341, 19, 31)
            .await
            .expect("smaller client changes the minimum");

        assert_eq!(size.cols, 38);
        assert_eq!(size.width_px, 38 * 19);
    }

    /// A client that goes away must stop pinning the pane. Its receiver being
    /// dropped is what marks the stream dead.
    #[tokio::test]
    async fn dropped_client_releases_the_pinned_size() {
        let mgr = PaneStreamManager::new();
        let (live_id, _live_rx) = attach(&mgr, 1).await;
        let (ghost_id, ghost_rx) = attach(&mgr, 1).await;

        mgr.record_resize(1, live_id, 66, 11, 1254, 341, 19, 31)
            .await;
        let pinned = mgr
            .record_resize(1, ghost_id, 20, 11, 380, 341, 19, 31)
            .await
            .expect("ghost shrinks the pane");
        assert_eq!(pinned.cols, 20);

        // The ghost's socket closes.
        drop(ghost_rx);

        let recovered = mgr
            .record_resize(1, live_id, 67, 11, 1273, 341, 19, 31)
            .await
            .expect("pane grows back once the ghost is gone");
        assert_eq!(recovered.cols, 67);
    }

    /// Exact ties must resolve to one client deterministically, otherwise the
    /// pane oscillates between two sizes as `HashMap` order shifts.
    #[tokio::test]
    async fn tied_clients_resolve_deterministically() {
        for _ in 0..32 {
            let mgr = PaneStreamManager::new();
            let (a, _arx) = attach(&mgr, 1).await;
            let (b, _brx) = attach(&mgr, 1).await;

            // Both report 40 columns but disagree on the cell width, so the
            // winner decides between 800px and 760px.
            let first = mgr
                .record_resize(1, a, 40, 11, 800, 341, 20, 31)
                .await
                .expect("first resize applies");
            assert_eq!(first.width_px, 40 * 20);

            // The lower stream id (`a`) must win the tie every time. If the
            // choice ever landed on `b`, the recomputed size would differ and
            // the call would return Some — which is exactly the flip-flop that
            // makes a pane resize underneath a stable layout.
            let second = mgr.record_resize(1, b, 40, 11, 760, 341, 19, 31).await;
            assert_eq!(
                second, None,
                "tie resolved away from the lower stream id: the pane would oscillate"
            );
        }
    }
}
