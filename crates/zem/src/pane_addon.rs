// ── Output event from a pane ─────────────────────────────────────────────

#[derive(Debug, Clone)]
pub enum PaneOutputEvent {
    Data(Vec<u8>),
    Exit(Vec<u8>),
}


