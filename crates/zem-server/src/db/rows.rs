use anyhow::Result;
use zem_common::types::Tab;
use zem_common::{Variable, Pane, PaneStatus, Task, Workspace};

use crate::util::json::parse_json_or_default;
use crate::util::row::{row_int, row_optional_int, row_optional_text, row_text, row_uint};

use super::{Environment, Notification, User};

pub(crate) fn user_from_row(row: turso::Row) -> Result<User> {
    Ok(User {
        uuid: row_text(&row, 0)?,
        username: row_text(&row, 1)?,
        focused_workspace_id: row_optional_int(&row, 2)?,
        focused_tab_id: row_optional_int(&row, 3)?,
        focused_pane_id: row_optional_int(&row, 4)?,
    })
}

pub(crate) fn workspace_from_row(row: turso::Row) -> Result<Workspace> {
    Ok(Workspace {
        id: row_int(&row, 0)?,
        name: row_text(&row, 1)?,
        cwd: row_optional_text(&row, 2)?,
        icon: row_optional_text(&row, 3)?,
        position: row_uint(&row, 4)?,
        pinned: row.get_value(5)?.as_integer().map(|v| *v != 0).unwrap_or(false),
        active_environment_id: row_optional_int(&row, 8)?,
        created_at: row_text(&row, 6)?,
        updated_at: row_text(&row, 7)?,
    })
}

pub(crate) fn environment_from_row(row: turso::Row) -> Result<Environment> {
    Ok(Environment {
        id: row_int(&row, 0)?,
        workspace_id: row_int(&row, 1)?,
        name: row_text(&row, 2)?,
        created_at: row_text(&row, 3)?,
        updated_at: row_text(&row, 4)?,
    })
}

pub(crate) fn variable_from_row(row: turso::Row) -> Result<Variable> {
    Ok(Variable {
        key: row_text(&row, 0)?,
        value: row_text(&row, 1)?,
        environment: row_text(&row, 2)?,
        created_at: row_text(&row, 3)?,
        updated_at: row_text(&row, 4)?,
    })
}

pub(crate) fn task_from_row(row: turso::Row) -> Result<Task> {
    let depends_str = row_text(&row, 3)?;
    let depends: Vec<String> = serde_json::from_str(&depends_str).unwrap_or_default();
    Ok(Task {
        name: row_text(&row, 0)?,
        command: row_text(&row, 1)?,
        description: row_text(&row, 2)?,
        depends,
    })
}

pub(crate) fn tab_from_row(row: turso::Row) -> Result<Tab> {
    Ok(Tab {
        id: row_int(&row, 0)?,
        workspace_id: row_int(&row, 1)?,
        name: row_text(&row, 2)?,
        icon: row_optional_text(&row, 3)?,
        position: row_uint(&row, 4)?,
        pinned: row.get_value(5)?.as_integer().map(|v| *v != 0).unwrap_or(false),
        created_at: row_text(&row, 6)?,
        updated_at: row_text(&row, 7)?,
    })
}

pub(crate) fn pane_from_row(row: turso::Row) -> Result<Pane> {
    let status_str = row_text(&row, 7)?;
    let status = match status_str.as_str() {
        "running" => PaneStatus::Running,
        "error" => PaneStatus::Error,
        "success" => PaneStatus::Success,
        _ => PaneStatus::Idle,
    };
    let extra_str = row_text(&row, 13)?;
    let extra = parse_json_or_default(&extra_str);
    Ok(Pane {
        id: row_int(&row, 0)?,
        tab_id: row_int(&row, 1)?,
        kind: row_text(&row, 2)?,
        name: row_text(&row, 3)?,
        icon: row_optional_text(&row, 4)?,
        description: row_optional_text(&row, 5)?,
        cwd: row_optional_text(&row, 6)?,
        status,
        width: row.get_value(8)?.as_real().copied().or_else(|| {
            row.get_value(8)
                .ok()
                .and_then(|v| v.as_integer().map(|i| *i as f64))
        }),
        height: row.get_value(9)?.as_real().copied().or_else(|| {
            row.get_value(9)
                .ok()
                .and_then(|v| v.as_integer().map(|i| *i as f64))
        }),
        position: row_uint(&row, 10)?,
        column_idx: row_uint(&row, 11)?,
        row_idx: row_uint(&row, 12)?,
        extra,
        collection: row_optional_text(&row, 14)?,
        created_at: row_text(&row, 15)?,
        updated_at: row_text(&row, 16)?,
    })
}

pub(crate) fn notification_from_row(row: turso::Row) -> Result<Notification> {
    Ok(Notification {
        id: row_int(&row, 0)?,
        title: row_text(&row, 1)?,
        body: row_text(&row, 2)?,
        level: row_text(&row, 3)?,
        source: row_text(&row, 4)?,
        scope_type: row_text(&row, 5)?,
        scope_id: row_optional_int(&row, 6)?,
        read: row
            .get_value(7)?
            .as_integer()
            .map(|v| *v != 0)
            .unwrap_or(false),
        created_at: row_text(&row, 8)?,
    })
}
