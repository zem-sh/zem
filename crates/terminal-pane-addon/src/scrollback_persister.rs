use std::sync::Arc;
use tokio::sync::Mutex;
use tokio::time::{interval, Duration};

use maal_common::pane_addon::PaneDb;
use crate::scrollback::ScrollbackManager;

const SAVE_INTERVAL: Duration = Duration::from_secs(5);

pub struct ScrollbackPersister {
    scrollback_manager: Arc<Mutex<ScrollbackManager>>,
    db: Arc<dyn PaneDb>,
}

impl ScrollbackPersister {
    pub fn new(
        scrollback_manager: Arc<Mutex<ScrollbackManager>>,
        db: Arc<dyn PaneDb>,
    ) -> Self {
        Self {
            scrollback_manager,
            db,
        }
    }

    pub async fn run(self) {
        let mut tick = interval(SAVE_INTERVAL);
        tick.tick().await;

        loop {
            tick.tick().await;
            save_pending(&self.scrollback_manager, &*self.db).await;
        }
    }
}

async fn save_pending(
    scrollback_manager: &Arc<Mutex<ScrollbackManager>>,
    db: &(dyn PaneDb + Send + Sync),
) {
    let dirty_panes = {
        let mgr = scrollback_manager.lock().await;
        mgr.get_dirty_panes()
    };

    if dirty_panes.is_empty() {
        return;
    }

    tracing::info!("Persister: {} dirty pane(s): {:?}", dirty_panes.len(), dirty_panes);

    for pane_id in &dirty_panes {
        let (data, cwd) = {
            let mut mgr = scrollback_manager.lock().await;
            let data = mgr.take_pending(*pane_id).unwrap_or_default();
            let cwd = mgr.get_cwd(*pane_id);
            (data, cwd)
        };

        tracing::info!("Persister: pane={}, data_len={}", pane_id, data.len());

        if !data.is_empty() {
            if let Err(e) = db.append_pane_data(*pane_id, "scrollback", &data).await {
                tracing::warn!("Failed to save scrollback for {}: {}", pane_id, e);
            }
        }

        if let Some(ref c) = cwd {
            if let Err(e) = db.set_pane_cwd(*pane_id, c).await {
                tracing::warn!("Failed to save CWD for {}: {}", pane_id, e);
            }
        }
    }
}

pub async fn spawn_persister(
    scrollback_manager: Arc<Mutex<ScrollbackManager>>,
    db: Arc<dyn PaneDb>,
) -> tokio::task::JoinHandle<()> {
    let persister = ScrollbackPersister::new(scrollback_manager, db);
    tokio::spawn(async move {
        persister.run().await;
    })
}

pub async fn flush_now(
    scrollback_manager: &Arc<Mutex<ScrollbackManager>>,
    db: &(dyn PaneDb + Send + Sync),
) {
    save_pending(scrollback_manager, db).await;
}
