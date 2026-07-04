use super::GrpcClient;

impl GrpcClient {
    pub async fn list_tasks(&mut self, workspace_id: i32) -> anyhow::Result<Vec<crate::proto::Task>> {
        let client = self.require_client()?;
        let resp = client
            .list_tasks(crate::proto::ListTasksRequest { workspace_id })
            .await?;
        Ok(resp.into_inner().tasks)
    }

    pub async fn get_task(&mut self, workspace_id: i32, name: &str) -> anyhow::Result<crate::proto::Task> {
        let client = self.require_client()?;
        let resp = client
            .get_task(crate::proto::GetTaskRequest {
                workspace_id,
                name: name.to_string(),
            })
            .await?;
        Ok(resp.into_inner().task.unwrap())
    }

    pub async fn add_task(
        &mut self,
        workspace_id: i32,
        name: &str,
        command: &str,
        description: Option<&str>,
        depends: &[String],
    ) -> anyhow::Result<crate::proto::Task> {
        let client = self.require_client()?;
        let resp = client
            .add_task(crate::proto::AddTaskRequest {
                workspace_id,
                name: name.to_string(),
                command: command.to_string(),
                description: description.map(|s| s.to_string()),
                depends: depends.to_vec(),
            })
            .await?;
        Ok(resp.into_inner().task.unwrap())
    }

    pub async fn update_task(
        &mut self,
        workspace_id: i32,
        name: &str,
        command: Option<&str>,
        description: Option<&str>,
        depends: Option<&[String]>,
    ) -> anyhow::Result<crate::proto::Task> {
        let client = self.require_client()?;
        let resp = client
            .update_task(crate::proto::UpdateTaskRequest {
                workspace_id,
                name: name.to_string(),
                command: command.map(|s| s.to_string()),
                description: description.map(|s| s.to_string()),
                depends: depends.unwrap_or(&[]).to_vec(),
            })
            .await?;
        Ok(resp.into_inner().task.unwrap())
    }

    pub async fn remove_task(&mut self, workspace_id: i32, name: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .remove_task(crate::proto::RemoveTaskRequest {
                workspace_id,
                name: name.to_string(),
            })
            .await?;
        Ok(())
    }

    pub async fn run_task(&mut self, workspace_id: i32, name: &str) -> anyhow::Result<(i32, String)> {
        let client = self.require_client()?;
        let resp = client
            .run_task(crate::proto::RunTaskRequest {
                workspace_id,
                name: name.to_string(),
            })
            .await?;
        let r = resp.into_inner();
        Ok((r.exit_code, r.output))
    }
}
