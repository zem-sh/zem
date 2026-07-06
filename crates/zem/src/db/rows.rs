use anyhow::Result;
use sqlx::Row;
use crate::types::Tab;
use crate::{Variable, Pane, PaneStatus, Task, Workspace};

use crate::util::json::parse_json_or_default;
use crate::util::row::{row_int, row_optional_int, row_optional_text, row_text, row_uint};

use super::{Environment, Notification, User};

pub(crate) fn user_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<User> {
    Ok(User {
        uuid: row_text(row, 0)?,
        username: row_text(row, 1)?,
        active_session_id: row_optional_int(row, 2)?,
    })
}

pub(crate) fn workspace_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<Workspace> {
    Ok(Workspace {
        id: row_int(row, 0)?,
        name: row_text(row, 1)?,
        session_id: row_int(row, 2)?,
        cwd: row_optional_text(row, 3)?,
        icon: row_optional_text(row, 4)?,
        position: row_uint(row, 5)?,
        pinned: row.try_get::<Option<bool>, _>(6)?.unwrap_or(false),
        active_environment_id: row_optional_int(row, 7)?,
        created_at: row_text(row, 8)?,
        updated_at: row_text(row, 9)?,
    })
}

pub(crate) fn environment_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<Environment> {
    Ok(Environment {
        id: row_int(row, 0)?,
        workspace_id: row_int(row, 1)?,
        name: row_text(row, 2)?,
        created_at: row_text(row, 3)?,
        updated_at: row_text(row, 4)?,
    })
}

pub(crate) fn variable_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<Variable> {
    Ok(Variable {
        key: row_text(row, 0)?,
        value: row_text(row, 1)?,
        environment: row_text(row, 2)?,
        created_at: row_text(row, 3)?,
        updated_at: row_text(row, 4)?,
    })
}

pub(crate) fn task_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<Task> {
    let depends_str = row_text(row, 3)?;
    let depends: Vec<String> = serde_json::from_str(&depends_str).unwrap_or_default();
    let status = row_text(row, 4)?;
    let last_exit_code = row.try_get::<Option<i32>, _>(5)?;
    let last_output = row_text(row, 6)?;
    let last_run_at = row.try_get::<Option<String>, _>(7)?;
    let last_run_by = row_text(row, 8)?;
    let allowed_runners_str = row_text(row, 9)?;
    let allowed_runners: Vec<String> = serde_json::from_str(&allowed_runners_str).unwrap_or_default();
    Ok(Task {
        name: row_text(row, 0)?,
        command: row_text(row, 1)?,
        description: row_text(row, 2)?,
        depends,
        status,
        last_exit_code,
        last_output,
        last_run_at,
        last_run_by,
        allowed_runners,
    })
}

pub(crate) fn task_run_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<crate::TaskRun> {
    let exit_code = row.try_get::<Option<i32>, _>(4)?;
    let finished_at = row.try_get::<Option<String>, _>(7)?;
    let duration_secs = row.try_get::<Option<f32>, _>(8)?;
    Ok(crate::TaskRun {
        id: row_int(row, 0)?,
        workspace_id: row_int(row, 1)?,
        task_name: row_text(row, 2)?,
        status: row_text(row, 3)?,
        exit_code,
        output: row_text(row, 5)?,
        started_at: row_text(row, 6)?,
        finished_at,
        duration_secs,
        run_by: row_text(row, 9)?,
    })
}

pub(crate) fn tab_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<Tab> {
    Ok(Tab {
        id: row_int(row, 0)?,
        workspace_id: row_int(row, 1)?,
        name: row_text(row, 2)?,
        icon: row_optional_text(row, 3)?,
        position: row_uint(row, 4)?,
        pinned: row.try_get::<Option<bool>, _>(5)?.unwrap_or(false),
        created_at: row_text(row, 6)?,
        updated_at: row_text(row, 7)?,
    })
}

pub(crate) fn pane_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<Pane> {
    let status_str = row_text(row, 7)?;
    let status = match status_str.as_str() {
        "running" => PaneStatus::Running,
        "error" => PaneStatus::Error,
        "success" => PaneStatus::Success,
        _ => PaneStatus::Idle,
    };
    let extra_str = row_text(row, 13)?;
    let extra = parse_json_or_default(&extra_str);
    Ok(Pane {
        id: row_int(row, 0)?,
        tab_id: row_int(row, 1)?,
        kind: row_text(row, 2)?,
        name: row_text(row, 3)?,
        icon: row_optional_text(row, 4)?,
        description: row_optional_text(row, 5)?,
        cwd: row_optional_text(row, 6)?,
        status,
        width: row.try_get::<Option<f64>, _>(8)?,
        height: row.try_get::<Option<f64>, _>(9)?,
        position: row_uint(row, 10)?,
        column_idx: row_uint(row, 11)?,
        row_idx: row_uint(row, 12)?,
        extra,
        collection: row_optional_text(row, 14)?,
        created_at: row_text(row, 15)?,
        updated_at: row_text(row, 16)?,
    })
}

pub(crate) fn notification_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<Notification> {
    Ok(Notification {
        id: row_int(row, 0)?,
        title: row_text(row, 1)?,
        body: row_text(row, 2)?,
        level: row_text(row, 3)?,
        source: row_text(row, 4)?,
        scope_type: row_text(row, 5)?,
        scope_id: row_optional_int(row, 6)?,
        read: row.try_get::<Option<bool>, _>(7)?.unwrap_or(false),
        created_at: row_text(row, 8)?,
    })
}
