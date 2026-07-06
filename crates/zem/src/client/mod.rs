mod addon;
mod environment;
mod notification;
mod pane;
mod session;
mod tab;
mod task;
mod user;
mod variable;
mod workspace;

use connectrpc::client::{HttpClient, ClientConfig};
use crate::zem::ZemServiceClient;

pub struct GrpcClient {
    inner: Option<ZemServiceClient<HttpClient>>,
}

impl GrpcClient {
    pub async fn connect(addr: &str) -> anyhow::Result<Self> {
        let http = HttpClient::plaintext();
        let config = ClientConfig::new(addr.parse()?);
        Ok(Self {
            inner: Some(ZemServiceClient::new(http, config)),
        })
    }

    pub(crate) fn require_client(&mut self) -> anyhow::Result<&mut ZemServiceClient<HttpClient>> {
        self.inner.as_mut().ok_or_else(|| anyhow::anyhow!("not connected to gRPC server"))
    }
}
