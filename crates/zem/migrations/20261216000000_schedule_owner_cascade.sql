-- A scheduled task names the identity its runs execute as (`schedule_user_id`).
-- Removing that user left the schedule pointing at an account that no longer
-- exists, and the scheduler kept running the script with the removed user's
-- authority.
--
-- The column cannot take a foreign key without rebuilding `tasks`, so the
-- invariant is enforced with a trigger instead: deleting a user clears the
-- schedules that ran as them. The scheduler treats an empty owner as "no
-- authority left" and disables the schedule rather than running it.

CREATE TRIGGER IF NOT EXISTS tasks_clear_schedule_user_on_user_delete
AFTER DELETE ON users FOR EACH ROW
BEGIN
    UPDATE tasks SET schedule_user_id = '' WHERE schedule_user_id = OLD.uuid;
END;
