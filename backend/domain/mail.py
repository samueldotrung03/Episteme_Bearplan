"""Morning email: read one Gmail label once a day and put what it finds in the Inbox.

The network and the model are only used outside database transactions. Email text stays
in memory; what is stored is listed in migration 0033. Nothing here creates, changes or
completes a task: the user does that from the Inbox.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import re
import sqlite3
import threading
from collections.abc import Callable, Iterable
from datetime import UTC, datetime, timedelta
from typing import Any, Literal, get_args

from pydantic import BaseModel

from backend.domain.assistant import AssistantError
from backend.domain.calendar import ApplicationCalendar
from backend.domain.errors import InvalidInput
from backend.domain.inbox import _insert
from backend.domain.job_draft import choose_model
from backend.domain.mail_tasks import Mail, MailTask, UnreadableMail, find_tasks
from backend.storage.db import Database, utc_now

Mailbox = Literal["personal", "berkeley"]
MAILBOXES: tuple[Mailbox, ...] = get_args(Mailbox)
LABEL = "BearPlans"
MORNING_HOUR = 7
LOOK_SECONDS = 60
RETRY_AFTER = timedelta(minutes=15)
MAX_TIMEOUTS = 3
SAME_EMAIL_WITHIN = timedelta(days=1)
KEEP_DETAILS, KEEP_DISMISSED = timedelta(days=120), timedelta(days=30)
SIGN_IN_ENDED = "google_signin_expired"
# The model answered badly for this one email; other emails may be fine.
_BAD_ANSWERS = {"ollama_response", "assistant_route"}

MESSAGES = {
    SIGN_IN_ENDED: "Google ended this sign-in. Sign in again to keep reading this mailbox.",
    "mail_label_missing": f"This mailbox has no label called {LABEL}. In Gmail, open an email and choose Label as, then Create new.",
    "ollama_unavailable": "The AI model on this Mac isn't running. Open Ollama. BearPlans tries again every 15 minutes.",
    "assistant_timeout": "The AI model on this Mac took too long. BearPlans tries again in 15 minutes.",
    "mail_no_model": "There is no suitable AI model on this Mac. In Ollama, install qwen3:8b.",
}


class MailboxState(BaseModel):
    mailbox: Mailbox
    connected: bool
    address: str | None
    needs_sign_in: bool
    sign_in_attempt_id: str | None
    sign_in_error: str | None
    last_success_at: datetime | None
    error: str | None


class MailState(BaseModel):
    setup: Literal["missing", "unusable", "configured"]
    checking: bool
    mailboxes: list[MailboxState]


class _Disconnected(Exception):
    """BearPlans is closing, or the check's sign-in was removed or replaced. Save nothing more."""


class _Stop(Exception):
    """A problem to show the user; the mailbox is tried again later."""

    def __init__(self, code: str, message: str = "") -> None:
        self.code, self.message = code, MESSAGES.get(code, message)


def _key(*parts: str) -> str:
    return hashlib.sha256("\0".join(parts).encode("utf-8", "replace")).hexdigest()


def _keys(mail: Mail) -> tuple[str | None, str]:
    """One-way marks of the Message-ID header, and of the sender, subject and text."""
    subject = re.sub(r"^(?:(?:re|fwd?):\s*)+", "", mail.subject.casefold())
    return _key(mail.header_id) if mail.header_id else None, _key(mail.sender, subject, " ".join(mail.text.casefold().split()))


def _stamp(moment: datetime) -> str:
    return moment.astimezone(UTC).isoformat(timespec="seconds")


class MailService:
    """Checks the connected mailboxes in the background, one at a time."""

    def __init__(self, db: Database, auths: dict[Mailbox, Any], reader: Callable[[Any], Any], provider: Any,
                 unavailable: type[Exception], revoke: Callable[[str], bool],
                 now: Callable[[], datetime] = lambda: datetime.now(UTC)) -> None:
        self._db, self._auths, self._reader, self._provider = db, auths, reader, provider
        self._unavailable, self._revoke, self._now = unavailable, revoke, now
        # Held while a sign-in changes and while a result is saved, never during a request.
        self._connection_lock = threading.Lock()
        self._active: Mailbox | None = None
        self._requested: set[Mailbox] = set()
        self._retry_at: dict[Mailbox, datetime] = {}
        self._wake, self._stop = threading.Event(), threading.Event()
        self._thread: threading.Thread | None = None

    # ---- background

    def start(self) -> None:
        if self._thread is not None:
            return
        self._stop.clear()

        def run() -> None:
            while not self._stop.is_set():
                self._wake.clear()
                try:
                    self.check_due()
                except sqlite3.Error:
                    pass  # Saved data is unavailable for now; every page already says so.
                self._wake.wait(LOOK_SECONDS)

        self._thread = threading.Thread(target=run, daemon=True, name="bearplans-mail")
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._wake.set()
        if self._thread is not None:
            self._thread.join(timeout=5)
            self._thread = None

    def request_check(self, mailboxes: Iterable[Mailbox] = MAILBOXES) -> None:
        self._requested.update(mailboxes)
        self._wake.set()

    def check_due(self) -> None:
        """Check every mailbox that was asked for, or has not been read this morning."""
        for mailbox in MAILBOXES:
            if self._stop.is_set():
                return
            if mailbox not in self._requested and not self._due(mailbox):
                continue
            self._active = mailbox
            self._requested.discard(mailbox)  # Before the check: a new request during it still counts.
            try:
                self._check(mailbox)
            finally:
                self._active = None

    def _due(self, mailbox: Mailbox) -> bool:
        details = self._auths[mailbox].details()
        now = self._now()
        local = ApplicationCalendar.from_environment().localize(now)
        if details is None or local.hour < MORNING_HOUR or now < self._retry_at.get(mailbox, now):
            return False
        with self._db.read() as conn:
            row = conn.execute("SELECT * FROM mail_mailboxes WHERE mailbox = ?", (mailbox,)).fetchone()
        if row is None or row["connection"] != details[1]:
            return True
        return row["checked_day"] != local.date().isoformat() and row["error_code"] != SIGN_IN_ENDED

    # ---- one mailbox

    def _check(self, mailbox: Mailbox) -> None:
        details = self._auths[mailbox].details()
        if details is None:
            return
        started = ApplicationCalendar.from_environment().localize(self._now())
        try:
            self._read(mailbox, details)
        except _Disconnected:
            return
        except _Stop as problem:
            outcome: dict[str, Any] = {"error_code": problem.code, "error_message": problem.message}
            self._retry_at[mailbox] = self._now() + RETRY_AFTER
        else:
            outcome = {"error_code": None, "error_message": None, "last_success_at": utc_now()}
            if started.hour >= MORNING_HOUR:  # A check before seven does not replace the morning one.
                outcome["checked_day"] = started.date().isoformat()
            self._retry_at.pop(mailbox, None)
        try:
            self._save(mailbox, details, lambda conn: self._finish(conn, mailbox, outcome))
        except _Disconnected:
            return

    def _read(self, mailbox: Mailbox, details: tuple[str, str]) -> None:
        reader = self._reader(self._auths[mailbox])
        self._save(mailbox, details, lambda conn: None)  # Links work from the first suggestion.
        label = self._ask(lambda: reader.label_id(LABEL))
        if label is None:
            raise _Stop("mail_label_missing")
        listed = self._ask(lambda: reader.message_ids(label))
        with self._db.read() as conn:
            done = {row[0] for row in conn.execute(
                "SELECT message_id FROM mail_messages WHERE mailbox = ? AND outcome <> 'retry'", (mailbox,))}
        model = None
        for message_id in reversed(listed):  # Oldest first, so the newest ends on top of the Inbox.
            if message_id in done:
                continue
            mail = self._message(reader, message_id, label)
            if mail is None:
                continue
            if self._seen(mailbox, mail):
                self._save(mailbox, details, lambda conn: self._remember(conn, mailbox, mail, "duplicate"))
                continue
            model = model or self._model()
            self._suggest(mailbox, details, mail, model)

    def _message(self, reader: Any, message_id: str, label: str) -> Mail | None:
        try:
            return self._ask(lambda: reader.message(message_id, label))
        except _Stop as problem:
            if problem.code != "google_unexpected":
                raise
            # Too large or malformed. One such email must not hold up the rest.
            return Mail(id=message_id, received=self._now(), subject="", sender="", header_id="", text="")

    def _ask(self, request: Callable[[], Any]) -> Any:
        try:
            return request()
        except self._unavailable as error:
            if error.code == "google_not_connected":
                raise _Disconnected from None
            raise _Stop(error.code, error.message) from None

    def _model(self) -> str:
        async def choose() -> str | None:
            name = choose_model([model["name"] for model in await self._provider.models()])
            if name:
                await self._provider.check_model(name)  # Refuses a cloud model.
            return name
        try:
            name = asyncio.run(choose())
        except AssistantError as error:
            raise _Stop(error.code, error.message) from None
        if name is None:
            raise _Stop("mail_no_model")
        return name

    def _suggest(self, mailbox: Mailbox, details: tuple[str, str], mail: Mail, model: str) -> None:
        day = ApplicationCalendar.from_environment().localize(mail.received).date()
        unread = [MailTask(f"Check this email: {mail.subject[:90] or 'no subject'}", "", None)]
        try:
            if not mail.subject and not mail.text:
                raise UnreadableMail
            tasks, outcome = asyncio.run(find_tasks(self._provider, model, mail, day)), "read"
        except UnreadableMail:
            tasks, outcome = unread, "unread"
        except AssistantError as error:
            if error.code == "assistant_timeout":
                if not self._timed_out(mailbox, details, mail):
                    raise _Stop(error.code) from None
            elif error.code not in _BAD_ANSWERS:
                raise _Stop(error.code, error.message) from None
            tasks, outcome = unread, "unread"

        def save(conn: sqlite3.Connection) -> None:
            self._remember(conn, mailbox, mail, outcome)
            today = ApplicationCalendar.from_environment().localize(self._now()).date()
            for task in tasks:
                item = _insert(conn, task.title, today, now=utc_now())
                conn.execute(
                    "INSERT INTO mail_suggestions (item_id, mailbox, message_id, subject, sender, received_day, quote, due_date)"
                    " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    (item.id, mailbox, mail.id, mail.subject[:200], mail.sender.rpartition("@")[2][:200], day.isoformat(),
                     task.quote, task.due.isoformat() if task.due else None))

        self._save(mailbox, details, save)

    def _timed_out(self, mailbox: Mailbox, details: tuple[str, str], mail: Mail) -> bool:
        """Count a timeout; True when this email has had enough tries."""
        self._save(mailbox, details, lambda conn: self._remember(conn, mailbox, mail, "retry"))
        with self._db.read() as conn:
            return conn.execute("SELECT attempts FROM mail_messages WHERE mailbox = ? AND message_id = ?",
                                (mailbox, mail.id)).fetchone()[0] >= MAX_TIMEOUTS

    # ---- storage

    def _save(self, mailbox: Mailbox, details: tuple[str, str], change: Callable[[sqlite3.Connection], None]) -> None:
        """Save only while the sign-in the check started with is still the current one."""
        with self._connection_lock:
            if self._stop.is_set() or self._auths[mailbox].details() != details:
                raise _Disconnected
            address, connection = details
            with self._db.write() as conn:
                conn.execute(
                    "INSERT INTO mail_mailboxes (mailbox, address, connection) VALUES (?, ?, ?) ON CONFLICT (mailbox) DO UPDATE SET"
                    " error_code = CASE WHEN connection IS excluded.connection THEN error_code END,"
                    " error_message = CASE WHEN connection IS excluded.connection THEN error_message END,"
                    " address = excluded.address, connection = excluded.connection", (mailbox, address, connection))
                change(conn)

    def _seen(self, mailbox: Mailbox, mail: Mail) -> bool:
        """The same email again: one Message-ID, or a separate copy sent to the other mailbox."""
        header, content = _keys(mail)
        near = [_stamp(mail.received - SAME_EMAIL_WITHIN), _stamp(mail.received + SAME_EMAIL_WITHIN)]
        with self._db.read() as conn:
            return conn.execute(
                "SELECT 1 FROM mail_messages WHERE outcome IN ('read', 'unread') AND NOT (mailbox = ? AND message_id = ?) AND (header_key = ?"
                " OR (content_key = ? AND mailbox <> ? AND received_at BETWEEN ? AND ?))",
                (mailbox, mail.id, header, content, mailbox, *near)).fetchone() is not None

    def _remember(self, conn: sqlite3.Connection, mailbox: Mailbox, mail: Mail, outcome: str) -> None:
        conn.execute(
            "INSERT INTO mail_messages (mailbox, message_id, received_at, header_key, content_key, outcome) VALUES (?, ?, ?, ?, ?, ?)"
            " ON CONFLICT (mailbox, message_id) DO UPDATE SET outcome = excluded.outcome, attempts = attempts + 1",
            (mailbox, mail.id, _stamp(mail.received), *_keys(mail), outcome))

    def _finish(self, conn: sqlite3.Connection, mailbox: Mailbox, outcome: dict[str, Any]) -> None:
        columns = ", ".join(f"{name} = ?" for name in outcome)
        conn.execute(f"UPDATE mail_mailboxes SET {columns} WHERE mailbox = ?", (*outcome.values(), mailbox))
        now = self._now()
        old, dismissed = _stamp(now - KEEP_DETAILS), _stamp(now - KEEP_DISMISSED)
        conn.execute("DELETE FROM mail_messages WHERE received_at < ?", (old,))
        conn.execute("DELETE FROM mail_suggestions WHERE received_day < ? OR item_id IN"
                     " (SELECT id FROM inbox_items WHERE status = 'dismissed' AND updated_at < ?)", (old[:10], dismissed))

    # ---- what the app asks for

    def state(self) -> MailState:
        with self._db.read() as conn:
            rows = {row["mailbox"]: row for row in conn.execute("SELECT * FROM mail_mailboxes")}
        boxes, setup = [], "missing"
        for mailbox in MAILBOXES:
            auth = self._auths[mailbox]
            status, details = auth.authorization_status(), auth.details()
            setup = status.setup
            row = rows.get(mailbox)
            current = row if row and details and row["connection"] == details[1] else None
            boxes.append(MailboxState(
                mailbox=mailbox, connected=details is not None, address=details[0] if details else None,
                needs_sign_in=bool(current and current["error_code"] == SIGN_IN_ENDED),
                sign_in_attempt_id=status.attempt_id, sign_in_error=status.sign_in_error,
                last_success_at=row["last_success_at"] if row else None, error=current["error_message"] if current else None))
        return MailState(setup=setup, checking=self._active is not None or bool(self._requested), mailboxes=boxes)

    def connect(self, mailbox: Mailbox) -> tuple[str, str]:
        if self._auths[mailbox].authorization_status().setup != "configured":
            raise InvalidInput("client_file", "Save the Google sign-in file for mail first.")

        def publish_when_idle(publish: Callable[[], bool]) -> None:
            with self._connection_lock:
                saved = publish()
            if saved:
                self.request_check([mailbox])  # Its first check should not wait for tomorrow.

        return self._auths[mailbox].start_sign_in(publish_when_idle)

    def cancel(self, mailbox: Mailbox, attempt_id: str) -> bool:
        return self._auths[mailbox].cancel_sign_in(attempt_id)

    def replace_client(self, stored: dict[str, Any]) -> None:
        """Save the Desktop app file both mailboxes use. A different app signs both out."""
        ended = []
        with self._connection_lock:
            for auth in self._auths.values():
                ended.append(auth.replace_client(stored))
        for token in filter(None, ended):
            self._revoke(token)

    def disconnect(self, mailbox: Mailbox, *, delete: bool) -> bool | None:
        """Forget the sign-in, then ask Google to cancel it. None when there was none."""
        with self._connection_lock:
            token = self._auths[mailbox].disconnect_local()
            self._requested.discard(mailbox)
            with self._db.write() as conn:
                conn.execute("DELETE FROM mail_mailboxes WHERE mailbox = ?", (mailbox,))
                if delete:
                    self._delete(conn, mailbox)
        return self._revoke(token) if token else None

    def _delete(self, conn: sqlite3.Connection, mailbox: Mailbox) -> None:
        """Remove the mailbox's email details, and suggestions the user has not used or reworded."""
        unused = [row[0] for row in conn.execute(
            "SELECT i.id FROM inbox_items i JOIN mail_suggestions s ON s.item_id = i.id WHERE s.mailbox = ? AND i.task_id IS NULL"
            " AND i.profile IS NULL AND i.text = i.original AND i.status IN ('open','deferred','parked','dismissed')", (mailbox,))]
        ids = json.dumps(unused)
        # Receipts repeat the item's text. A late retry then finds no item, and changes nothing.
        conn.execute("DELETE FROM inbox_operations WHERE json_extract(receipt, '$.item.id') IN (SELECT value FROM json_each(?))", (ids,))
        conn.execute("DELETE FROM mail_suggestions WHERE mailbox = ?", (mailbox,))
        conn.execute("DELETE FROM inbox_items WHERE id IN (SELECT value FROM json_each(?))", (ids,))
        conn.execute("DELETE FROM mail_messages WHERE mailbox = ?", (mailbox,))
