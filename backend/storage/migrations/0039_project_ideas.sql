-- Loose ideas jotted in a project's Mindmap. An idea is not a task: it becomes one, and its
-- row goes, once it has a place, a deadline and an estimate.
CREATE TABLE project_ideas (
    id               TEXT PRIMARY KEY NOT NULL CHECK (length(id) = 36),
    project_id       TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title            TEXT NOT NULL CHECK (length(trim(title)) > 0 AND length(title) <= 200),
    -- Where it goes: 1 is a main task, a parent_id is a subtask of that task, neither is undecided.
    top_level        INTEGER NOT NULL DEFAULT 0 CHECK (top_level IN (0, 1)),
    parent_id        TEXT REFERENCES tasks(id) ON DELETE SET NULL,
    deadline         TEXT CHECK (deadline IS NULL OR deadline GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    estimate_minutes INTEGER CHECK (estimate_minutes IS NULL OR (estimate_minutes >= 1 AND estimate_minutes <= 10080)),
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL,
    CHECK (top_level = 0 OR parent_id IS NULL)
);
CREATE INDEX project_ideas_project_idx ON project_ideas(project_id);
