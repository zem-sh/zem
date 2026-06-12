use std::sync::Arc;
use tokio::sync::Mutex;
use tokio::time::{interval, Duration};

use crate::db::Database;
use crate::scrollback::ScrollbackManager;

const SAVE_INTERVAL: Duration = Duration::from_secs(5);

pub struct ScrollbackPersister {
    scrollback_manager: Arc<Mutex<ScrollbackManager>>,
    db: Arc<Mutex<Database>>,
}

impl ScrollbackPersister {
    pub fn new(
        scrollback_manager: Arc<Mutex<ScrollbackManager>>,
        db: Arc<Mutex<Database>>,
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
            save_pending(&self.scrollback_manager, &self.db).await;
        }
    }
}

async fn save_pending(
    scrollback_manager: &Arc<Mutex<ScrollbackManager>>,
    db: &Arc<Mutex<Database>>,
) {
    let dirty_panes = {
        let mgr = scrollback_manager.lock().await;
        mgr.get_dirty_panes()
    };

    if dirty_panes.is_empty() {
        return;
    }

    tracing::info!("Persister: {} dirty pane(s): {:?}", dirty_panes.len(), dirty_panes);

    for pane_uuid in &dirty_panes {
        let (data, cwd) = {
            let mut mgr = scrollback_manager.lock().await;
            let data = mgr.take_pending(pane_uuid).unwrap_or_default();
            let cwd = mgr.get_cwd(pane_uuid);
            (data, cwd)
        };

        tracing::info!("Persister: pane={}, data_len={}", pane_uuid, data.len());

        if !data.is_empty() {
            let db_lock = db.lock().await;
            if let Err(e) = db_lock.append_scrollback_chunk(pane_uuid, &data).await {
                tracing::warn!("Failed to save scrollback for {}: {}", pane_uuid, e);
            }
        }

        if let Some(ref c) = cwd {
            let db_lock = db.lock().await;
            if let Err(e) = db_lock.set_pane_cwd(pane_uuid, c).await {
                tracing::warn!("Failed to save CWD for {}: {}", pane_uuid, e);
            }
        }
    }
}

pub async fn spawn_persister(
    scrollback_manager: Arc<Mutex<ScrollbackManager>>,
    db: Arc<Mutex<Database>>,
) -> tokio::task::JoinHandle<()> {
    let persister = ScrollbackPersister::new(scrollback_manager, db);
    tokio::spawn(async move {
        persister.run().await;
    })
}

pub async fn flush_now(
    scrollback_manager: &Arc<Mutex<ScrollbackManager>>,
    db: &Arc<Mutex<Database>>,
) {
    save_pending(scrollback_manager, db).await;
}
