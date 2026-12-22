CREATE TABLE inbox_items (
    id TEXT PRIMARY KEY NOT NULL,
    parent_id TEXT REFERENCES inbox_items(id),
    original TEXT NOT NULL,
    text TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('open','deferred','parked','dismissed','linked','split','opportunity')),
    until_date TEXT,
    task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
    evidence_id TEXT UNIQUE,
    evidence_revision INTEGER,
    profile TEXT,
    revision INTEGER NOT NULL CHECK (revision > 0),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK ((evidence_id IS NULL) = (evidence_revision IS NULL))
);
CREATE INDEX inbox_task_idx ON inbox_items(task_id);
CREATE TABLE task_resume (
    task_id TEXT PRIMARY KEY NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    next_step TEXT NOT NULL,
    materials TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision > 0)
);
CREATE TABLE inbox_operations (
    operation_id TEXT PRIMARY KEY NOT NULL,
    fingerprint TEXT NOT NULL,
    receipt TEXT NOT NULL,
    created_at TEXT NOT NULL
);
