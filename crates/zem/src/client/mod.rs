mod addon;
mod environment;
mod notification;
mod pane;
mod tab;
mod task;
mod user;
mod variable;
mod workspace;

use tonic::transport::Channel;
use crate::proto::zem_service_client::ZemServiceClient;

pub struct GrpcClient {
    inner: Option<ZemServiceClient<Channel>>,
}

impl GrpcClient {
    pub fn disconnected() -> Self {
        Self { inner: None }
    }

    pub async fn connect(addr: &str) -> anyhow::Result<Self> {
        let channel = Channel::from_shared(addr.to_string())?.connect().await?;
        Ok(Self {
            inner: Some(ZemServiceClient::new(channel)),
        })
    }

    pub async fn connect_to(&mut self, addr: &str) -> anyhow::Result<()> {
        let channel = Channel::from_shared(addr.to_string())?.connect().await?;
        self.inner = Some(ZemServiceClient::new(channel));
        Ok(())
    }

    pub(crate) fn require_client(&mut self) -> anyhow::Result<&mut ZemServiceClient<Channel>> {
        self.inner.as_mut().ok_or_else(|| anyhow::anyhow!("not connected to gRPC server"))
    }

    pub fn inner_mut(&mut self) -> anyhow::Result<&mut ZemServiceClient<Channel>> {
        self.require_client()
    }
}
