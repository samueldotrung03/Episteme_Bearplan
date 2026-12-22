CREATE TABLE academic_courses (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    created_at TEXT NOT NULL
);

CREATE TABLE academic_sources (
    id TEXT PRIMARY KEY NOT NULL,
    course_id TEXT NOT NULL REFERENCES academic_courses(id),
    reference TEXT NOT NULL,
    version TEXT NOT NULL,
    pages_json TEXT NOT NULL CHECK (json_valid(pages_json)),
    created_at TEXT NOT NULL,
    UNIQUE (course_id, reference, version)
);

CREATE TABLE academic_proposals (
    id TEXT PRIMARY KEY NOT NULL,
    course_id TEXT NOT NULL REFERENCES academic_courses(id),
    fact_key TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('class', 'assessment', 'grading', 'reading', 'office_hours', 'cutoff')),
    value_json TEXT NOT NULL CHECK (json_valid(value_json)),
    refs_json TEXT NOT NULL CHECK (json_valid(refs_json)),
    status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'dismissed')),
    created_at TEXT NOT NULL,
    UNIQUE (course_id, fact_key, kind, value_json, refs_json)
);

-- The one accepted proposal currently standing for each course fact.
CREATE TABLE academic_facts (
    course_id TEXT NOT NULL REFERENCES academic_courses(id),
    fact_key TEXT NOT NULL,
    proposal_id TEXT NOT NULL REFERENCES academic_proposals(id),
    PRIMARY KEY (course_id, fact_key)
);

CREATE TABLE academic_questions (
    id TEXT PRIMARY KEY NOT NULL,
    course_id TEXT NOT NULL REFERENCES academic_courses(id),
    topic TEXT NOT NULL,
    prompt TEXT NOT NULL,
    answer TEXT NOT NULL,
    refs_json TEXT NOT NULL CHECK (json_valid(refs_json)),
    status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'dismissed')),
    revision INTEGER NOT NULL CHECK (revision >= 1),
    created_at TEXT NOT NULL,
    UNIQUE (course_id, topic, prompt, answer, refs_json)
);

CREATE TABLE academic_attempts (
    id TEXT PRIMARY KEY NOT NULL,
    question_id TEXT NOT NULL REFERENCES academic_questions(id),
    response TEXT NOT NULL,
    correct INTEGER NOT NULL CHECK (correct IN (0, 1)),
    reflection TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX academic_attempts_by_question ON academic_attempts (question_id);

-- A lost response can be retried exactly even after a restart or a later review.
CREATE TABLE academic_operations (
    id TEXT PRIMARY KEY NOT NULL,
    fingerprint TEXT NOT NULL CHECK (length(fingerprint) = 64),
    response_json TEXT NOT NULL CHECK (json_valid(response_json)),
    created_at TEXT NOT NULL
);

CREATE TRIGGER academic_attempts_no_update BEFORE UPDATE ON academic_attempts
BEGIN
    SELECT RAISE(ABORT, 'Practice attempts are append-only.');
END;
CREATE TRIGGER academic_attempts_no_delete BEFORE DELETE ON academic_attempts
BEGIN
    SELECT RAISE(ABORT, 'Practice attempts are append-only.');
END;
CREATE TRIGGER academic_sources_no_update BEFORE UPDATE ON academic_sources
BEGIN
    SELECT RAISE(ABORT, 'Course sources are immutable.');
END;
CREATE TRIGGER academic_sources_no_delete BEFORE DELETE ON academic_sources
BEGIN
    SELECT RAISE(ABORT, 'Course sources are immutable.');
END;
