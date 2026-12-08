-- Job-application helper: one applicant profile and reusable written answers.
-- Tasks, plans, timers and closed weeks are not referenced and are not changed.
-- The extension pairing token is not stored here; it lives in the secrets folder.

CREATE TABLE applicant_profile (
    id                    INTEGER PRIMARY KEY CHECK (id = 1),
    revision              INTEGER NOT NULL CHECK (revision >= 1),
    full_name             TEXT NOT NULL DEFAULT '',
    preferred_name        TEXT NOT NULL DEFAULT '',
    first_name            TEXT NOT NULL DEFAULT '',
    last_name             TEXT NOT NULL DEFAULT '',
    pronouns              TEXT NOT NULL DEFAULT '',
    email                 TEXT NOT NULL DEFAULT '',
    phone                 TEXT NOT NULL DEFAULT '',
    address_line          TEXT NOT NULL DEFAULT '',
    city                  TEXT NOT NULL DEFAULT '',
    region                TEXT NOT NULL DEFAULT '',
    postal_code           TEXT NOT NULL DEFAULT '',
    country               TEXT NOT NULL DEFAULT '',
    linkedin_url          TEXT NOT NULL DEFAULT '',
    github_url            TEXT NOT NULL DEFAULT '',
    portfolio_url         TEXT NOT NULL DEFAULT '',
    other_urls            TEXT NOT NULL DEFAULT '[]',
    work_authorization    TEXT NOT NULL DEFAULT '',
    requires_sponsorship  INTEGER CHECK (requires_sponsorship IS NULL OR requires_sponsorship IN (0, 1)),
    willing_to_relocate   INTEGER CHECK (willing_to_relocate IS NULL OR willing_to_relocate IN (0, 1)),
    earliest_start_date   TEXT NOT NULL DEFAULT '' CHECK (
        earliest_start_date = '' OR (
            length(earliest_start_date) = 10
            AND earliest_start_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
        )
    ),
    education             TEXT NOT NULL DEFAULT '[]',
    experience            TEXT NOT NULL DEFAULT '[]',
    skills                TEXT NOT NULL DEFAULT '[]',
    resume_text           TEXT NOT NULL DEFAULT '' CHECK (length(resume_text) <= 50000),
    updated_at            TEXT
);

CREATE TABLE saved_answers (
    id         TEXT PRIMARY KEY NOT NULL,
    question   TEXT NOT NULL CHECK (length(question) BETWEEN 1 AND 1000),
    answer     TEXT NOT NULL CHECK (length(answer) BETWEEN 1 AND 10000),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX saved_answers_updated ON saved_answers(updated_at);
