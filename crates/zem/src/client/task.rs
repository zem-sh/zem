use super::GrpcClient;
use buffa::MessageView;

impl GrpcClient {
    pub async fn list_tasks(&mut self, workspace_id: i32) -> anyhow::Result<Vec<crate::zem::Task>> {
        let client = self.require_client()?;
        let resp = client
            .list_tasks(crate::zem::ListTasksRequest { workspace_id, ..Default::default() })
            .await?;
        let view = resp.view();
        let mut result = Vec::new();
        for t in &view.tasks {
            result.push(t.to_owned_message().map_err(|e| anyhow::anyhow!(e))?);
        }
        Ok(result)
    }

    pub async fn get_task(&mut self, workspace_id: i32, name: &str) -> anyhow::Result<crate::zem::Task> {
        let client = self.require_client()?;
        let resp = client
            .get_task(crate::zem::GetTaskRequest {
                workspace_id,
                name: name.to_string(),
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        view.task.as_option()
            .ok_or_else(|| anyhow::anyhow!("task not found"))?
            .to_owned_message()
            .map_err(|e| anyhow::anyhow!(e))
    }

    pub async fn add_task(
        &mut self,
        workspace_id: i32,
        name: &str,
        command: &str,
        description: Option<&str>,
        depends: &[String],
        allowed_runners: &[String],
    ) -> anyhow::Result<crate::zem::Task> {
        let client = self.require_client()?;
        let resp = client
            .add_task(crate::zem::AddTaskRequest {
                workspace_id,
                name: name.to_string(),
                command: command.to_string(),
                description: description.map(|s| s.to_string()),
                depends: depends.to_vec(),
                allowed_runners: allowed_runners.to_vec(),
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        view.task.as_option()
            .ok_or_else(|| anyhow::anyhow!("task not found"))?
            .to_owned_message()
            .map_err(|e| anyhow::anyhow!(e))
    }

    pub async fn update_task(
        &mut self,
        workspace_id: i32,
        name: &str,
        command: Option<&str>,
        description: Option<&str>,
        depends: Option<&[String]>,
        allowed_runners: Option<&[String]>,
    ) -> anyhow::Result<crate::zem::Task> {
        let client = self.require_client()?;
        let resp = client
            .update_task(crate::zem::UpdateTaskRequest {
                workspace_id,
                name: name.to_string(),
                command: command.map(|s| s.to_string()),
                description: description.map(|s| s.to_string()),
                depends: depends.map(|d| d.to_vec()).unwrap_or_default(),
                allowed_runners: allowed_runners.map(|r| r.to_vec()).unwrap_or_default(),
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        view.task.as_option()
            .ok_or_else(|| anyhow::anyhow!("task not found"))?
            .to_owned_message()
            .map_err(|e| anyhow::anyhow!(e))
    }

    pub async fn remove_task(&mut self, workspace_id: i32, name: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client.remove_task(crate::zem::RemoveTaskRequest {
            workspace_id,
            name: name.to_string(),
            ..Default::default()
        }).await?;
        Ok(())
    }

    pub async fn run_task(&mut self, workspace_id: i32, name: &str, user_id: &str) -> anyhow::Result<(i32, String, i32)> {
        let client = self.require_client()?;
        let resp = client
            .run_task(crate::zem::RunTaskRequest {
                workspace_id,
                name: name.to_string(),
                user_id: user_id.to_string(),
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        Ok((view.exit_code, view.output.to_string(), view.run_id))
    }

    pub async fn list_task_runs(
        &mut self,
        workspace_id: i32,
        task_name: &str,
        limit: i32,
    ) -> anyhow::Result<Vec<crate::zem::TaskRun>> {
        let client = self.require_client()?;
        let resp = client
            .list_task_runs(crate::zem::ListTaskRunsRequest {
                workspace_id,
                task_name: task_name.to_string(),
                limit,
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        let mut result = Vec::new();
        for r in &view.runs {
            result.push(r.to_owned_message().map_err(|e| anyhow::anyhow!(e))?);
        }
        Ok(result)
    }

    pub async fn get_task_run(&mut self, run_id: i32) -> anyhow::Result<crate::zem::TaskRun> {
        let client = self.require_client()?;
        let resp = client
            .get_task_run(crate::zem::GetTaskRunRequest {
                run_id,
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        view.run.as_option()
            .ok_or_else(|| anyhow::anyhow!("task run not found"))?
            .to_owned_message()
            .map_err(|e| anyhow::anyhow!(e))
    }
}
