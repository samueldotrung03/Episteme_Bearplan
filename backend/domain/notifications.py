"""What the Mac should be told now: a morning summary and reminders of due dates.

Each notification is claimed in notifications_sent in the same transaction that
builds it, so it is handed out once, whatever asks, however often, and across restarts.
"""

from __future__ import annotations

import sqlite3
from datetime import UTC, date, datetime, time, timedelta
from typing import Literal

from pydantic import BaseModel, ConfigDict

from backend.domain.calendar import ApplicationCalendar
from backend.domain.errors import InvalidInput
from backend.domain.planning import _day_order
from backend.domain.tasks import Task, _list_tasks
from backend.storage.db import Database, utc_now

MORNING_STARTS = time(5, 0)  # Local time; nothing is handed out earlier in the day.
KEEP_CLAIMS = timedelta(days=60)
TITLE_LIMIT = 120
MOST_SEPARATE = 3  # More new reminders of one kind than this become a single notification.

DueReminders = Literal["off", "same_day", "day_before", "both"]
Kind = Literal["morning", "due_same_day", "due_day_before"]
_DUE_CHOICES = ("off", "same_day", "day_before", "both")


class NotificationPreferences(BaseModel):
    model_config = ConfigDict(frozen=True)

    morning_summary: bool
    due_reminders: DueReminders
    revision: int


class Notification(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str
    kind: Kind
    title: str
    body: str
    task_ids: list[str]
    open: Literal["today", "projects"]


class NotificationConflict(InvalidInput):
    """The preferences were saved from a newer revision than this change started with."""


def _now() -> datetime:
    return datetime.now(UTC)


# --------------------------------------------------------------------------- preferences


def _preferences(conn: sqlite3.Connection) -> NotificationPreferences:
    row = conn.execute(
        "SELECT morning_summary, due_reminders, revision FROM notification_preferences WHERE id = 1"
    ).fetchone()
    return NotificationPreferences(**dict(row))


def get_preferences(db: Database) -> NotificationPreferences:
    with db.read() as conn:
        return _preferences(conn)


def set_preferences(
    db: Database, *, morning_summary: bool | None = None, due_reminders: str | None = None, revision: int,
) -> NotificationPreferences:
    """Change the choices given and keep the rest."""
    if morning_summary is None and due_reminders is None:
        raise InvalidInput("preferences", "Choose at least one notification setting to change.")
    if morning_summary is not None and not isinstance(morning_summary, bool):
        raise InvalidInput("morning_summary", "The morning summary is either on or off.")
    if due_reminders is not None and due_reminders not in _DUE_CHOICES:
        raise InvalidInput("due_reminders", "Choose off, same_day, day_before or both.")
    with db.write() as conn:
        saved = _preferences(conn)
        if saved.revision != revision:
            raise NotificationConflict(
                "revision", "Notification settings changed. Reload them and try again; nothing was saved.")
        conn.execute(
            "UPDATE notification_preferences SET morning_summary = ?, due_reminders = ?,"
            " revision = revision + 1, updated_at = ? WHERE id = 1",
            (saved.morning_summary if morning_summary is None else morning_summary,
             saved.due_reminders if due_reminders is None else due_reminders, utc_now()),
        )
        return _preferences(conn)


# --------------------------------------------------------------------------- what is due


def collect(db: Database, now: datetime | None = None) -> list[Notification]:
    """Claim and return everything due now that has not been handed out before."""
    instant = _now() if now is None else now
    local = ApplicationCalendar.from_environment().localize(instant)
    if local.time() < MORNING_STARTS:
        return []
    today = local.date()
    with db.write() as conn:
        conn.execute("DELETE FROM notifications_sent WHERE sent_at < ?", (_stamp(instant - KEEP_CLAIMS),))
        preferences = _preferences(conn)
        if not preferences.morning_summary and preferences.due_reminders == "off":
            return []
        projects = {row["id"]: row["name"] for row in conn.execute("SELECT id, name FROM projects WHERE completed_at IS NULL")}
        tasks = [task for task in _list_tasks(conn) if not task.completed and task.project_id in projects]
        sent_at = _stamp(instant)
        found: list[Notification] = []
        if preferences.morning_summary and _claim(conn, "morning", today.isoformat(), sent_at):
            found.append(_morning(conn, tasks, today))
        if preferences.due_reminders in ("same_day", "both"):
            found += _due(conn, "due_same_day", today, tasks, projects, sent_at)
        if preferences.due_reminders in ("day_before", "both"):
            found += _due(conn, "due_day_before", today + timedelta(days=1), tasks, projects, sent_at)
        return found


def _stamp(instant: datetime) -> str:
    """The same fixed-width UTC text as utc_now(), so saved instants compare as text."""
    return instant.astimezone(UTC).isoformat(timespec="microseconds").replace("+00:00", "Z")


def _claim(conn: sqlite3.Connection, kind: Kind, key: str, sent_at: str) -> bool:
    """True only for the first caller ever to claim this notification."""
    return conn.execute(
        "INSERT OR IGNORE INTO notifications_sent (kind, key, sent_at) VALUES (?, ?, ?)", (kind, key, sent_at)
    ).rowcount == 1


def _morning(conn: sqlite3.Connection, tasks: list[Task], today: date) -> Notification:
    leaves = {task.id: task for task in tasks if not task.is_parent}
    planned = [leaves[row["task_id"]] for row in _day_order(conn, today.isoformat()) if row["task_id"] in leaves]
    due = [task for task in tasks if task.deadline == today]
    if planned:
        body = f"{_count(len(planned))} planned for today"
        if due:
            body += f", {len(due)} due today"
        body += f". Next: {_trim(planned[0].title)}"
    elif due:
        body = f"Nothing planned for today, {_count(len(due))} due today."
    else:
        body = "Nothing planned for today."
    return Notification(
        id=f"morning:{today.isoformat()}", kind="morning", title="Good morning", body=body,
        task_ids=list(dict.fromkeys(task.id for task in [*planned, *due])), open="today",
    )


def _due(
    conn: sqlite3.Connection, kind: Kind, day: date, tasks: list[Task], projects: dict[str, str], sent_at: str,
) -> list[Notification]:
    new = [task for task in tasks if task.deadline == day and _claim(conn, kind, _due_key(task), sent_at)]
    when = "today" if kind == "due_same_day" else "tomorrow"
    if len(new) <= MOST_SEPARATE:
        return [Notification(
            id=f"{kind}:{_due_key(task)}", kind=kind, title=f"Due {when}: {_trim(task.title)}",
            body=_trim(projects[task.project_id]), task_ids=[task.id], open="projects",
        ) for task in new]
    named = ", ".join(_trim(task.title) for task in new[:MOST_SEPARATE])
    return [Notification(
        # Named after its first task: a second group on the same day must not share an id.
        id=f"{kind}:{_due_key(new[0])}", kind=kind, title=f"{_count(len(new))} due {when}",
        body=f"{named} and {len(new) - MOST_SEPARATE} more", task_ids=[task.id for task in new], open="projects",
    )]


def _due_key(task: Task) -> str:
    return f"{task.id}:{task.deadline.isoformat()}"


def _count(number: int) -> str:
    return "1 task" if number == 1 else f"{number} tasks"


def _trim(text: str) -> str:
    return text if len(text) <= TITLE_LIMIT else text[:TITLE_LIMIT - 1].rstrip() + "…"
