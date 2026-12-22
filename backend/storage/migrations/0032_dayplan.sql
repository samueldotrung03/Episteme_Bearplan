-- Internal day plans. Blocks are clock times BearPlans keeps to itself; they are
-- never written to placement_times (which sync to Google) or any provider record.
CREATE TABLE dayplan_preferences (
    id        INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
    revision  INTEGER NOT NULL CHECK (revision >= 1),
    body_json TEXT NOT NULL CHECK (json_valid(body_json))
);
INSERT INTO dayplan_preferences (id, revision, body_json)
VALUES (1, 1, '{"budgets":{},"parked":[],"protected":{},"quiet_mode":false,"semester_mode":false,"snoozed":{}}');

-- Wall-clock minutes on the placement's own day. Removed with the placement. A cleared
-- block keeps its row without times, so its revision is never used again.
CREATE TABLE dayplan_blocks (
    placement_id TEXT PRIMARY KEY NOT NULL REFERENCES planned_items(id) ON DELETE CASCADE,
    start_minute INTEGER CHECK (start_minute >= 0),
    end_minute   INTEGER CHECK (end_minute <= 1440 AND end_minute > start_minute),
    locked       INTEGER NOT NULL DEFAULT 0 CHECK (locked IN (0, 1)),
    revision     INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
    CHECK ((start_minute IS NULL) = (end_minute IS NULL)),
    CHECK (locked = 0 OR start_minute IS NOT NULL)
);

-- Receipts. changes_json holds only the placements that operation changed, before
-- and after. The UNIQUE column lets an applied plan be reversed at most once.
CREATE TABLE dayplan_operations (
    operation_id TEXT PRIMARY KEY NOT NULL CHECK (length(operation_id) = 36),
    action       TEXT NOT NULL CHECK (action IN ('apply', 'reverse')),
    reverses     TEXT UNIQUE REFERENCES dayplan_operations(operation_id),
    request_json TEXT NOT NULL CHECK (json_valid(request_json)),
    result_json  TEXT NOT NULL CHECK (json_valid(result_json)),
    changes_json TEXT NOT NULL CHECK (json_valid(changes_json)),
    created_at   TEXT NOT NULL,
    CHECK ((action = 'reverse') = (reverses IS NOT NULL))
);
CREATE TRIGGER dayplan_operations_no_update BEFORE UPDATE ON dayplan_operations
BEGIN SELECT RAISE(ABORT, 'Day plan receipts are read-only.'); END;
CREATE TRIGGER dayplan_operations_no_delete BEFORE DELETE ON dayplan_operations
BEGIN SELECT RAISE(ABORT, 'Day plan receipts are read-only.'); END;

CREATE TABLE dayplan_baselines (
    week       TEXT PRIMARY KEY NOT NULL,
    facts_json TEXT NOT NULL CHECK (json_valid(facts_json)),
    created_at TEXT NOT NULL
);
CREATE TRIGGER dayplan_baselines_no_update BEFORE UPDATE ON dayplan_baselines
BEGIN SELECT RAISE(ABORT, 'Weekly baselines are read-only.'); END;
CREATE TRIGGER dayplan_baselines_no_delete BEFORE DELETE ON dayplan_baselines
BEGIN SELECT RAISE(ABORT, 'Weekly baselines are read-only.'); END;
