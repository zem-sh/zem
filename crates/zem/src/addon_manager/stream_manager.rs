use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};

use tokio::sync::{mpsc, Mutex};

use crate::PaneOutputEvent;

/// A single attached client's stream and last-reported grid size.
pub(crate) struct StreamEntry {
    #[allow(dead_code)]
    pub tx: mpsc::Sender<PaneOutputEvent>,
    pub cols: u16,
    pub rows: u16,
    pub width_px: u16,
    pub height_px: u16,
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

    /// Register a new attached client for a pane. Never rejects — multiple
    /// clients may attach to the same pane simultaneously. Returns a unique
    /// stream id that must be used for later `unregister`/`record_resize`.
    pub async fn register(&self, pane_id: i32, tx: mpsc::Sender<PaneOutputEvent>) -> u64 {
        let stream_id = self.next_stream_id.fetch_add(1, Ordering::Relaxed);
        let mut streams = self.active_streams.lock().await;
        streams
            .entry(pane_id)
            .or_default()
            .insert(
                stream_id,
                StreamEntry {
                    tx,
                    cols: 0,
                    rows: 0,
                    width_px: 0,
                    height_px: 0,
                },
            );
        stream_id
    }

    /// Record a client's reported grid size and return the new minimum size
    /// across all attached clients if it differs from the last applied size.
    pub async fn record_resize(
        &self,
        pane_id: i32,
        stream_id: u64,
        cols: u16,
        rows: u16,
        width_px: u16,
        height_px: u16,
    ) -> Option<PaneSize> {
        {
            let mut streams = self.active_streams.lock().await;
            if let Some(entry) = streams.get_mut(&pane_id).and_then(|m| m.get_mut(&stream_id)) {
                entry.cols = cols;
                entry.rows = rows;
                entry.width_px = width_px;
                entry.height_px = height_px;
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
        let clients: Vec<PaneSize> = {
            let streams = self.active_streams.lock().await;
            streams
                .get(&pane_id)
                .map(|m| {
                    m.values()
                        .filter(|e| e.cols > 0 && e.rows > 0)
                        .map(|e| PaneSize {
                            cols: e.cols,
                            rows: e.rows,
                            width_px: e.width_px,
                            height_px: e.height_px,
                        })
                        .collect()
                })
                .unwrap_or_default()
        };

        if clients.is_empty() {
            return None;
        }

        let min_cols = clients.iter().map(|s| s.cols).min().unwrap();
        let min_rows = clients.iter().map(|s| s.rows).min().unwrap();
        let width_px = clients
            .iter()
            .find(|s| s.cols == min_cols)
            .map(|s| s.width_px)
            .unwrap_or(0);
        let height_px = clients
            .iter()
            .find(|s| s.rows == min_rows)
            .map(|s| s.height_px)
            .unwrap_or(0);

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
