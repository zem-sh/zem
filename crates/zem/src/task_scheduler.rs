use std::{sync::Arc, time::Duration};

use chrono::{DateTime, Utc};

use crate::{api::AppContext, TaskSchedule};

/// How many intervals an overdue schedule may catch up in one pass.
///
/// The catch-up loop advances `next_run_at` by the interval until it is in the
/// future. A caller-supplied `next_run_at` far in the past made that loop spin
/// without yielding, and this task is the only thing driving every schedule, so
/// one bad row stalled all of them. Past the bound the schedule simply restarts
/// from now.
const MAX_CATCH_UP_STEPS: u32 = 1_000;

pub async fn run(ctx: Arc<AppContext>) {
    let mut tick = tokio::time::interval(Duration::from_secs(10));
    loop {
        tick.tick().await;
        let tasks = match ctx.db.list_scheduled_tasks().await {
            Ok(tasks) => tasks,
            Err(error) => {
                tracing::error!("failed to load scheduled tasks: {error:#}");
                continue;
            }
        };
        let now = Utc::now();
        for task in tasks {
            // A schedule carries the authority of the user it was created by.
            // When that account is gone — removed, or detached by denying its
            // tailnet login — the run must not happen at all: the identity it
            // would execute as no longer exists to authorise it.
            let owner_exists = !task.schedule_user_id.is_empty()
                && ctx
                    .db
                    .get_user(&task.schedule_user_id)
                    .await
                    .ok()
                    .flatten()
                    .is_some();
            if !owner_exists {
                tracing::warn!(
                    task = %task.name,
                    "scheduled task disabled: the user it runs as no longer exists"
                );
                let _ = ctx
                    .db
                    .replace_task_schedule(&task, &TaskSchedule::Manual)
                    .await;
                continue;
            }

            let due = match &task.schedule {
                TaskSchedule::Manual => None,
                TaskSchedule::Once { run_at } => parse(run_at),
                TaskSchedule::Interval { next_run_at, .. } => parse(next_run_at),
            };
            if !due.is_some_and(|at| at <= now) {
                continue;
            }

            let next = match &task.schedule {
                TaskSchedule::Once { .. } => TaskSchedule::Manual,
                TaskSchedule::Interval {
                    every_seconds,
                    next_run_at,
                } => {
                    let interval =
                        chrono::Duration::seconds((*every_seconds).min(i64::MAX as u64) as i64);
                    let mut next = parse(next_run_at).unwrap_or(now) + interval;
                    let mut steps = 0;
                    while next <= now && steps < MAX_CATCH_UP_STEPS {
                        next += interval;
                        steps += 1;
                    }
                    if next <= now {
                        next = now + interval;
                    }
                    TaskSchedule::Interval {
                        every_seconds: *every_seconds,
                        next_run_at: next.to_rfc3339(),
                    }
                }
                TaskSchedule::Manual => continue,
            };
            let permit = match ctx.task_semaphore.clone().try_acquire_owned() {
                Ok(permit) => permit,
                Err(_) => {
                    tracing::warn!(task = %task.name, "scheduled task skipped: concurrency limit reached");
                    continue;
                }
            };
            if !ctx
                .db
                .replace_task_schedule(&task, &next)
                .await
                .unwrap_or(false)
            {
                drop(permit);
                continue;
            }
            let runner = ctx.task_runner.clone();
            let db = ctx.db.clone();
            let (tx, mut rx) = tokio::sync::mpsc::channel(256);
            tokio::spawn(async move {
                let _permit = permit;
                tokio::spawn(async move { while rx.recv().await.is_some() {} });
                if let Err(error) = runner
                    .run_task(&db, task.session_id, &task.name, &task.schedule_user_id, tx)
                    .await
                {
                    tracing::error!(task = %task.name, "scheduled task failed: {error:#}");
                }
            });
        }
    }
}

fn parse(value: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value)
        .ok()
        .map(|date| date.with_timezone(&Utc))
}
