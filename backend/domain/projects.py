"""Project application functions.

The interface, and later the assistant and connection adapters, all call these;
none of them write project rows directly.
"""

from __future__ import annotations

import sqlite3
from datetime import datetime
from typing import Literal, get_args
from uuid import uuid4

from pydantic import BaseModel, ConfigDict

from backend.domain.errors import InvalidInput
from backend.domain.text import clean_text
from backend.storage.db import Database, utc_now

NAME_MAX_LENGTH = 100
StartingView = Literal["tree", "planner", "mindmap"]


class Project(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str
    name: str
    is_default: bool
    created_at: datetime
    updated_at: datetime
    revision: int
    # Results saved before projects could be finished have no such field.
    completed_at: datetime | None = None
    # Which view the project's page opens in; a project with no saved choice opens in Tree.
    starting_view: StartingView = "tree"


class ProjectNotFound(InvalidInput):
    def __init__(self, project_id: str) -> None:
        super().__init__("project_id", f"No project with id {project_id}.")


class ProjectFinished(InvalidInput):
    """A finished project takes no new or reopened tasks until it is reopened."""

    def __init__(self, name: str) -> None:
        super().__init__("project_id", f"“{name}” is finished, so it takes no new or reopened tasks. "
                                       "Reopen the project in Projects › History first. Nothing was changed.")


class ProjectConflict(InvalidInput):
    """The project changed after its finish was reviewed, or is in use and cannot be removed."""


def _clean_name(name: object) -> str:
    return clean_text(
        name,
        "name",
        max_length=NAME_MAX_LENGTH,
        required=True,
        empty_message="Enter a project name.",
        long_message=f"Keep the project name to {NAME_MAX_LENGTH} characters or fewer.",
    )


def _clean_view(view: object) -> str:
    if not isinstance(view, str) or view not in get_args(StartingView):
        raise InvalidInput("starting_view", "Choose Tree, Planner or Mindmap as the view this project opens in.")
    return view


def _completed_at(row: sqlite3.Row) -> str | None:
    # Upgrade tests also read genuine schemas from before migration 36.
    return row["completed_at"] if "completed_at" in row.keys() else None


def _row_to_project(row: sqlite3.Row) -> Project:
    completed_at = _completed_at(row)
    view = row["starting_view"] if "starting_view" in row.keys() else None
    return Project(
        id=row["id"],
        name=row["name"],
        is_default=bool(row["is_default"]),
        created_at=datetime.fromisoformat(row["created_at"]),
        updated_at=datetime.fromisoformat(row["updated_at"]),
        revision=row["revision"],
        completed_at=datetime.fromisoformat(completed_at) if completed_at else None,
        starting_view=view or "tree",
    )


def default_project_id(conn: sqlite3.Connection) -> str:
    """The project that holds tasks created without one. Migration 0002 guarantees it exists."""
    row = conn.execute("SELECT id FROM projects WHERE is_default = 1").fetchone()
    if row is None:  # pragma: no cover - only reachable if the row were deleted by hand
        raise InvalidInput("project_id", "The default project is missing from this database.")
    return row["id"]


def require_project(conn: sqlite3.Connection, project_id: str) -> str:
    if not isinstance(project_id, str):
        raise InvalidInput("project_id", "Project id must be text.")
    if conn.execute("SELECT 1 FROM projects WHERE id = ?", (project_id,)).fetchone() is None:
        raise ProjectNotFound(project_id)
    return project_id


def _select_projects(conn: sqlite3.Connection) -> str:
    """The start of a query for whole projects (as p), each with its starting view."""
    # Upgrade tests also read genuine schemas from before migration 37.
    if not conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'project_views'").fetchone():
        return "SELECT p.* FROM projects p"
    return "SELECT p.*, v.starting_view FROM projects p LEFT JOIN project_views v ON v.project_id = p.id"


def _read_project(conn: sqlite3.Connection, project_id: str) -> Project:
    require_project(conn, project_id)
    return _row_to_project(conn.execute(f"{_select_projects(conn)} WHERE p.id = ?", (project_id,)).fetchone())


def _save_view_tx(conn: sqlite3.Connection, project_id: str, view: str, now: str) -> None:
    conn.execute(
        "INSERT INTO project_views (project_id, starting_view, updated_at) VALUES (?, ?, ?)"
        " ON CONFLICT (project_id) DO UPDATE SET starting_view = excluded.starting_view, updated_at = excluded.updated_at",
        (project_id, view, now),
    )


def is_finished(conn: sqlite3.Connection, project_id: str) -> bool:
    return _read_project(conn, project_id).completed_at is not None


def require_unfinished(conn: sqlite3.Connection, project_id: str) -> None:
    project = _read_project(conn, project_id)
    if project.completed_at is not None:
        raise ProjectFinished(project.name)


def _set_finished_tx(conn: sqlite3.Connection, project_id: str, completed_at: str | None) -> Project:
    """Store only the project's own state; tasks.py applies the rules for its tasks."""
    conn.execute(
        "UPDATE projects SET completed_at = ?, updated_at = ?, revision = revision + 1 WHERE id = ?",
        (completed_at, utc_now(), project_id),
    )
    return _read_project(conn, project_id)


def create_project(db: Database, name: str, starting_view: str | None = None) -> Project:
    """Validate and save a new project; returns the stored record."""
    with db.write() as conn:
        return _create_project_tx(conn, name, starting_view)


def _create_project_tx(conn: sqlite3.Connection, name: str, starting_view: str | None = None) -> Project:
    """create_project inside a caller's write transaction (shared with the bCourses source)."""
    cleaned = _clean_name(name)
    view = None if starting_view is None else _clean_view(starting_view)
    project_id = str(uuid4())
    now = utc_now()
    conn.execute(
        "INSERT INTO projects (id, name, is_default, created_at, updated_at, revision)"
        " VALUES (?, ?, 0, ?, ?, 1)",
        (project_id, cleaned, now, now),
    )
    if view is not None:
        _save_view_tx(conn, project_id, view, now)
    return _read_project(conn, project_id)


def _delete_unused_project_tx(conn: sqlite3.Connection, project_id: str) -> None:
    """Remove a project nothing depends on, for Undo of the change that created it."""
    for used in ("SELECT 1 FROM tasks WHERE project_id = ? LIMIT 1", "SELECT 1 FROM source_courses WHERE project_id = ? LIMIT 1",
                 "SELECT 1 FROM timer_sessions WHERE project_id = ? LIMIT 1", "SELECT 1 FROM project_ideas WHERE project_id = ? LIMIT 1"):
        if conn.execute(used, (project_id,)).fetchone():
            raise ProjectConflict("undo", "The project is already in use, so creating it cannot be undone. Nothing was changed.")
    if _read_project(conn, project_id).is_default:
        raise ProjectConflict("undo", "This is now the default project, so creating it cannot be undone. Choose another default in Projects first. "
                                      "Nothing was changed.")
    # Removing it while Google is creating its list would leave the sync waiting for a review.
    if conn.execute("SELECT 1 FROM google_create_intents WHERE resource_kind = 'task_list' AND local_id = ?", (project_id,)).fetchone():
        raise ProjectConflict("undo", "Google has not confirmed this project yet. Try Undo again in a moment. If this stays, "
                                      "open Google Calendar in Settings and review it there. Nothing was changed.")
    conn.execute("DELETE FROM projects WHERE id = ? AND is_default = 0", (project_id,))


def rename_project(db: Database, project_id: str, name: str) -> Project:
    """Change a project's name. Task membership is untouched."""
    return edit_project(db, project_id, name=name)


def set_starting_view(db: Database, project_id: str, starting_view: str) -> Project:
    """Choose the view the project's page opens in. Like a rename, this also works on a finished project."""
    return edit_project(db, project_id, starting_view=starting_view)


def edit_project(db: Database, project_id: str, **changes: object) -> Project:
    """Change the name, the starting_view or both, as one revision. What is left out stays as it is."""
    if not changes:
        raise InvalidInput("name", "Give a new name or starting view. Nothing was changed.")
    if unknown := changes.keys() - {"name", "starting_view"}:
        raise TypeError(f"edit_project cannot change {', '.join(sorted(unknown))}")
    name = _clean_name(changes["name"]) if "name" in changes else None
    view = _clean_view(changes["starting_view"]) if "starting_view" in changes else None
    with db.write() as conn:
        require_project(conn, project_id)
        now = utc_now()
        conn.execute(
            "UPDATE projects SET name = COALESCE(?, name), updated_at = ?, revision = revision + 1 WHERE id = ?",
            (name, now, project_id),
        )
        if view is not None:
            _save_view_tx(conn, project_id, view, now)
        return _read_project(conn, project_id)


def set_default_project(db: Database, project_id: str) -> list[Project]:
    """Save tasks created without a project here from now on. Existing tasks stay where they are."""
    with db.write() as conn:
        project = _read_project(conn, project_id)
        if project.completed_at is not None:
            raise InvalidInput("project_id", f"“{project.name}” is finished, so it cannot be the default project. "
                                             "Choose an open project. Nothing was changed.")
        if not project.is_default:
            now = utc_now()
            # The old default goes first: the database allows only one.
            conn.execute("UPDATE projects SET is_default = 0, updated_at = ?, revision = revision + 1 WHERE is_default = 1", (now,))
            conn.execute("UPDATE projects SET is_default = 1, updated_at = ?, revision = revision + 1 WHERE id = ?", (now, project_id))
    return list_projects(db)


def list_projects(db: Database) -> list[Project]:
    """All projects, the default one first, then oldest first."""
    with db.read() as conn:
        rows = conn.execute(f"{_select_projects(conn)} ORDER BY p.is_default DESC, p.created_at, p.rowid").fetchall()
    return [_row_to_project(row) for row in rows]


def without_finished_namesakes(projects: list[Project]) -> list[Project]:
    """Leave out a finished project when an open one has the same name, so that name means the open one."""
    open_names = {project.name.strip().casefold() for project in projects if project.completed_at is None}
    return [project for project in projects if project.completed_at is None or project.name.strip().casefold() not in open_names]
