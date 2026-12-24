"""Lists of tasks sent by ChatGPT or Claude, kept until the user adds or dismisses them.

Submitting never writes a project or task. Add, Dismiss and Undo are the user's presses on
the BearPlans page; each is one transaction with a receipt, so a repeated press returns the
first result. Received text is untrusted data and is only ever stored and shown.
"""
from __future__ import annotations

import hashlib
import json
import sqlite3
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import date, datetime, timedelta
from typing import Any, Literal, TypeVar
from uuid import UUID, uuid4

from pydantic import BaseModel

from backend.domain.errors import InvalidInput
from backend.domain.planning import _create_placement_tx, _planned_date, _remove_placement_tx, _require_open_week
from backend.domain.projects import (
    Project, _clean_name, _create_project_tx, _row_to_project, default_project_id,
)
from backend.domain.tasks import (
    Task, _clean_deadline, _clean_estimate, _clean_notes, _clean_title, _create_task_tx,
    _delete_unused_task_tx, _task_use, require_deadline_not_past,
)
from backend.storage.db import Database, utc_now

MAX_TASKS = 50
MAX_WAITING = 20
REPEAT_WINDOW = timedelta(minutes=10)
UNDO_SHOWN_FOR = timedelta(hours=1)
UNKNOWN_CLIENT = "An AI app"
# What each app calls itself. Any other name is not shown, because an app can claim any name.
CLIENT_LABELS = {
    "claude-ai": "Claude", "claude-code": "Claude Code", "codex-mcp-client": "Codex",
    "local-agent-mode-bearplans": "Claude",  # The Claude app's Code tab adds the connector's name.
    "sophia": "ChatGPT",  # The user's ChatGPT assistant (user, 2026-12-23).
}
_TASK_FIELDS = ("title", "notes", "deadline", "estimate_minutes", "planned_date")
_NOTHING = "Nothing was changed."
_USED = f"This project or its tasks changed after you added them, so Undo is no longer available. {_NOTHING}"
_T = TypeVar("_T", bound=BaseModel)


class ProposedTask(BaseModel):
    title: str
    notes: str = ""
    deadline: date | None = None
    estimate_minutes: int | None = None
    planned_date: date | None = None


class Proposal(BaseModel):
    id: str
    client: str
    project_name: str | None  # None means the default project.
    project_matches: list[Project]
    tasks: list[ProposedTask]
    status: Literal["waiting", "added", "dismissed", "undone"]
    created_at: datetime
    decided_at: datetime | None


class AddResult(BaseModel):
    proposal: Proposal
    project: Project
    tasks: list[Task]


class Undoable(BaseModel):
    """A list added a short while ago whose tasks have not been used."""

    id: str
    project_name: str
    task_count: int


class ProposalConflict(InvalidInput):
    """The list was already decided, or its tasks have been used since."""


class ProposalNotFound(InvalidInput):
    def __init__(self) -> None:
        super().__init__("proposal_id", "This list no longer exists. Refresh the Inbox.")


# --------------------------------------------------------------------------- checking


def _sendable(text: str) -> str:
    """Half an emoji cannot be written to a reply."""
    return text.encode("utf-8", "replace").decode("utf-8")


def _since(moment: str, window: timedelta) -> str:
    return (datetime.fromisoformat(moment) - window).isoformat(timespec="microseconds").replace("+00:00", "Z")


@contextmanager
def _naming(index: int, title: object) -> Iterator[None]:
    """Say which task a refusal is about, so the AI app or the user can correct it."""
    try:
        yield
    except InvalidInput as exc:
        name = f" ({_sendable(title.strip()[:60])})" if isinstance(title, str) and title.strip() else ""
        raise InvalidInput(f"tasks[{index}].{exc.field}", f"Task {index + 1}{name}: {exc.message}") from None


def _clean_task(value: object) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise InvalidInput("title", "Send each task with a title.")
    for name in value:
        if name not in _TASK_FIELDS:
            raise InvalidInput(_sendable(str(name)[:60]), f"Use only {', '.join(_TASK_FIELDS)}.")
    planned = value.get("planned_date")
    return {
        "title": _clean_title(value.get("title", "")), "notes": _clean_notes(value.get("notes")),
        "deadline": _clean_deadline(value.get("deadline")), "estimate_minutes": _clean_estimate(value.get("estimate_minutes")),
        "planned_date": _planned_date(planned) if planned is not None else None,
    }


def _require_current(conn: sqlite3.Connection, task: dict[str, Any], today: date) -> None:
    """Rules that can stop holding while a list waits."""
    require_deadline_not_past(task["deadline"], today)
    if task["planned_date"] is not None:
        _require_open_week(conn, task["planned_date"])


def _matches(conn: sqlite3.Connection, name: str | None) -> list[Project]:
    if name is None:
        return []
    rows = conn.execute("SELECT * FROM projects ORDER BY created_at, id").fetchall()
    return [_row_to_project(row) for row in rows if row["name"].casefold() == name.casefold()]


# --------------------------------------------------------------------------- reading


def _proposal(conn: sqlite3.Connection, row: sqlite3.Row) -> Proposal:
    return Proposal(
        id=row["id"], client=row["client"], project_name=row["project_name"],
        project_matches=_matches(conn, row["project_name"]), tasks=json.loads(row["tasks_json"]),
        status=row["status"], created_at=row["created_at"], decided_at=row["decided_at"],
    )


def _require(conn: sqlite3.Connection, proposal_id: object) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM ai_proposals WHERE id = ?", (str(proposal_id),)).fetchone()
    if row is None:
        raise ProposalNotFound()
    return row


def list_waiting(db: Database) -> list[Proposal]:
    """Lists waiting for the user, newest first."""
    with db.read() as conn:
        rows = conn.execute("SELECT * FROM ai_proposals WHERE status = 'waiting' ORDER BY created_at DESC, id").fetchall()
        return [_proposal(conn, row) for row in rows]


def waiting_count(db: Database) -> int:
    with db.read() as conn:
        return conn.execute("SELECT count(*) FROM ai_proposals WHERE status = 'waiting'").fetchone()[0]


def list_undoable(db: Database, now: str | None = None) -> list[Undoable]:
    """Lists added in the last hour that can still be taken back, newest first."""
    found = []
    with db.read() as conn:
        rows = conn.execute("SELECT id, undo_json FROM ai_proposals WHERE status = 'added' AND decided_at >= ? ORDER BY decided_at DESC, id",
                            (_since(utc_now() if now is None else now, UNDO_SHOWN_FOR),)).fetchall()
        for row in rows:
            before = json.loads(row["undo_json"])
            try:
                _require_unused(conn, before)
                if any(_task_use(conn, task["id"], plans=False) for task in before["tasks"]):
                    continue
            except ProposalConflict:
                continue
            project = conn.execute("SELECT p.name FROM tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = ?", (before["tasks"][0]["id"],)).fetchone()
            found.append(Undoable(id=row["id"], project_name=project["name"], task_count=len(before["tasks"])))
    return found


# --------------------------------------------------------------------------- receiving


def submit(
    db: Database, client: object, project: object, tasks: object, *, today: date, now: str | None = None,
) -> tuple[Proposal, bool]:
    """Keep one list for review. True means the same list was already here or just added."""
    label = CLIENT_LABELS.get(client.strip().casefold(), UNKNOWN_CLIENT) if isinstance(client, str) else UNKNOWN_CLIENT
    name = None if project is None or project == "" else _clean_name(project)
    if not isinstance(tasks, list) or not 1 <= len(tasks) <= MAX_TASKS:
        raise InvalidInput("tasks", f"Send between 1 and {MAX_TASKS} tasks.")
    cleaned: list[dict[str, Any]] = []
    for index, task in enumerate(tasks):
        with _naming(index, task.get("title") if isinstance(task, dict) else None):
            cleaned.append(_clean_task(task))
    content = json.dumps([name, cleaned], sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    digest = hashlib.sha256(content.encode("utf-8")).hexdigest()
    moment = utc_now() if now is None else now
    with db.write() as conn:
        since = _since(moment, REPEAT_WINDOW)
        prior = conn.execute(
            "SELECT * FROM ai_proposals WHERE content_hash = ? AND (status = 'waiting' OR (status = 'added' AND decided_at >= ?))"
            " ORDER BY status = 'waiting' DESC, created_at DESC LIMIT 1", (digest, since),
        ).fetchone()
        if prior is not None:
            return _proposal(conn, prior), True
        for index, task in enumerate(cleaned):
            with _naming(index, task["title"]):
                _require_current(conn, task, today)
        if conn.execute("SELECT count(*) FROM ai_proposals WHERE status = 'waiting'").fetchone()[0] >= MAX_WAITING:
            raise InvalidInput("tasks", f"{MAX_WAITING} lists are already waiting in the BearPlans Inbox. Add or dismiss some there first.")
        proposal_id = str(uuid4())
        conn.execute(
            "INSERT INTO ai_proposals (id, client, project_name, tasks_json, content_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (proposal_id, label, name, json.dumps(cleaned, ensure_ascii=False), digest, moment),
        )
        return _proposal(conn, _require(conn, proposal_id)), False


# --------------------------------------------------------------------------- the user's presses


def _run(
    db: Database, proposal_id: str, operation_id: object, kind: str, values: dict[str, Any],
    result_type: type[_T], change: Callable[[sqlite3.Connection, sqlite3.Row], _T],
) -> _T:
    """Apply one press with its receipt, or return the receipt already saved for it."""
    try:
        if not isinstance(operation_id, str) or str(UUID(operation_id)) != operation_id:
            raise ValueError
    except ValueError:
        raise InvalidInput("operation_id", "Use a valid unique operation ID and keep it when retrying.") from None
    data = json.dumps([kind, proposal_id, values], sort_keys=True, separators=(",", ":"))
    fingerprint = hashlib.sha256(data.encode("utf-8")).hexdigest()
    with db.write() as conn:
        prior = conn.execute(
            "SELECT fingerprint, result_json FROM ai_proposal_operations WHERE operation_id = ?", (operation_id,),
        ).fetchone()
        if prior is not None:
            if prior["fingerprint"] != fingerprint:
                raise ProposalConflict("operation_id", f"This save was already used for a different change. {_NOTHING}")
            return result_type.model_validate_json(prior["result_json"])
        result = change(conn, _require(conn, proposal_id))
        conn.execute(
            "INSERT INTO ai_proposal_operations (operation_id, proposal_id, kind, fingerprint, result_json, created_at)"
            " VALUES (?, ?, ?, ?, ?, ?)", (operation_id, proposal_id, kind, fingerprint, result.model_dump_json(), utc_now()),
        )
        return result


def _require_waiting(row: sqlite3.Row) -> None:
    if row["status"] != "waiting":
        raise ProposalConflict("status", f"This list was already {row['status']}. {_NOTHING}")


def _decide(conn: sqlite3.Connection, proposal_id: str, status: str, undo: dict[str, Any] | None = None) -> Proposal:
    conn.execute("UPDATE ai_proposals SET status = ?, decided_at = ?, undo_json = ? WHERE id = ?",
                 (status, utc_now(), None if undo is None else json.dumps(undo), proposal_id))
    return _proposal(conn, _require(conn, proposal_id))


def add(
    db: Database, proposal_id: str, operation_id: str, selected: list[int], *,
    project_id: str | None = None, today: date,
) -> AddResult:
    """Save the project and the ticked tasks together, or nothing at all."""
    if (not isinstance(selected, list) or not selected or len(set(selected)) != len(selected)
            or any(isinstance(index, bool) or not isinstance(index, int) for index in selected)):
        raise InvalidInput("selected", "Choose at least one task to add.")
    chosen = sorted(selected)

    def change(conn: sqlite3.Connection, row: sqlite3.Row) -> AddResult:
        _require_waiting(row)
        proposed = json.loads(row["tasks_json"])
        if chosen[0] < 0 or chosen[-1] >= len(proposed):
            raise InvalidInput("selected", "This list does not have that task. Refresh the Inbox.")
        project, created = _destination(conn, row["project_name"], project_id)
        tasks: list[Task] = []
        undo: dict[str, Any] = {"project": {"id": project.id, "revision": project.revision} if created else None, "tasks": []}
        for index in chosen:
            item = proposed[index]
            with _naming(index, item["title"]):
                _require_current(conn, item, today)
                task = _create_task_tx(conn, item["title"], project_id=project.id, notes=item["notes"],
                                       deadline=item["deadline"], estimate_minutes=item["estimate_minutes"])
                placement = None if item["planned_date"] is None else _create_placement_tx(conn, task.id, item["planned_date"])
            tasks.append(task)
            undo["tasks"].append({"id": task.id, "revision": task.revision, "placement": None if placement is None else {
                "id": placement.id, "revision": placement.revision}})
        return AddResult(proposal=_decide(conn, proposal_id, "added", undo), project=project, tasks=tasks)

    return _run(db, proposal_id, operation_id, "add", {"selected": chosen, "project_id": project_id}, AddResult, change)


def _destination(conn: sqlite3.Connection, name: str | None, project_id: str | None) -> tuple[Project, bool]:
    """The project to use, and whether it was just created."""
    if name is None:
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (default_project_id(conn),)).fetchone()
        found = [_row_to_project(row)]
    else:
        found = _matches(conn, name)
    if project_id is not None:
        found = [project for project in found if project.id == project_id]
        if not found:
            raise InvalidInput("project_id", "That project no longer has this name. Refresh the Inbox and choose again.")
    if len(found) > 1:
        raise InvalidInput("project_id", "Two projects have this name. Choose which one to use.")
    return (found[0], False) if found else (_create_project_tx(conn, name), True)


def dismiss(db: Database, proposal_id: str, operation_id: str) -> Proposal:
    def change(conn: sqlite3.Connection, row: sqlite3.Row) -> Proposal:
        _require_waiting(row)
        return _decide(conn, proposal_id, "dismissed")

    return _run(db, proposal_id, operation_id, "dismiss", {}, Proposal, change)


def undo(db: Database, proposal_id: str, operation_id: str) -> Proposal:
    """Take back everything Add saved, unless any of it has been changed or used since."""
    def change(conn: sqlite3.Connection, row: sqlite3.Row) -> Proposal:
        if row["status"] != "added":
            raise ProposalConflict("status", f"This list is {row['status']}, so there is nothing to undo. {_NOTHING}")
        before = json.loads(row["undo_json"])
        _require_unused(conn, before)
        _require_google_idle(conn, before)
        for task in before["tasks"]:
            if task["placement"] is not None:
                _remove_placement_tx(conn, task["placement"]["id"])
            _delete_unused_task_tx(conn, task["id"])
        if before["project"] is not None:
            _delete_empty_project(conn, before["project"]["id"])
        return _decide(conn, proposal_id, "undone")

    return _run(db, proposal_id, operation_id, "undo", {}, Proposal, change)


def _require_unused(conn: sqlite3.Connection, before: dict[str, Any]) -> None:
    if before["project"] is not None:
        _require_same(conn, "projects", before["project"])
        held = {row["id"] for row in conn.execute("SELECT id FROM tasks WHERE project_id = ?", (before["project"]["id"],))}
        if held - {task["id"] for task in before["tasks"]}:
            raise ProposalConflict("undo", _USED)
    for task in before["tasks"]:
        _require_same(conn, "tasks", task)
        planned = [row["id"] for row in conn.execute("SELECT id FROM planned_items WHERE task_id = ?", (task["id"],))]
        if planned != ([] if task["placement"] is None else [task["placement"]["id"]]):
            raise ProposalConflict("undo", _USED)
        if task["placement"] is not None:
            _require_same(conn, "planned_items", task["placement"])
            # A time planned for the day has its own revision.
            if conn.execute("SELECT 1 FROM dayplan_blocks WHERE placement_id = ? AND start_minute IS NOT NULL", (task["placement"]["id"],)).fetchone():
                raise ProposalConflict("undo", _USED)


def _require_google_idle(conn: sqlite3.Connection, before: dict[str, Any]) -> None:
    """Removing a task while Google is creating it would leave the sync waiting for a review."""
    ids = [task["id"] for task in before["tasks"]] + ([before["project"]["id"]] if before["project"] else [])
    sending = {row["local_id"] for row in conn.execute("SELECT local_id FROM google_create_intents WHERE resource_kind IN ('task', 'task_list')")}
    if sending.intersection(ids):
        raise ProposalConflict("undo", f"Google has not confirmed one of these tasks yet. Try Undo again in a moment. If this stays, open Google Calendar in Settings and review it there. {_NOTHING}")


def _require_same(conn: sqlite3.Connection, table: str, saved: dict[str, Any]) -> None:
    row = conn.execute(f"SELECT revision FROM {table} WHERE id = ?", (saved["id"],)).fetchone()
    if row is None or row["revision"] != saved["revision"]:
        raise ProposalConflict("undo", _USED)


def _delete_empty_project(conn: sqlite3.Connection, project_id: str) -> None:
    for sql in ("SELECT 1 FROM tasks WHERE project_id = ? LIMIT 1", "SELECT 1 FROM source_courses WHERE project_id = ? LIMIT 1"):
        if conn.execute(sql, (project_id,)).fetchone():
            raise ProposalConflict("undo", f"The project now holds other work, so Undo is no longer available. {_NOTHING}")
    conn.execute("DELETE FROM projects WHERE id = ? AND is_default = 0", (project_id,))
