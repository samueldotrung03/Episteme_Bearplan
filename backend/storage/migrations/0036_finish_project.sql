-- Finish a whole project (user approval 2026-12-24). project_finish_tasks records which tasks a
-- finish ticked, and the completion time each got, so reopening unticks exactly those.
ALTER TABLE projects ADD COLUMN completed_at TEXT;
CREATE TABLE project_finish_tasks (
    task_id      TEXT PRIMARY KEY NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    project_id   TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    completed_at TEXT NOT NULL
);
CREATE INDEX project_finish_tasks_project ON project_finish_tasks (project_id);

-- Allow the assistant to create, finish and reopen a project. As in 0034, SQLite cannot alter a
-- CHECK, so the receipt tables are rebuilt with every existing row unchanged.
CREATE TABLE assistant_action_undos_copy AS SELECT * FROM assistant_action_undos;
DROP TABLE assistant_action_undos;

CREATE TABLE assistant_actions_new (
    operation_id TEXT PRIMARY KEY NOT NULL CHECK (length(operation_id) = 36),
    kind TEXT NOT NULL CHECK (kind IN ('create_task', 'update_task', 'assign_task_date', 'complete_task',
                                       'start_timer', 'pause_timer', 'finish_timer', 'carry_over_week',
                                       'resume_timer', 'remove_from_day', 'set_start_time', 'change_list',
                                       'create_project', 'finish_project', 'reopen_project')),
    fingerprint TEXT NOT NULL,
    request_json TEXT NOT NULL CHECK (json_valid(request_json)),
    undo_json TEXT CHECK (undo_json IS NULL OR json_valid(undo_json)),
    result_json TEXT NOT NULL CHECK (json_valid(result_json)),
    created_at TEXT NOT NULL
);
INSERT INTO assistant_actions_new (operation_id, kind, fingerprint, request_json, undo_json, result_json, created_at)
    SELECT operation_id, kind, fingerprint, request_json, undo_json, result_json, created_at FROM assistant_actions;
DROP TABLE assistant_actions;
ALTER TABLE assistant_actions_new RENAME TO assistant_actions;

CREATE TABLE assistant_action_undos (
    operation_id TEXT PRIMARY KEY NOT NULL CHECK (length(operation_id) = 36),
    action_operation_id TEXT UNIQUE NOT NULL REFERENCES assistant_actions(operation_id),
    result_json TEXT NOT NULL CHECK (json_valid(result_json)),
    created_at TEXT NOT NULL
);
INSERT INTO assistant_action_undos (operation_id, action_operation_id, result_json, created_at)
    SELECT operation_id, action_operation_id, result_json, created_at FROM assistant_action_undos_copy;
DROP TABLE assistant_action_undos_copy;

CREATE TRIGGER assistant_action_no_update BEFORE UPDATE ON assistant_actions
BEGIN SELECT RAISE(ABORT, 'Assistant action receipts are immutable'); END;
CREATE TRIGGER assistant_action_no_delete BEFORE DELETE ON assistant_actions
BEGIN SELECT RAISE(ABORT, 'Assistant action receipts are immutable'); END;
CREATE TRIGGER assistant_undo_no_update BEFORE UPDATE ON assistant_action_undos
BEGIN SELECT RAISE(ABORT, 'Assistant Undo receipts are immutable'); END;
CREATE TRIGGER assistant_undo_no_delete BEFORE DELETE ON assistant_action_undos
BEGIN SELECT RAISE(ABORT, 'Assistant Undo receipts are immutable'); END;
