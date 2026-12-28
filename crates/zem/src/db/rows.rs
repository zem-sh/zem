use crate::types::Tab;
use crate::{
    resolve_pane_display_icon, resolve_pane_display_name, Pane, PaneMeta, PaneStatus, Session,
    Task, TaskMeta, Variable,
};
use anyhow::Result;
use sqlx::Row;

use crate::util::json::parse_json_or_default;
use crate::util::row::{row_int, row_optional_int, row_optional_text, row_text, row_uint};

use super::{Environment, Notification, User};
use crate::types::UserRole;

pub(crate) fn user_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<User> {
    let role_str = row_text(row, 2)?;
    let role = UserRole::parse(&role_str)
        .ok_or_else(|| anyhow::anyhow!("invalid user role: {}", role_str))?;
    Ok(User {
        uuid: row_text(row, 0)?,
        username: row_text(row, 1)?,
        role,
    })
}

pub(crate) fn session_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<Session> {
    Ok(Session {
        id: row_int(row, 0)?,
        name: row_text(row, 1)?,
        cwd: row_optional_text(row, 2)?,
        base_directory: row_optional_text(row, 3)?,
        icon: row_optional_text(row, 4)?,
        position: row_uint(row, 5)?,
        pinned: row.try_get::<Option<bool>, _>(6)?.unwrap_or(false),
        active_environment_id: row_optional_int(row, 7)?,
        created_at: row_text(row, 8)?,
        updated_at: row_text(row, 9)?,
        temp_cwd: row_optional_text(row, 10)?,
        color: row_optional_text(row, 11)?,
        focused_tab_id: row_optional_int(row, 12)?,
        default_layout_type: row_optional_text(row, 13)?,
        resolved_cwd: None,
    })
}

pub(crate) fn environment_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<Environment> {
    Ok(Environment {
        id: row_int(row, 0)?,
        session_id: row_int(row, 1)?,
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

pub(crate) fn task_meta_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<TaskMeta> {
    let depends_str = row_text(row, 3)?;
    let depends: Vec<String> = serde_json::from_str(&depends_str).unwrap_or_default();
    let status = row_text(row, 4)?;
    let last_exit_code = row.try_get::<Option<i32>, _>(5)?;
    let last_run_at = row.try_get::<Option<String>, _>(6)?;
    let last_run_by = row_text(row, 7)?;
    let allowed_runners_str = row_text(row, 8)?;
    let allowed_runners: Vec<String> =
        serde_json::from_str(&allowed_runners_str).unwrap_or_default();
    let schedule: crate::TaskSchedule = serde_json::from_str(&row_text(row, 9)?)?;
    let executor: crate::TaskExecutor =
        serde_json::from_str(&row_text(row, 10)?).unwrap_or_default();
    Ok(TaskMeta {
        name: row_text(row, 0)?,
        script: row_text(row, 1)?,
        executor,
        description: row_text(row, 2)?,
        depends,
        status,
        last_exit_code,
        last_run_at,
        last_run_by,
        allowed_runners,
        schedule,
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
    let allowed_runners: Vec<String> =
        serde_json::from_str(&allowed_runners_str).unwrap_or_default();
    let schedule: crate::TaskSchedule = serde_json::from_str(&row_text(row, 10)?)?;
    let executor: crate::TaskExecutor =
        serde_json::from_str(&row_text(row, 12)?).unwrap_or_default();
    Ok(Task {
        name: row_text(row, 0)?,
        script: row_text(row, 1)?,
        executor,
        description: row_text(row, 2)?,
        depends,
        status,
        last_exit_code,
        last_output,
        last_run_at,
        last_run_by,
        allowed_runners,
        schedule,
        schedule_user_id: row_text(row, 11)?,
    })
}

pub(crate) fn task_run_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<crate::TaskRun> {
    let exit_code = row.try_get::<Option<i32>, _>(4)?;
    let finished_at = row.try_get::<Option<String>, _>(7)?;
    let duration_secs = row.try_get::<Option<f32>, _>(8)?;
    Ok(crate::TaskRun {
        id: row_int(row, 0)?,
        session_id: row_int(row, 1)?,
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
        session_id: row_int(row, 1)?,
        name: row_text(row, 2)?,
        icon: row_optional_text(row, 3)?,
        position: row_uint(row, 4)?,
        pinned: row.try_get::<Option<bool>, _>(5)?.unwrap_or(false),
        layout_type: row_text(row, 6)?,
        layout_document: parse_json_or_default(&row_text(row, 11).unwrap_or_else(|_| "{}".into())),
        focused_pane_id: row_optional_int(row, 7)?,
        cwd: row_optional_text(row, 12)?,
        created_at: row_text(row, 8)?,
        updated_at: row_text(row, 9)?,
        layout_revision: row.try_get::<i64, _>(10)?,
    })
}

pub(crate) fn pane_meta_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<PaneMeta> {
    let status_str = row_text(row, 7)?;
    let status = status_str.parse().unwrap_or(PaneStatus::Idle);
    let extra_str = row_optional_text(row, 8)?.unwrap_or_default();
    let extra = parse_json_or_default(&extra_str);
    let kind = row_text(row, 2)?;
    let name = row_text(row, 3)?;
    let icon = row_optional_text(row, 4)?;
    let temp_name = row_optional_text(row, 13)?;
    let temp_icon = row_optional_text(row, 14)?;
    Ok(PaneMeta {
        id: row_int(row, 0)?,
        tab_id: row_int(row, 1)?,
        kind: kind.clone(),
        name: name.clone(),
        icon: icon.clone(),
        description: row_optional_text(row, 5)?,
        cwd: row_optional_text(row, 6)?,
        status,
        extra,
        layout_state: parse_json_or_default(&row_text(row, 15)?),
        collection: row_optional_text(row, 9)?,
        collections: Vec::new(),
        pinned: row.try_get::<Option<bool>, _>(10)?.unwrap_or(false),
        created_at: row_text(row, 11)?,
        updated_at: row_text(row, 12)?,
        temp_name: temp_name.clone(),
        temp_icon: temp_icon.clone(),
        resolved_name: resolve_pane_display_name(&name, temp_name.as_deref(), &kind),
        resolved_icon: resolve_pane_display_icon(icon.as_deref(), temp_icon.as_deref()),
    })
}

pub(crate) fn pane_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<Pane> {
    let status_str = row_text(row, 7)?;
    let status = status_str.parse().unwrap_or(PaneStatus::Idle);
    let extra_str = row_text(row, 8)?;
    let extra = parse_json_or_default(&extra_str);
    let kind = row_text(row, 2)?;
    let name = row_text(row, 3)?;
    let icon = row_optional_text(row, 4)?;
    let temp_name = row_optional_text(row, 13)?;
    let temp_icon = row_optional_text(row, 14)?;
    Ok(Pane {
        id: row_int(row, 0)?,
        tab_id: row_int(row, 1)?,
        kind: kind.clone(),
        name: name.clone(),
        icon: icon.clone(),
        description: row_optional_text(row, 5)?,
        cwd: row_optional_text(row, 6)?,
        status,
        extra,
        layout_state: parse_json_or_default(&row_text(row, 15)?),
        collection: row_optional_text(row, 9)?,
        collections: Vec::new(),
        pinned: row.try_get::<Option<bool>, _>(10)?.unwrap_or(false),
        created_at: row_text(row, 11)?,
        updated_at: row_text(row, 12)?,
        temp_name: temp_name.clone(),
        temp_icon: temp_icon.clone(),
        resolved_name: resolve_pane_display_name(&name, temp_name.as_deref(), &kind),
        resolved_icon: resolve_pane_display_icon(icon.as_deref(), temp_icon.as_deref()),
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
        for_user: row.try_get::<Option<String>, _>(7)?,
        read_by: row.try_get::<Option<String>, _>(8)?,
        silent: row.try_get::<Option<bool>, _>(9)?.unwrap_or(false),
        action: row.try_get::<Option<String>, _>(10)?,
        created_at: row_text(row, 11)?,
    })
}
