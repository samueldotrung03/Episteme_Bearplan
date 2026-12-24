-- Lists of tasks sent by ChatGPT or Claude, waiting for the user's review (user approval 2026-12-23).
-- A list becomes a project and tasks only through the user's Add; receipts make each press replayable.
CREATE TABLE ai_proposals (
    id           TEXT PRIMARY KEY NOT NULL CHECK (length(id) = 36),
    client       TEXT NOT NULL CHECK (length(client) BETWEEN 1 AND 60),
    project_name TEXT CHECK (project_name IS NULL OR length(project_name) BETWEEN 1 AND 100),
    tasks_json   TEXT NOT NULL CHECK (json_valid(tasks_json)),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    status       TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'added', 'dismissed', 'undone')),
    undo_json    TEXT CHECK (undo_json IS NULL OR json_valid(undo_json)),
    created_at   TEXT NOT NULL,
    decided_at   TEXT
);
CREATE INDEX ai_proposals_status ON ai_proposals (status, created_at);
CREATE UNIQUE INDEX ai_proposals_one_waiting ON ai_proposals (content_hash) WHERE status = 'waiting';
CREATE TABLE ai_proposal_operations (
    operation_id TEXT PRIMARY KEY NOT NULL CHECK (length(operation_id) = 36),
    proposal_id  TEXT NOT NULL REFERENCES ai_proposals(id),
    kind         TEXT NOT NULL CHECK (kind IN ('add', 'dismiss', 'undo')),
    fingerprint  TEXT NOT NULL,
    result_json  TEXT NOT NULL CHECK (json_valid(result_json)),
    created_at   TEXT NOT NULL
);
