CREATE TABLE intake_accounts (
 id TEXT PRIMARY KEY, provider TEXT NOT NULL, account_key TEXT NOT NULL,
 scopes TEXT NOT NULL, term_start TEXT, term_end TEXT,
 revision INTEGER NOT NULL CHECK(revision > 0), revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0,1)),
 cursor TEXT, last_success TEXT, failure TEXT,
 UNIQUE(provider, account_key)
);
CREATE TABLE intake_evidence (
 id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES intake_accounts(id),
 remote_id TEXT NOT NULL, scope TEXT NOT NULL, kind TEXT NOT NULL,
 title TEXT NOT NULL, excerpt TEXT NOT NULL, link TEXT,
 source_version INTEGER NOT NULL CHECK(source_version > 0), revision INTEGER NOT NULL CHECK(revision > 0),
 posted_date TEXT NOT NULL, start TEXT, end TEXT, all_day INTEGER NOT NULL DEFAULT 0 CHECK(all_day IN (0,1)),
 cancelled INTEGER NOT NULL DEFAULT 0 CHECK(cancelled IN (0,1)),
 triage TEXT NOT NULL DEFAULT 'review', linked_id TEXT,
 UNIQUE(account_id, scope, remote_id)
);
CREATE TABLE intake_operations (
 operation_id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES intake_accounts(id),
 request TEXT NOT NULL, result TEXT NOT NULL
);
CREATE INDEX intake_evidence_account ON intake_evidence(account_id);
