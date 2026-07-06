use super::GrpcClient;

impl GrpcClient {
    pub async fn create_session(&mut self, name: &str) -> anyhow::Result<crate::zem::CreateSessionResponse> {
        let client = self.require_client()?;
        let resp = client
            .create_session(crate::zem::CreateSessionRequest {
                name: name.to_string(),
                ..Default::default()
            })
            .await?;
        Ok(resp.into_owned())
    }

    pub async fn get_session(&mut self, id: i32) -> anyhow::Result<crate::zem::GetSessionResponse> {
        let client = self.require_client()?;
        let resp = client
            .get_session(crate::zem::GetSessionRequest {
                id,
                ..Default::default()
            })
            .await?;
        Ok(resp.into_owned())
    }

    pub async fn list_sessions(&mut self) -> anyhow::Result<crate::zem::ListSessionsResponse> {
        let client = self.require_client()?;
        let resp = client
            .list_sessions(crate::zem::ListSessionsRequest {
                ..Default::default()
            })
            .await?;
        Ok(resp.into_owned())
    }

    pub async fn delete_session(&mut self, id: i32) -> anyhow::Result<crate::zem::DeleteSessionResponse> {
        let client = self.require_client()?;
        let resp = client
            .delete_session(crate::zem::DeleteSessionRequest {
                id,
                ..Default::default()
            })
            .await?;
        Ok(resp.into_owned())
    }

    pub async fn rename_session(&mut self, id: i32, name: &str) -> anyhow::Result<crate::zem::RenameSessionResponse> {
        let client = self.require_client()?;
        let resp = client
            .rename_session(crate::zem::RenameSessionRequest {
                id,
                name: name.to_string(),
                ..Default::default()
            })
            .await?;
        Ok(resp.into_owned())
    }

    pub async fn lock_session(&mut self, id: i32) -> anyhow::Result<crate::zem::LockSessionResponse> {
        let client = self.require_client()?;
        let resp = client
            .lock_session(crate::zem::LockSessionRequest {
                id,
                ..Default::default()
            })
            .await?;
        Ok(resp.into_owned())
    }

    pub async fn unlock_session(&mut self, id: i32) -> anyhow::Result<crate::zem::UnlockSessionResponse> {
        let client = self.require_client()?;
        let resp = client
            .unlock_session(crate::zem::UnlockSessionRequest {
                id,
                ..Default::default()
            })
            .await?;
        Ok(resp.into_owned())
    }

    pub async fn add_session_user(&mut self, session_id: i32, user_id: &str, role: &str) -> anyhow::Result<crate::zem::AddSessionUserResponse> {
        let client = self.require_client()?;
        let resp = client
            .add_session_user(crate::zem::AddSessionUserRequest {
                session_id,
                user_id: user_id.to_string(),
                role: role.to_string(),
                ..Default::default()
            })
            .await?;
        Ok(resp.into_owned())
    }

    pub async fn remove_session_user(&mut self, session_id: i32, user_id: &str) -> anyhow::Result<crate::zem::RemoveSessionUserResponse> {
        let client = self.require_client()?;
        let resp = client
            .remove_session_user(crate::zem::RemoveSessionUserRequest {
                session_id,
                user_id: user_id.to_string(),
                ..Default::default()
            })
            .await?;
        Ok(resp.into_owned())
    }

    pub async fn list_session_users(&mut self, session_id: i32) -> anyhow::Result<crate::zem::ListSessionUsersResponse> {
        let client = self.require_client()?;
        let resp = client
            .list_session_users(crate::zem::ListSessionUsersRequest {
                session_id,
                ..Default::default()
            })
            .await?;
        Ok(resp.into_owned())
    }
}
