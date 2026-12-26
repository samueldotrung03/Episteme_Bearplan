"""Loose ideas in a project's Mindmap.

An idea starts as a title only and is not a task. It becomes one through finish_idea,
once it has a place (a main task, or a subtask of a named task), a deadline and an
estimate. The new task follows the same rules as any other new task.
"""

from __future__ import annotations

import sqlite3
from datetime import date, datetime
from typing import Any, Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict

from backend.domain.errors import InvalidInput
from backend.domain.projects import require_project, require_unfinished
from backend.domain.tasks import (
    TITLE_MAX_LENGTH, Task, _clean_deadline, _clean_estimate, _create_task_tx, _require_accepts_subtasks, _resolve_parent,
    require_deadline_not_past,
)
from backend.domain.text import clean_text
from backend.storage.db import Database, utc_now

MAX_IDEAS_PER_PROJECT = 200
Detail = Literal["level", "deadline", "estimate"]
_DETAIL_NAMES: dict[Detail, str] = {"level": "a place", "deadline": "a due date", "estimate": "a time estimate"}
# The request field that supplies each detail.
_DETAIL_FIELDS: dict[Detail, str] = {"level": "parent_id", "deadline": "deadline", "estimate": "estimate_minutes"}


class Idea(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str
    project_id: str
    title: str
    top_level: bool
    parent_id: str | None
    deadline: date | None
    estimate_minutes: int | None
    missing: list[Detail]
    created_at: datetime
    updated_at: datetime


class IdeaNotFound(InvalidInput):
    def __init__(self, idea_id: str) -> None:
        super().__init__("idea_id", f"No idea with id {idea_id}.")


class IdeaIncomplete(InvalidInput):
    """The idea cannot become a task yet; missing lists every detail it still needs."""

    def __init__(self, missing: list[Detail]) -> None:
        names = [_DETAIL_NAMES[detail] for detail in missing]
        listed = " and ".join(filter(None, [", ".join(names[:-1]), names[-1]]))
        super().__init__(_DETAIL_FIELDS[missing[0]], f"This idea still needs {listed} before it can become a task. Nothing was changed.")
        self.missing = missing


def _clean_title(title: object) -> str:
    return clean_text(
        title,
        "title",
        max_length=TITLE_MAX_LENGTH,
        required=True,
        empty_message="Enter a title for the idea.",
        long_message=f"Keep the title to {TITLE_MAX_LENGTH} characters or fewer.",
    )


def _row_to_idea(row: sqlite3.Row) -> Idea:
    has_detail: dict[Detail, bool] = {
        "level": bool(row["top_level"]) or row["parent_id"] is not None,
        "deadline": row["deadline"] is not None,
        "estimate": row["estimate_minutes"] is not None,
    }
    return Idea(**dict(row), missing=[detail for detail, present in has_detail.items() if not present])


def _read_idea(conn: sqlite3.Connection, idea_id: str) -> Idea:
    row = conn.execute("SELECT * FROM project_ideas WHERE id = ?", (idea_id,)).fetchone()
    if row is None:
        raise IdeaNotFound(idea_id)
    return _row_to_idea(row)


def _require_parent_in_project(conn: sqlite3.Connection, parent_id: object, project_id: str) -> None:
    if _resolve_parent(conn, parent_id, task_id=None)["project_id"] != project_id:
        raise InvalidInput("parent_id", "Choose a task in the same project as this idea.")


def _clean_level(fields: dict[str, Any]) -> dict[str, object]:
    """The level columns to change. Choosing one kind of level clears the other; clearing one leaves the other."""
    top_level, parent_id = fields.get("top_level"), fields.get("parent_id")
    if top_level is not None and not isinstance(top_level, bool):
        raise InvalidInput("top_level", "Main task must be true or false.")
    if top_level and parent_id is not None:
        raise InvalidInput("parent_id", "Choose either a main task or a subtask of another task, not both.")
    if top_level:
        return {"top_level": 1, "parent_id": None}
    if parent_id is not None:
        try:
            str(parent_id).encode("utf-8")
        except UnicodeEncodeError:
            raise InvalidInput("parent_id", "Choose a task in the same project as this idea.") from None
        return {"top_level": 0, "parent_id": parent_id}
    return {name: empty for name, empty in (("top_level", 0), ("parent_id", None)) if name in fields}


def list_ideas(db: Database, project_id: str) -> list[Idea]:
    """The project's ideas, oldest first."""
    with db.read() as conn:
        require_project(conn, project_id)
        rows = conn.execute(
            "SELECT * FROM project_ideas WHERE project_id = ? ORDER BY created_at, rowid", (project_id,)
        ).fetchall()
    return [_row_to_idea(row) for row in rows]


def create_idea(db: Database, project_id: str, title: str) -> Idea:
    """Save a new idea. A finished project takes none, as it takes no new tasks."""
    cleaned = _clean_title(title)
    idea_id = str(uuid4())
    now = utc_now()
    with db.write() as conn:
        require_unfinished(conn, project_id)
        [count] = conn.execute("SELECT COUNT(*) FROM project_ideas WHERE project_id = ?", (project_id,)).fetchone()
        if count >= MAX_IDEAS_PER_PROJECT:
            raise InvalidInput("project_id", f"This project already has {MAX_IDEAS_PER_PROJECT} ideas. Finish or delete some first.")
        conn.execute(
            "INSERT INTO project_ideas (id, project_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
            (idea_id, project_id, cleaned, now, now),
        )
        return _read_idea(conn, idea_id)


def update_idea(db: Database, idea_id: str, fields: dict[str, Any], *, today: date | None = None) -> Idea:
    """Change only the given fields; None clears one. With today, a changed deadline before it is refused."""
    with db.write() as conn:
        return _update_idea_tx(conn, idea_id, fields, today)


def _update_idea_tx(conn: sqlite3.Connection, idea_id: str, fields: dict[str, Any], today: date | None) -> Idea:
    idea = _read_idea(conn, idea_id)
    cleaners = {"title": _clean_title, "deadline": _clean_deadline, "estimate_minutes": _clean_estimate}
    if unknown := fields.keys() - cleaners.keys() - {"top_level", "parent_id"}:
        raise InvalidInput(sorted(unknown)[0], "Only an idea's title, level, deadline and estimate can be edited.")
    updates = {name: clean(fields[name]) for name, clean in cleaners.items() if name in fields}
    updates |= _clean_level(fields)
    # The stored parent may be sent again even if it has become unusable; finish_idea still checks it.
    if updates.get("parent_id") not in (None, idea.parent_id):
        _require_parent_in_project(conn, updates["parent_id"], idea.project_id)
        _require_accepts_subtasks(conn, updates["parent_id"])
    if today is not None and updates.get("deadline") is not None:
        stored = idea.deadline.isoformat() if idea.deadline else None
        require_deadline_not_past(updates["deadline"], today, current=stored)
    if not updates:
        return idea
    assignments = ", ".join(f"{column} = ?" for column in updates)
    conn.execute(
        f"UPDATE project_ideas SET {assignments}, updated_at = ? WHERE id = ?", (*updates.values(), utc_now(), idea_id),
    )
    return _read_idea(conn, idea_id)


def delete_idea(db: Database, idea_id: str) -> None:
    with db.write() as conn:
        _delete_idea_tx(conn, idea_id)


def _delete_idea_tx(conn: sqlite3.Connection, idea_id: str) -> None:
    if conn.execute("DELETE FROM project_ideas WHERE id = ?", (idea_id,)).rowcount == 0:
        raise IdeaNotFound(idea_id)


def finish_idea(db: Database, idea_id: str, today: date, fields: dict[str, Any] | None = None) -> Task:
    """Turn an idea into a task and remove the idea, first saving any details in fields.

    It is one transaction: a refusal keeps the idea exactly as it was, without the sent details.
    """
    with db.write() as conn:
        idea = _update_idea_tx(conn, idea_id, fields or {}, today)
        if idea.missing:
            raise IdeaIncomplete(idea.missing)
        # A saved deadline may have passed, and a saved parent may have moved, since they were chosen.
        require_deadline_not_past(idea.deadline.isoformat(), today)
        if idea.parent_id is not None:
            _require_parent_in_project(conn, idea.parent_id, idea.project_id)
        task = _create_task_tx(conn, idea.title, project_id=idea.project_id, parent_id=idea.parent_id,
                               deadline=idea.deadline, estimate_minutes=idea.estimate_minutes)
        _delete_idea_tx(conn, idea_id)
        return task
