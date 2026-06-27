pub use maal_common::proto_addon_lifecycle as lifecycle;

pub use lifecycle::{
    addon_lifecycle_client::AddonLifecycleClient,
    addon_lifecycle_server::{AddonLifecycle, AddonLifecycleServer},
    AttachEvent, AttachResponse, BlurEvent, CommandRequest, CommandResponse, CreateEvent,
    CreateResponse, DestroyEvent, FocusEvent, OutputEvent, ResizeEvent, SubscribeRequest,
};

pub use tonic::{Request, Response, Status, Streaming};

use maal_common::proto_addon_db::addon_db_client::AddonDbClient;
use maal_common::proto_addon_db::{
    AppendDataRequest, GetDataRequest, GetPaneExtraRequest, NotifyRequest, PaneExtraResponse,
    SetPaneCwdRequest, SetPaneExtraRequest, SetStatusRequest,
};

use std::sync::Arc;
use tokio::sync::Mutex;

enum ClientState {
    Disconnected { endpoint: String },
    Connected(AddonDbClient<tonic::transport::Channel>),
}

pub struct AddonContext {
    state: Arc<Mutex<ClientState>>,
    pane_id: i32,
}

impl AddonContext {
    /// Create without connecting — lazy connection on first use.
    pub fn new(db_endpoint: &str, pane_id: i32) -> Self {
        Self {
            state: Arc::new(Mutex::new(ClientState::Disconnected {
                endpoint: db_endpoint.to_string(),
            })),
            pane_id,
        }
    }

    /// Update the pane_id (called on each on_create)
    pub fn set_pane_id(&mut self, pane_id: i32) {
        self.pane_id = pane_id;
    }

    async fn client(&self) -> anyhow::Result<tokio::sync::MutexGuard<'_, ClientState>> {
        let mut state = self.state.lock().await;
        if let ClientState::Disconnected { endpoint } = &*state {
            let path = endpoint
                .strip_prefix("unix://")
                .unwrap_or(endpoint);
            let channel = connect_unix(path).await?;
            *state = ClientState::Connected(AddonDbClient::new(channel));
        }
        Ok(state)
    }

    /// Set pane status: "idle" | "running" | "error" | "exited"
    pub async fn set_status(&mut self, status: &str) -> anyhow::Result<()> {
        let mut state = self.client().await?;
        if let ClientState::Connected(ref mut client) = *state {
            client
                .set_pane_status(SetStatusRequest {
                    pane_id: self.pane_id,
                    status: status.to_string(),
                })
                .await?;
        }
        Ok(())
    }

    /// Set pane extra (raw JSON string)
    pub async fn set_extra_raw(&mut self, extra: &str) -> anyhow::Result<()> {
        let mut state = self.client().await?;
        if let ClientState::Connected(ref mut client) = *state {
            client
                .set_pane_extra(SetPaneExtraRequest {
                    pane_id: self.pane_id,
                    extra: extra.to_string(),
                })
                .await?;
        }
        Ok(())
    }

    /// Set pane extra (serde_json::Value)
    pub async fn set_extra(&mut self, extra: &serde_json::Value) -> anyhow::Result<()> {
        self.set_extra_raw(&extra.to_string()).await
    }

    /// Get pane extra as string
    pub async fn get_extra(&mut self) -> anyhow::Result<String> {
        let mut state = self.client().await?;
        if let ClientState::Connected(ref mut client) = *state {
            let resp = client
                .get_pane_extra(GetPaneExtraRequest {
                    pane_id: self.pane_id,
                })
                .await?
                .into_inner();
            Ok(resp.extra)
        } else {
            Ok(String::new())
        }
    }

    /// Get pane extra parsed as serde_json::Value
    pub async fn get_extra_json(&mut self) -> anyhow::Result<serde_json::Value> {
        let raw = self.get_extra().await?;
        Ok(serde_json::from_str(&raw).unwrap_or(serde_json::Value::Null))
    }

    /// Set pane working directory
    pub async fn set_cwd(&mut self, cwd: &str) -> anyhow::Result<()> {
        let mut state = self.client().await?;
        if let ClientState::Connected(ref mut client) = *state {
            client
                .set_pane_cwd(SetPaneCwdRequest {
                    pane_id: self.pane_id,
                    cwd: cwd.to_string(),
                })
                .await?;
        }
        Ok(())
    }

    /// Append data (e.g., scrollback content)
    pub async fn append_data(&mut self, kind: &str, data: &[u8]) -> anyhow::Result<()> {
        let mut state = self.client().await?;
        if let ClientState::Connected(ref mut client) = *state {
            client
                .append_pane_data(AppendDataRequest {
                    pane_id: self.pane_id,
                    kind: kind.to_string(),
                    data: data.to_vec(),
                })
                .await?;
        }
        Ok(())
    }

    /// Get all data for a given kind (e.g., "scrollback")
    pub async fn get_data(&mut self, kind: &str) -> anyhow::Result<Vec<u8>> {
        let mut state = self.client().await?;
        if let ClientState::Connected(ref mut client) = *state {
            let resp = client
                .get_pane_data(GetDataRequest {
                    pane_id: self.pane_id,
                    kind: kind.to_string(),
                    from_seq: 0,
                    limit: 0,
                })
                .await?
                .into_inner();

            let mut data = Vec::new();
            let mut stream = resp;
            while let Some(row) = stream.message().await? {
                data.extend_from_slice(&row.data);
            }
            Ok(data)
        } else {
            Ok(Vec::new())
        }
    }

    /// Send a notification
    pub async fn notify(
        &mut self,
        title: &str,
        body: &str,
        level: &str,
    ) -> anyhow::Result<()> {
        let mut state = self.client().await?;
        if let ClientState::Connected(ref mut client) = *state {
            client
                .notify(NotifyRequest {
                    pane_id: self.pane_id,
                    title: title.to_string(),
                    body: body.to_string(),
                    level: level.to_string(),
                })
                .await?;
        }
        Ok(())
    }
}

async fn connect_unix(
    path: &str,
) -> anyhow::Result<tonic::transport::Channel> {
    use tokio::net::UnixStream;
    use tonic::transport::Endpoint;

    let path = path.to_owned();
    let channel = Endpoint::try_from("http://localhost")
        .expect("valid endpoint")
        .connect_with_connector(tower::service_fn(move |_: tonic::transport::Uri| {
            let path = path.clone();
            async move {
                let stream = UnixStream::connect(path).await?;
                Ok::<_, std::io::Error>(hyper_util::rt::TokioIo::new(stream))
            }
        }))
        .await?;
    Ok(channel)
}
