pub use maal_common::proto_addon_lifecycle as lifecycle;
pub use maal_common::proto_addon_db as db;

pub use lifecycle::{
    addon_lifecycle_client::AddonLifecycleClient,
    addon_lifecycle_server::{AddonLifecycle, AddonLifecycleServer},
    BlurEvent, CommandRequest, CommandResponse, CreateEvent, CreateResponse, DestroyEvent,
    FocusEvent, OutputEvent, ResizeEvent, SubscribeRequest,
};

pub use db::{
    addon_db_client::AddonDbClient,
    addon_db_server::AddonDb,
    AppendDataRequest, GetDataRequest, NotifyRequest, PaneDataRow, PaneExtraResponse,
    SetPaneExtraRequest, SetStatusRequest, TokenRequest,
};

pub use tonic::{Request, Response, Status, Streaming};
