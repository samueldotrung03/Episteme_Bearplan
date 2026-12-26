-- What the Mac app may notify about, and what it has already been handed.
CREATE TABLE notification_preferences (
    id              INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
    morning_summary INTEGER NOT NULL DEFAULT 1 CHECK (morning_summary IN (0, 1)),
    due_reminders   TEXT NOT NULL DEFAULT 'both' CHECK (due_reminders IN ('off', 'same_day', 'day_before', 'both')),
    revision        INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
    updated_at      TEXT NOT NULL
);
INSERT INTO notification_preferences (id, updated_at) VALUES (1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

-- One row per notification handed out. The key is the local date for 'morning' and
-- '<task id>:<deadline>' for due reminders, so a changed deadline is a new reminder.
CREATE TABLE notifications_sent (
    kind    TEXT NOT NULL CHECK (kind IN ('morning', 'due_same_day', 'due_day_before')),
    key     TEXT NOT NULL,
    sent_at TEXT NOT NULL,
    PRIMARY KEY (kind, key)
);
