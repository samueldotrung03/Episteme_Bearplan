"""Task application functions, including subtasks.

The interface, and later the assistant and connection adapters, all call these
functions; none of them write task rows directly.

A subtask is a task with a parent, not a separate record. Tasks nest up to
MAX_TASK_LEVELS deep: a task, its subtasks and their subtasks. move_task is the only
way to change a parent, and it rejects cycles.

Completion rule (authoritative M1 product decision):
a task with no subtasks is complete when it is marked complete. A task that has
subtasks has no completion of its own -- it is complete exactly when every one of
its subtasks is, and its completion time is when the last of them was completed.
The rule applies at every level, so completion always comes from the leaves.
Marking such a task complete directly is rejected rather than silently ignored.
"""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
from collections.abc import Callable, Iterable
from datetime import date, datetime
from itertools import chain
from typing import Any
from uuid import uuid4

from pydantic import BaseModel, ConfigDict

from backend.domain.errors import InvalidInput
from backend.domain.projects import (
    Project, ProjectConflict, _read_project, _set_finished_tx, default_project_id, is_finished,
    require_project, require_unfinished,
)
from backend.domain.text import clean_text
from backend.storage.db import Database, utc_now

TITLE_MAX_LENGTH = 200
NOTES_MAX_LENGTH = 2000
MAX_TASK_LEVELS = 3
ESTIMATE_MIN_MINUTES = 1
ESTIMATE_MAX_MINUTES = 10080  # seven days; a planning estimate, not a timer limit

_DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class _Unset:
    """Marks an argument the caller did not supply, which is not the same as None."""

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return "UNSET"


UNSET: Any = _Unset()


class Task(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str
    project_id: str
    parent_id: str | None
    title: str
    notes: str
    deadline: date | None
    estimate_minutes: int | None
    completed: bool
    completed_at: datetime | None
    subtask_count: int
    completed_subtask_count: int
    created_at: datetime
    updated_at: datetime
    revision: int

    @property
    def is_parent(self) -> bool:
        return self.subtask_count > 0


class MoveResult(BaseModel):
    """A moved task and the parent it had, so a move can be undone by moving back."""

    task: Task
    previous_parent_id: str | None


class TaskNotFound(InvalidInput):
    def __init__(self, task_id: str, field: str = "task_id") -> None:
        super().__init__(field, f"No task with id {task_id}.")


class CompletionProgress(BaseModel):
    completed: int
    total: int


def completion_progress(tasks: list[Task]) -> CompletionProgress:
    """Count leaf work once. Containers contribute neither numerator nor denominator."""
    leaves = [task for task in tasks if not task.is_parent]
    return CompletionProgress(completed=sum(task.completed for task in leaves), total=len(leaves))


# --------------------------------------------------------------------------- validation


def _clean_title(title: object) -> str:
    return clean_text(
        title,
        "title",
        max_length=TITLE_MAX_LENGTH,
        required=True,
        empty_message="Enter a task title.",
        long_message=f"Keep the title to {TITLE_MAX_LENGTH} characters or fewer.",
    )


def _clean_notes(notes: object) -> str:
    if notes is None:
        return ""
    return clean_text(
        notes,
        "notes",
        max_length=NOTES_MAX_LENGTH,
        required=False,
        empty_message="",
        long_message=f"Keep notes to {NOTES_MAX_LENGTH} characters or fewer.",
    )


def _clean_deadline(deadline: object) -> str | None:
    """A date, never an instant: a deadline of 'the 20th' does not move with a timezone."""
    if deadline is None:
        return None
    if isinstance(deadline, date) and not isinstance(deadline, datetime):
        return deadline.isoformat()
    if not isinstance(deadline, str):
        raise InvalidInput("deadline", "Use a date in YYYY-MM-DD form.")
    text = deadline.strip()
    if not text:
        return None
    # date.fromisoformat also accepts forms like '20261020'; require the one shape we store.
    if not _DATE_PATTERN.match(text):
        raise InvalidInput("deadline", "Use a date in YYYY-MM-DD form.")
    try:
        date.fromisoformat(text)
    except ValueError:
        raise InvalidInput("deadline", f"{text} is not a real date.") from None
    return text


def require_deadline_not_past(deadline: str | None, today: date, *, current: str | None = None) -> None:
    """A newly entered or changed deadline may be today or later (user decision, Nov 11, A-03).

    Applied where a person enters a deadline (task API, task capture, Assistant),
    not in the shared write helpers: a stored overdue deadline stays valid when
    other fields change or the same value is sent again, imported Google Tasks
    and bCourses deadlines keep their dates, and Undo restores the earlier value.
    """
    if deadline is None or deadline == current:
        return
    if date.fromisoformat(deadline) < today:
        raise InvalidInput("deadline", f"The deadline {deadline} is before today ({today.isoformat()}). "
                                       "Choose today or a later date.")


def _clean_estimate(estimate: object) -> int | None:
    if estimate is None:
        return None
    # bool is a subclass of int; True must not become an estimate of one minute.
    if isinstance(estimate, bool) or not isinstance(estimate, int):
        raise InvalidInput("estimate_minutes", "Give the estimate as a whole number of minutes.")
    if not ESTIMATE_MIN_MINUTES <= estimate <= ESTIMATE_MAX_MINUTES:
        raise InvalidInput(
            "estimate_minutes",
            f"Estimates run from {ESTIMATE_MIN_MINUTES} to {ESTIMATE_MAX_MINUTES} minutes.",
        )
    return estimate


def _require_task(conn: sqlite3.Connection, task_id: object, field: str = "task_id") -> sqlite3.Row:
    if not isinstance(task_id, str):
        raise InvalidInput(field, "Task id must be text.")
    row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    if row is None:
        raise TaskNotFound(task_id, field)
    return row


def _damaged_levels(field: str) -> InvalidInput:
    return InvalidInput(field, "This task's levels are damaged. Restore a backup to repair them.")


def _lineage(conn: sqlite3.Connection, row: sqlite3.Row, field: str = "task_id") -> list[str]:
    """This task's id, then each ancestor's up to the top; its length is the task's level.

    Raises when the stored parents form a loop. A task has one parent, so a walk down
    from a task can only loop if this walk up does: check here before walking down.
    """
    ids = [row["id"]]
    while row["parent_id"] is not None:
        if row["parent_id"] in ids:
            raise _damaged_levels(field)
        row = _require_task(conn, row["parent_id"])
        ids.append(row["id"])
    return ids


def _touch_ancestors(conn: sqlite3.Connection, parent_ids: Iterable[str | None], now: str) -> None:
    """Record a change under these parents on each of them and all their ancestors, once each.

    Their completion is derived, so any stored one is stale and is cleared. A parent left
    without subtasks therefore becomes an open task.
    """
    ids = {ancestor for parent_id in parent_ids if parent_id is not None
           for ancestor in _lineage(conn, _require_task(conn, parent_id))}
    conn.executemany(
        "UPDATE tasks SET completed_at = NULL, updated_at = ?, revision = revision + 1 WHERE id = ?",
        [(now, ancestor) for ancestor in ids],
    )


def _subtree_levels(conn: sqlite3.Connection, task_id: str) -> int:
    """How many levels this task and everything under it take up; 1 for a leaf. Check _lineage first."""
    return 1 + max((_subtree_levels(conn, child["id"]) for child in _children_of(conn, task_id)), default=0)


def _resolve_parent(conn: sqlite3.Connection, parent_id: object, task_id: str | None) -> sqlite3.Row:
    """Validate a proposed parent for a new task (task_id None) or for an existing one and its subtree.

    The caller checks an existing task's own _lineage first.
    """
    parent = _require_task(conn, parent_id, field="parent_id")
    if parent["id"] == task_id:
        raise InvalidInput("parent_id", "A task cannot be its own subtask.")
    lineage = _lineage(conn, parent, "parent_id")
    if task_id in lineage:
        raise InvalidInput("parent_id", "A task cannot move under one of its own subtasks.")
    added_levels = 1 if task_id is None else _subtree_levels(conn, task_id)
    if len(lineage) + added_levels > MAX_TASK_LEVELS:
        raise InvalidInput("parent_id", "Tasks go three levels deep at most: a task, its subtasks and their subtasks.")
    return parent


# --------------------------------------------------------------------------- reading


def _hydrate(row: sqlite3.Row, children: list[Task]) -> Task:
    """Build a Task, deriving completion from its hydrated subtasks when there are any."""
    # Compare parsed instants, not the stored strings. Both '...283Z' (migration
    # strftime, milliseconds) and '...283000Z' (utc_now, microseconds) are valid
    # UTC ISO-8601, but '...283Z' sorts AFTER '...283000Z' because 'Z' > '0'.
    done = [child.completed_at for child in children if child.completed_at is not None]
    if children:
        completed_at = max(done) if len(done) == len(children) else None
    else:
        completed_at = datetime.fromisoformat(row["completed_at"]) if row["completed_at"] else None
    return Task(
        id=row["id"],
        project_id=row["project_id"],
        parent_id=row["parent_id"],
        title=row["title"],
        notes=row["notes"],
        deadline=date.fromisoformat(row["deadline"]) if row["deadline"] else None,
        estimate_minutes=row["estimate_minutes"],
        completed=completed_at is not None,
        completed_at=completed_at,
        subtask_count=len(children),
        completed_subtask_count=len(done),
        created_at=datetime.fromisoformat(row["created_at"]),
        updated_at=datetime.fromisoformat(row["updated_at"]),
        revision=row["revision"],
    )


def _children_of(conn: sqlite3.Connection, task_id: str) -> list[sqlite3.Row]:
    return conn.execute(
        "SELECT * FROM tasks WHERE parent_id = ? ORDER BY created_at, rowid", (task_id,)
    ).fetchall()


def _read_task(conn: sqlite3.Connection, task_id: str) -> Task:
    row = _require_task(conn, task_id)
    _lineage(conn, row)
    return _read_subtree(conn, row)


def _read_subtree(conn: sqlite3.Connection, row: sqlite3.Row) -> Task:
    return _hydrate(row, [_read_subtree(conn, child) for child in _children_of(conn, row["id"])])


def get_task(db: Database, task_id: str) -> Task:
    with db.read() as conn:
        return _read_task(conn, task_id)


def list_tasks(db: Database, project_id: str | None = None) -> list[Task]:
    """Tasks oldest first, each parent immediately followed by its whole subtree."""
    with db.read() as conn:
        return _list_tasks(conn, project_id)


def _list_tasks(conn: sqlite3.Connection, project_id: str | None = None) -> list[Task]:
    """Read tasks using an existing transaction, including planning snapshots."""
    if project_id is None:
        rows = conn.execute("SELECT * FROM tasks ORDER BY created_at, rowid").fetchall()
    else:
        require_project(conn, project_id)
        rows = conn.execute(
            "SELECT * FROM tasks WHERE project_id = ? ORDER BY created_at, rowid", (project_id,)
        ).fetchall()

    children: dict[str, list[sqlite3.Row]] = {}
    for row in rows:
        if row["parent_id"] is not None:
            children.setdefault(row["parent_id"], []).append(row)

    def subtree(row: sqlite3.Row) -> list[Task]:
        branches = [subtree(child) for child in children.get(row["id"], [])]
        return [_hydrate(row, [branch[0] for branch in branches]), *chain.from_iterable(branches)]

    tasks = [task for row in rows if row["parent_id"] is None for task in subtree(row)]
    # Tasks in a parent loop are under no top-level task; report them instead of leaving them out.
    if len(tasks) != len(rows):
        raise _damaged_levels("task_id")
    return tasks


# --------------------------------------------------------------------------- writing


def _reject_tracked_structure_change(conn: sqlite3.Connection, task_id: str, field: str) -> None:
    # Upgrade tests also exercise genuine pre-timer schemas. Their tasks remain
    # usable before migration 6; current services always have this table.
    exists = conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'timer_sessions'").fetchone()
    if exists and conn.execute(
        "SELECT 1 FROM timer_sessions WHERE task_id = ? AND state <> 'finished'", (task_id,)
    ).fetchone():
        raise InvalidInput(field, "This task has an unfinished countdown. Finish it in Track before changing its subtasks or removing it.")


def _require_accepts_subtasks(conn: sqlite3.Connection, parent_id: str) -> None:
    """A task that is being tracked or is planned itself cannot become a container."""
    _reject_tracked_structure_change(conn, parent_id, "parent_id")
    if conn.execute("SELECT 1 FROM planned_items WHERE task_id = ? LIMIT 1", (parent_id,)).fetchone():
        raise InvalidInput(
            "parent_id",
            "This task has planned dates. Remove its placements before adding subtasks, "
            "then plan its subtasks instead.",
        )


def create_task(
    db: Database,
    title: str,
    *,
    project_id: str | None = None,
    parent_id: str | None = None,
    notes: str | None = None,
    deadline: str | date | None = None,
    estimate_minutes: int | None = None,
    today: date | None = None,
) -> Task:
    """Validate and save a new task or subtask; returns the stored record.

    Every value is validated before anything is written, so a rejected field
    leaves the database untouched. With today, a deadline before it is rejected.
    """
    if today is not None:
        require_deadline_not_past(_clean_deadline(deadline), today)
    with db.write() as conn:
        return _create_task_tx(conn, title, project_id=project_id, parent_id=parent_id, notes=notes,
                               deadline=deadline, estimate_minutes=estimate_minutes)


def _create_task_tx(
    conn: sqlite3.Connection,
    title: str,
    *,
    project_id: str | None = None,
    parent_id: str | None = None,
    notes: str | None = None,
    deadline: str | date | None = None,
    estimate_minutes: int | None = None,
) -> Task:
    """create_task inside a caller's write transaction (shared with assistant actions)."""
    cleaned_title = _clean_title(title)
    cleaned_notes = _clean_notes(notes)
    cleaned_deadline = _clean_deadline(deadline)
    cleaned_estimate = _clean_estimate(estimate_minutes)
    task_id = str(uuid4())
    now = utc_now()

    if parent_id is not None:
        parent = _resolve_parent(conn, parent_id, task_id=None)
        _require_accepts_subtasks(conn, parent_id)
        if project_id is not None and project_id != parent["project_id"]:
            raise InvalidInput("project_id", "A subtask belongs to the same project as its parent.")
        resolved_project = parent["project_id"]
    elif project_id is not None:
        resolved_project = require_project(conn, project_id)
    else:
        resolved_project = default_project_id(conn)
    require_unfinished(conn, resolved_project)

    conn.execute(
        "INSERT INTO tasks (id, project_id, parent_id, title, notes, deadline,"
        " estimate_minutes, completed_at, created_at, updated_at, revision)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 1)",
        (
            task_id,
            resolved_project,
            parent_id,
            cleaned_title,
            cleaned_notes,
            cleaned_deadline,
            cleaned_estimate,
            now,
            now,
        ),
    )
    if parent_id is not None:
        _touch_ancestors(conn, [parent_id], now)
    return _read_task(conn, task_id)


def update_task(
    db: Database,
    task_id: str,
    *,
    title: Any = UNSET,
    notes: Any = UNSET,
    deadline: Any = UNSET,
    estimate_minutes: Any = UNSET,
    today: date | None = None,
) -> Task:
    """Edit a task's planning fields. Only supplied fields change.

    Passing None for notes, deadline or estimate_minutes clears that field; leaving
    an argument out leaves it alone. Every field is validated before any is written.
    With today, a changed deadline before it is rejected; the stored one may stay.
    """
    updates: dict[str, object] = {}
    if title is not UNSET:
        updates["title"] = _clean_title(title)
    if notes is not UNSET:
        updates["notes"] = _clean_notes(notes)
    if deadline is not UNSET:
        updates["deadline"] = _clean_deadline(deadline)
    if estimate_minutes is not UNSET:
        updates["estimate_minutes"] = _clean_estimate(estimate_minutes)

    with db.write() as conn:
        if today is not None and updates.get("deadline") is not None:
            stored = _require_task(conn, task_id)["deadline"]
            require_deadline_not_past(updates["deadline"], today, current=stored)
        return _apply_task_updates(conn, task_id, updates)


def _update_task_tx(conn: sqlite3.Connection, task_id: str, fields: dict[str, Any]) -> Task:
    """update_task inside a caller's write transaction; fields maps names to new values."""
    cleaners = {"title": _clean_title, "notes": _clean_notes, "deadline": _clean_deadline,
                "estimate_minutes": _clean_estimate}
    unknown = set(fields) - set(cleaners)
    if unknown:
        raise InvalidInput(sorted(unknown)[0], "Only title, notes, deadline and estimate can be edited.")
    return _apply_task_updates(conn, task_id, {name: cleaners[name](value) for name, value in fields.items()})


def _apply_task_updates(conn: sqlite3.Connection, task_id: str, updates: dict[str, object]) -> Task:
    _require_task(conn, task_id)
    if not updates:
        return _read_task(conn, task_id)
    assignments = ", ".join(f"{column} = ?" for column in updates)
    conn.execute(
        f"UPDATE tasks SET {assignments}, updated_at = ?, revision = revision + 1 WHERE id = ?",
        (*updates.values(), utc_now(), task_id),
    )
    return _read_task(conn, task_id)


def set_task_completion(db: Database, task_id: str, complete: bool) -> Task:
    """Mark a task complete or incomplete.

    Rejected for a task that has subtasks: its completion is derived from theirs.
    """
    with db.write() as conn:
        return _set_completion_tx(conn, task_id, complete)


def _set_completion_tx(
    conn: sqlite3.Connection, task_id: str, complete: bool, *, completed_at: str | None = None,
) -> Task:
    """set_task_completion inside a caller's write transaction.

    completed_at restores a previously recorded instant (assistant Undo); normal
    completion records the current instant.
    """
    if not isinstance(complete, bool):
        raise InvalidInput("complete", "Completion must be true or false.")
    row = _require_task(conn, task_id)
    if _children_of(conn, task_id):
        raise InvalidInput(
            "complete",
            "This task is complete when all of its subtasks are. Complete its subtasks instead.",
        )
    # Idempotent: repeating a completion must not move the recorded instant, or a
    # retried request would shift the derived completion time of its parent.
    if (row["completed_at"] is not None) == complete:
        return _read_task(conn, task_id)
    if not complete:
        require_unfinished(conn, row["project_id"])
    now = utc_now()
    conn.execute(
        "UPDATE tasks SET completed_at = ?, updated_at = ?, revision = revision + 1 WHERE id = ?",
        ((completed_at or now) if complete else None, now, task_id),
    )
    _touch_ancestors(conn, [row["parent_id"]], now)
    return _read_task(conn, task_id)


def move_task(db: Database, task_id: str, parent_id: str | None) -> MoveResult:
    """Move a task and its subtree under another task, or to the top level with None."""
    with db.write() as conn:
        return _move_task_tx(conn, task_id, parent_id)


def _move_task_tx(conn: sqlite3.Connection, task_id: str, parent_id: str | None) -> MoveResult:
    """move_task inside a caller's write transaction.

    Only the parent changes: the task keeps its id, sessions, placements and own
    completion. Moving it to the parent it already has changes nothing.
    """
    row = _require_task(conn, task_id)
    previous_parent_id = row["parent_id"]
    if parent_id == previous_parent_id:
        return MoveResult(task=_read_task(conn, task_id), previous_parent_id=previous_parent_id)
    _lineage(conn, row)  # Before the move: detaching a task would hide a loop it is in.
    if parent_id is not None:
        parent = _resolve_parent(conn, parent_id, task_id)
        if parent["project_id"] != row["project_id"]:
            raise InvalidInput("parent_id", "A subtask belongs to the same project as its parent.")
        _require_accepts_subtasks(conn, parent_id)
    require_unfinished(conn, row["project_id"])

    now = utc_now()
    conn.execute(
        "UPDATE tasks SET parent_id = ?, updated_at = ?, revision = revision + 1 WHERE id = ?",
        (parent_id, now, task_id),
    )
    _touch_ancestors(conn, [previous_parent_id, parent_id], now)
    return MoveResult(task=_read_task(conn, task_id), previous_parent_id=previous_parent_id)


def _require_parent_stays_done(conn: sqlite3.Connection, child: sqlite3.Row) -> None:
    """Removing a last subtask leaves its parent open, which a finished project does not allow."""
    if len(_children_of(conn, child["parent_id"])) == 1:
        require_unfinished(conn, child["project_id"])


class RemovalInfo(BaseModel):
    """What removing a task would change elsewhere, for its confirmation."""

    ideas_under: int
    idea_titles: list[str]


def removal_info(db: Database, task_id: str) -> RemovalInfo:
    """The ideas set to go under this task, with the titles of the three oldest."""
    with db.read() as conn:
        _require_task(conn, task_id)
        # Databases from before the Mindmap do not have this table.
        titles = [row["title"] for row in conn.execute(
            "SELECT title FROM project_ideas WHERE parent_id = ? ORDER BY created_at, rowid", (task_id,),
        )] if _has_table(conn, "project_ideas") else []
    return RemovalInfo(ideas_under=len(titles), idea_titles=titles[:3])


def remove_subtask(db: Database, task_id: str) -> Task:
    """Remove only a subtask without subtasks and return its parent, in one transaction.

    Removing the last child leaves an incomplete standalone task. A former
    container never inherits a removed child's completion or restores an old one.
    General task/project deletion is outside this build.
    """
    with db.write() as conn:
        child = _require_task(conn, task_id)
        parent_id = child["parent_id"]
        if parent_id is None:
            raise InvalidInput("task_id", "Only subtasks can be removed in this build.")
        if _children_of(conn, task_id):
            raise InvalidInput("task_id", "Remove its subtasks first.")
        _reject_tracked_structure_change(conn, task_id, "task_id")
        if conn.execute("SELECT 1 FROM planned_items WHERE task_id = ? LIMIT 1", (task_id,)).fetchone():
            raise InvalidInput("task_id", "Remove this subtask's planned placements before deleting it.")
        _require_parent_stays_done(conn, child)
        now = utc_now()
        # The delete clears the place of any idea set to go under this subtask.
        if _has_table(conn, "project_ideas"):
            conn.execute("UPDATE project_ideas SET updated_at = ? WHERE parent_id = ?", (now, task_id))
        conn.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
        _touch_ancestors(conn, [parent_id], now)
        return _read_task(conn, parent_id)


def _has_table(conn: sqlite3.Connection, name: str) -> bool:
    # planning has the same check, but it imports this module.
    return conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", (name,),
    ).fetchone() is not None


def _task_use(conn: sqlite3.Connection, task_id: str, *, plans: bool = True) -> str | None:
    """Why this task can no longer be removed, or None. Its active planned dates count unless `plans` is False."""
    dependents = [
        ("SELECT 1 FROM tasks WHERE parent_id = ? LIMIT 1", "it now has subtasks"),
        ("SELECT 1 FROM closed_placements WHERE task_id = ? LIMIT 1", "it appears in a closed week"),
        ("SELECT 1 FROM timer_sessions WHERE task_id = ? LIMIT 1", "it has countdown history"),
    ]
    if plans:
        dependents.insert(1, ("SELECT 1 FROM planned_items WHERE task_id = ? LIMIT 1", "it has planned dates"))
    # Databases from before the Inbox do not have these tables.
    if _has_table(conn, "inbox_items"):
        dependents.append(("SELECT 1 FROM inbox_items WHERE task_id = ? LIMIT 1", "it is linked to an Inbox item"))
    if _has_table(conn, "task_resume"):
        dependents.append((
            "SELECT 1 FROM task_resume WHERE task_id = ? AND (next_step <> '' OR materials <> '') LIMIT 1",
            "it has a saved resume note",
        ))
    # Its removal would silently clear the place chosen for the idea.
    if _has_table(conn, "project_ideas"):
        dependents.append(("SELECT 1 FROM project_ideas WHERE parent_id = ? LIMIT 1", "an idea in the Mindmap is set to go under it"))
    return next((reason for sql, reason in dependents if conn.execute(sql, (task_id,)).fetchone()), None)


def _delete_unused_task_tx(conn: sqlite3.Connection, task_id: str) -> None:
    """Remove a task nothing depends on, for Undo of an assistant-created task.

    General deletion stays deferred. This refuses any task with subtasks, active
    or closed placements, countdown history, a linked Inbox item, a resume note or
    an idea set to go under it, so no plan, snapshot or recorded work can lose its subject. A removed subtask's parent never regains a stale
    completion, matching remove_subtask.
    """
    row = _require_task(conn, task_id)
    reason = _task_use(conn, task_id)
    if reason is not None:
        raise InvalidInput("task_id", f"This task can no longer be removed because {reason}. Nothing was changed.")
    if row["parent_id"] is not None:
        _require_parent_stays_done(conn, row)
    conn.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
    _touch_ancestors(conn, [row["parent_id"]], utc_now())


# --------------------------------------------------------------------------- finishing a project


class OpenTask(BaseModel):
    id: str
    title: str
    parent_title: str | None


class ProjectCountdown(BaseModel):
    task_id: str
    task_title: str


class FinishPreview(BaseModel):
    project: Project
    open_tasks: list[OpenTask]
    countdown: ProjectCountdown | None
    completed: int
    total: int
    # Ideas that are not tasks yet. The project cannot be finished while it has any.
    open_ideas: int
    preview_token: str


class FinishResult(BaseModel):
    project: Project
    completed_tasks: int


class ReopenResult(BaseModel):
    project: Project
    reopened_tasks: int


def _finishable_project(conn: sqlite3.Connection, project_id: str) -> Project:
    project = _read_project(conn, project_id)
    if project.is_default:
        raise InvalidInput("project_id", f"“{project.name}” cannot be finished while it is the default project, where tasks "
                                         "without a project are saved. Press Change default in Projects first. Nothing was changed.")
    return project


def finish_preview(db: Database, project_id: str) -> FinishPreview:
    """What finishing this project would tick, with the token that confirms it."""
    with db.read() as conn:
        conn.execute("BEGIN")
        return _finish_preview_tx(conn, project_id)


def _project_countdown(conn: sqlite3.Connection, project_id: str) -> sqlite3.Row | None:
    """The unfinished countdown on one of this project's tasks, which finishing the project stops and saves."""
    # Upgrade tests also open genuine schemas from before migration 6.
    if not _has_table(conn, "timer_sessions"):
        return None
    return conn.execute("SELECT s.id, s.state, s.task_id, t.title AS task_title FROM timer_sessions s JOIN tasks t ON t.id = s.task_id"
                        " WHERE t.project_id = ? AND s.state <> 'finished'", (project_id,)).fetchone()


def _count_ideas(conn: sqlite3.Connection, project_id: str) -> int:
    # Upgrade tests also open genuine schemas from before ideas.
    if not _has_table(conn, "project_ideas"):
        return 0
    return conn.execute("SELECT COUNT(*) FROM project_ideas WHERE project_id = ?", (project_id,)).fetchone()[0]


def _finish_preview_tx(conn: sqlite3.Connection, project_id: str) -> FinishPreview:
    project = _finishable_project(conn, project_id)
    tasks = _list_tasks(conn, project_id)
    titles = {task.id: task.title for task in tasks}
    unfinished = [task for task in tasks if not task.is_parent and not task.completed]
    progress = completion_progress(tasks)
    countdown = _project_countdown(conn, project_id)
    covered = [project.id, project.revision, sorted([task.id, task.revision] for task in unfinished),
               countdown["id"] if countdown else None]
    return FinishPreview(
        project=project,
        open_tasks=[OpenTask(id=task.id, title=task.title, parent_title=titles.get(task.parent_id))
                    for task in unfinished],
        countdown=ProjectCountdown(task_id=countdown["task_id"], task_title=countdown["task_title"]) if countdown else None,
        completed=progress.completed, total=progress.total,
        open_ideas=_count_ideas(conn, project_id),
        preview_token=hashlib.sha256(json.dumps(covered).encode("utf-8")).hexdigest(),
    )


def _finish_project_tx(
    conn: sqlite3.Connection, project_id: str, preview_token: str,
    finish_countdown: Callable[[sqlite3.Connection, str], None],
) -> FinishResult:
    """Tick every open leaf and finish the project, inside TimerService.task_completion_write.

    finish_countdown is TimerService.finish_completed_task; it raises when a
    countdown needs review, which rolls the whole finish back.
    """
    project = _finishable_project(conn, project_id)
    if project.completed_at is not None:
        return FinishResult(project=project, completed_tasks=0)
    preview = _finish_preview_tx(conn, project_id)
    if preview.open_ideas:
        ideas, them = ("1 idea that needs", "it") if preview.open_ideas == 1 else (f"{preview.open_ideas} ideas that need", "them")
        raise ProjectConflict("project_id", f"This project still has {ideas} details. Finish or delete {them} first.")
    if preview_token != preview.preview_token:
        raise ProjectConflict("preview_token", "This project, its tasks or its countdown changed after you reviewed it. "
                                               "Review it again; nothing was changed.")
    now = utc_now()
    for task in preview.open_tasks:
        _set_completion_tx(conn, task.id, True, completed_at=now)
        conn.execute("INSERT INTO project_finish_tasks (task_id, project_id, completed_at) VALUES (?, ?, ?)",
                     (task.id, project_id, now))
    # A task ticked in Google may still have a countdown, so check the done ones too.
    for task in _list_tasks(conn, project_id):
        if not task.is_parent:
            finish_countdown(conn, task.id)
    return FinishResult(project=_set_finished_tx(conn, project_id, now), completed_tasks=len(preview.open_tasks))


def _reopen_project_tx(conn: sqlite3.Connection, project_id: str) -> ReopenResult:
    """Reopen a project and untick only the tasks its finish ticked, inside a caller's write transaction."""
    if not is_finished(conn, project_id):
        return ReopenResult(project=_read_project(conn, project_id), reopened_tasks=0)
    project = _set_finished_tx(conn, project_id, None)  # First, so its tasks may be unticked.
    # A task completed again since then has another completion time and stays done.
    ticked = conn.execute(
        "SELECT t.id FROM project_finish_tasks f JOIN tasks t ON t.id = f.task_id"
        " WHERE f.project_id = ? AND t.completed_at = f.completed_at", (project_id,),
    ).fetchall()
    for row in ticked:
        _set_completion_tx(conn, row["id"], False)
    conn.execute("DELETE FROM project_finish_tasks WHERE project_id = ?", (project_id,))
    return ReopenResult(project=project, reopened_tasks=len(ticked))
