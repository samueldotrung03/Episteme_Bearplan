CREATE TABLE study_cards (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(id) = 36),
    front TEXT NOT NULL CHECK (length(front) BETWEEN 1 AND 1000),
    back TEXT NOT NULL CHECK (length(back) BETWEEN 1 AND 4000),
    due_at TEXT NOT NULL,
    archived INTEGER NOT NULL CHECK (archived IN (0, 1)),
    revision INTEGER NOT NULL CHECK (revision >= 1),
    fsrs_state_json TEXT NOT NULL CHECK (json_valid(fsrs_state_json)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX study_cards_due ON study_cards (archived, due_at, created_at, id);

-- A lost response can be retried exactly even after a restart or a later edit.
CREATE TABLE study_operations (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(id) = 36),
    kind TEXT NOT NULL CHECK (kind IN ('create', 'edit', 'review')),
    card_id TEXT NOT NULL REFERENCES study_cards(id),
    fingerprint TEXT NOT NULL CHECK (length(fingerprint) = 64),
    response_json TEXT NOT NULL CHECK (json_valid(response_json)),
    created_at TEXT NOT NULL
);

CREATE TABLE study_reviews (
    id TEXT PRIMARY KEY NOT NULL REFERENCES study_operations(id),
    card_id TEXT NOT NULL REFERENCES study_cards(id),
    rating TEXT NOT NULL CHECK (rating IN ('again', 'hard', 'good', 'easy')),
    reviewed_at TEXT NOT NULL,
    previous_due_at TEXT NOT NULL,
    next_due_at TEXT NOT NULL CHECK (next_due_at > reviewed_at),
    predicted_recall REAL CHECK (predicted_recall IS NULL OR predicted_recall BETWEEN 0 AND 1),
    review_log_json TEXT NOT NULL CHECK (json_valid(review_log_json)),
    scheduler_version TEXT NOT NULL
);
CREATE INDEX study_reviews_by_card ON study_reviews (card_id, reviewed_at, id);

CREATE TRIGGER study_reviews_no_update BEFORE UPDATE ON study_reviews
BEGIN
    SELECT RAISE(ABORT, 'Study review history is append-only.');
END;
CREATE TRIGGER study_reviews_no_delete BEFORE DELETE ON study_reviews
BEGIN
    SELECT RAISE(ABORT, 'Study review history is append-only.');
END;
