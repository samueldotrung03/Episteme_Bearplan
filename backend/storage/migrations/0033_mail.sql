CREATE TABLE mail_mailboxes (
 mailbox TEXT PRIMARY KEY NOT NULL CHECK(mailbox IN ('personal','berkeley')),
 address TEXT, connection TEXT, checked_day TEXT, last_success_at TEXT,
 error_code TEXT, error_message TEXT
);
CREATE TABLE mail_messages (
 mailbox TEXT NOT NULL CHECK(mailbox IN ('personal','berkeley')), message_id TEXT NOT NULL,
 received_at TEXT NOT NULL, header_key TEXT, content_key TEXT NOT NULL,
 outcome TEXT NOT NULL CHECK(outcome IN ('read','duplicate','unread','retry')),
 attempts INTEGER NOT NULL DEFAULT 1 CHECK(attempts > 0),
 PRIMARY KEY(mailbox, message_id)
);
CREATE INDEX mail_header_idx ON mail_messages(header_key);
CREATE INDEX mail_content_idx ON mail_messages(content_key);
CREATE TABLE mail_suggestions (
 item_id TEXT PRIMARY KEY NOT NULL REFERENCES inbox_items(id) ON DELETE CASCADE,
 mailbox TEXT NOT NULL CHECK(mailbox IN ('personal','berkeley')), message_id TEXT NOT NULL,
 subject TEXT NOT NULL, sender TEXT NOT NULL, received_day TEXT NOT NULL,
 quote TEXT NOT NULL, due_date TEXT
);
