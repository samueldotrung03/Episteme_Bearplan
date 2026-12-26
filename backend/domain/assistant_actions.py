"""Assistant actions: proposed during inference, applied only by explicit user request.

Model tool calls never mutate. A proposal records normalized arguments and the
revisions it was based on. Applying rechecks those revisions in the same
serialized transaction as the change and its immutable receipt, so a stale
proposal cannot overwrite newer work and a retried request replays the original
result. Undo restores the recorded before-state only while the target is still
exactly as the action left it. Timer actions reuse TimerService replay and have
no Undo: saved time and rewards follow the timer rules, so Track remains the
place to change them. Week carryover applies the reviewed End Week carryover
(same weekday next week, user rule 2026-11-01); its Undo removes the carried
plans only while every one is untouched. Project actions create, finish or reopen
one whole project and always have a card of their own.
"""
from __future__ import annotations

import hashlib
import json
import sqlite3
from collections.abc import Callable, Collection
from datetime import date
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, ValidationError

from backend.domain.assistant_cards import Card, CardStore
from backend.domain.assistant_pages import apply_page_action, is_page_proposal
from backend.domain.errors import InvalidInput
from backend.domain.planning import (
    PlacementConflict, WeekConflict, _create_placement_tx, _move_placement_tx, _placement_state, _remove_placement_tx, _require_placement,
    _restore_placement_tx, _set_position_tx, _set_placement_time_tx, week_bounds,
)
from backend.domain.projects import ProjectConflict, _clean_name, _create_project_tx, _delete_unused_project_tx, _read_project
from backend.domain.request_words import clock_words
from backend.domain.tasks import (
    _clean_deadline, _create_task_tx, _delete_unused_task_tx, _finish_project_tx, _project_countdown, _read_task, _reopen_project_tx,
    _require_task, _set_completion_tx, _update_task_tx, finish_preview, require_deadline_not_past,
)
from backend.domain.timer import TimerService
from backend.storage.db import Database, utc_now

TASK_KINDS = ("create_task", "update_task", "assign_task_date", "complete_task", "remove_from_day", "set_start_time")
LIST_KIND = "change_list"
MAX_LISTED = 5
GOAL_ROWS = 20  # most rows saved from one goal card
TIMER_KINDS = ("start_timer", "pause_timer", "resume_timer", "finish_timer")
WEEK_KINDS = ("carry_over_week",)
PROJECT_KINDS = ("create_project", "finish_project", "reopen_project")
MAX_CARRY = 50
MAX_NAMED_DAYS = 3
MAX_PLANNED_DAYS = 400
EDITABLE = ("title", "notes", "deadline", "estimate_minutes")


class ActionConflict(InvalidInput):
    """The reviewed proposal or applied action no longer matches saved records."""


class RowProblem(str):
    """Why one row of a goal card can no longer be saved; leaving that row out lets the rest be saved."""


class Arguments(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class CreateTaskArguments(Arguments):
    title: str = Field(min_length=1, max_length=200)
    project_id: str | None = Field(default=None, max_length=100)
    parent_id: str | None = Field(default=None, max_length=100)
    notes: str | None = Field(default=None, max_length=2000)
    deadline: str | None = Field(default=None, max_length=10)
    estimate_minutes: int | None = Field(default=None, ge=1, le=10080)
    # Saved with the task in one change, like the app's task form (A-02).
    planned_date: str | None = Field(default=None, min_length=10, max_length=10)
    start_time: str | None = Field(default=None, min_length=5, max_length=5)


class UpdateTaskArguments(Arguments):
    task_id: str = Field(min_length=1, max_length=100)
    title: str | None = Field(default=None, min_length=1, max_length=200)
    notes: str | None = Field(default=None, max_length=2000)
    deadline: str | None = Field(default=None, max_length=10)
    estimate_minutes: int | None = Field(default=None, ge=1, le=10080)


class AssignDateArguments(Arguments):
    task_id: str = Field(min_length=1, max_length=100)
    date: str = Field(min_length=10, max_length=10)
    # Set by code when the user asked to move one planned day instead of adding another.
    placement_id: str | None = Field(default=None, min_length=1, max_length=100)
    start_time: str | None = Field(default=None, min_length=5, max_length=5)


class RemoveFromDayArguments(Arguments):
    task_id: str = Field(min_length=1, max_length=100)
    placement_id: str = Field(min_length=1, max_length=100)


class StartTimeArguments(RemoveFromDayArguments):
    start_time: str = Field(min_length=5, max_length=5)


class CompleteTaskArguments(Arguments):
    task_id: str = Field(min_length=1, max_length=100)
    complete: bool = True


class StartTimerArguments(Arguments):
    task_id: str = Field(min_length=1, max_length=100)
    duration_minutes: int = Field(ge=1, le=180)


class CarrySelection(Arguments):
    task_id: str = Field(min_length=1, max_length=100)
    planned_date: str = Field(min_length=10, max_length=10)


class CarryOverArguments(Arguments):
    week_start: str = Field(min_length=10, max_length=10)
    # Filled by code when proposing: every eligible task on its same-weekday date.
    selections: list[CarrySelection] | None = Field(default=None, min_length=1, max_length=MAX_CARRY)


class CreateProjectArguments(Arguments):
    name: str = Field(min_length=1, max_length=2000)  # _clean_name sets the real limit and explains it.


class ProjectArguments(Arguments):
    project_id: str = Field(min_length=1, max_length=100)


ACTION_MODELS: dict[str, tuple[type[Arguments], str]] = {
    "create_task": (CreateTaskArguments, "Propose a new task, or a subtask with parent_id, optionally planned on planned_date (YYYY-MM-DD). Omit project_id for the default project. Not applied until the user presses Apply."),
    "update_task": (UpdateTaskArguments, "Propose editing title, notes, deadline (YYYY-MM-DD) or estimate of one task by exact ID. Include only fields to change; null clears notes/deadline/estimate. Not applied until the user presses Apply."),
    "assign_task_date": (AssignDateArguments, "Propose planning one incomplete leaf task by exact ID on a date (YYYY-MM-DD) in an open week. With placement_id, move that planned day instead. Not applied until the user presses Apply."),
    "complete_task": (CompleteTaskArguments, "Propose marking one leaf task by exact ID complete (or complete=false to reopen). Parents complete through subtasks. Not applied until the user presses Apply."),
    "remove_from_day": (RemoveFromDayArguments, "Propose taking one task off one planned day in an open week. The task stays. Not applied until the user presses Apply."),
    "set_start_time": (StartTimeArguments, "Propose a start time (HH:MM, 24-hour) for one planned day. Not applied until the user presses Apply."),
    "start_timer": (StartTimerArguments, "Propose starting a countdown of 1–180 minutes on one incomplete leaf task by exact ID. Not applied until the user presses Apply."),
    "pause_timer": (Arguments, "Propose pausing the running countdown. Not applied until the user presses Apply."),
    "resume_timer": (Arguments, "Propose resuming the paused countdown. Not applied until the user presses Apply."),
    "finish_timer": (Arguments, "Propose stopping and saving the current running or paused countdown. Not applied until the user presses Apply."),
    "carry_over_week": (CarryOverArguments, "Propose carrying a closed week's unfinished work to the same weekday next week. Not applied until the user presses Apply."),
    "create_project": (CreateProjectArguments, "Propose a new, empty project. Not applied until the user presses Apply."),
    "finish_project": (ProjectArguments, "Propose finishing one project by exact ID, which marks its open tasks done. Not applied until the user presses Apply."),
    "reopen_project": (ProjectArguments, "Propose reopening one finished project by exact ID. Not applied until the user presses Apply."),
}


class Expected(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    tasks: dict[str, StrictInt] = Field(default_factory=dict, max_length=3)
    session_id: str | None = Field(default=None, max_length=36)
    session_revision: StrictInt | None = None
    preview_token: str | None = Field(default=None, max_length=64)
    placements: dict[str, StrictInt] = Field(default_factory=dict, max_length=MAX_PLANNED_DAYS)
    projects: dict[str, StrictInt] = Field(default_factory=dict, max_length=1)


class Proposal(BaseModel):
    """What the browser sends back to apply. Summary/preview are display-only and excluded."""
    model_config = ConfigDict(extra="ignore", strict=True)
    kind: Literal["create_task", "update_task", "assign_task_date", "complete_task",
                  "start_timer", "pause_timer", "resume_timer", "finish_timer", "carry_over_week", "remove_from_day", "set_start_time", "change_list",
                  "create_project", "finish_project", "reopen_project"]
    arguments: dict[str, Any]
    expected: Expected


def action_schemas() -> list[dict]:
    return [{"type": "function", "function": {"name": name, "description": description,
             "parameters": model.model_json_schema()}} for name, (model, description) in ACTION_MODELS.items()]


def _arguments(kind: str, raw: object) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise InvalidInput("arguments", "Action arguments must be an object.")
    model = ACTION_MODELS[kind][0]
    try:
        parsed = model.model_validate(raw)
    except ValidationError as exc:
        first = exc.errors()[0]
        field = ".".join(str(part) for part in first["loc"]) or "arguments"
        raise InvalidInput(field, f"Invalid {field}: {first['msg']}. Nothing was changed.") from None
    if kind == "update_task":
        values = parsed.model_dump(exclude_unset=True)
        if len(values) < 2:
            raise InvalidInput("arguments", "Choose at least one field to change. Nothing was changed.")
        if "title" in values and values["title"] is None:
            raise InvalidInput("title", "A task title cannot be cleared.")
        return values
    return parsed.model_dump(exclude_none=kind in ("create_task", "carry_over_week", "assign_task_date"))


def _key(value: object, field: str = "operation_id") -> str:
    try:
        if not isinstance(value, str):
            raise ValueError
        return str(UUID(value))
    except ValueError:
        raise InvalidInput(field, "Use a new UUID for this request and keep it when retrying.") from None


def _reviewed(expected: Expected) -> dict[str, Any]:
    """The reviewed revisions as fingerprinted. Receipts saved before project actions existed must still replay."""
    values = expected.model_dump()
    if not values["projects"]:
        del values["projects"]
    return values


def _fingerprint(proposal: Proposal, arguments: dict[str, Any]) -> str:
    expected = _reviewed(proposal.expected)
    if not expected["placements"]:
        del expected["placements"]  # Receipts saved before moves existed must still replay.
    body = {"kind": proposal.kind, "arguments": arguments, "expected": expected}
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _task_view(conn: sqlite3.Connection, task_id: str) -> dict[str, Any]:
    task = _read_task(conn, task_id)
    project = conn.execute("SELECT name FROM projects WHERE id = ?", (task.project_id,)).fetchone()
    parent = conn.execute("SELECT title FROM tasks WHERE id = ?", (task.parent_id,)).fetchone() if task.parent_id else None
    return {**task.model_dump(mode="json"), "project_name": project["name"] if project else "",
            "parent_title": parent["title"] if parent else None}


def _check_expected(conn: sqlite3.Connection, kind: str, args: dict[str, Any], expected: Expected) -> None:
    """Refuse a card whose task or planned days are not exactly as reviewed, or that omits what it was reviewed against."""
    target = args.get("task_id")
    if set(expected.tasks) != ({target} if target else set()):
        raise InvalidInput("expected", "This proposal lacks its reviewed task. Ask again; nothing was changed.")
    for task_id, revision in expected.tasks.items():
        row = conn.execute("SELECT revision, title FROM tasks WHERE id = ?", (task_id,)).fetchone()
        if row is None:
            raise ActionConflict("task_id", "A task in this proposal no longer exists. Ask again; nothing was changed.")
        if row["revision"] != revision:
            raise ActionConflict("revision", f'"{row["title"]}" changed after this proposal was prepared. '
                                 "Ask again to review its current state; nothing was changed.")
    if expected.placements != _reviewed_days(conn, kind, args):
        raise ActionConflict("placement_id", "The planned day changed after this proposal was prepared. "
                             "Ask again to review the current plan; nothing was changed.")


def _reviewed_days(conn: sqlite3.Connection, kind: str, args: dict[str, Any]) -> dict[str, int]:
    """The planned days a card names: the one it moves, or every other day the task stays planned on."""
    if kind not in ("assign_task_date", "remove_from_day", "set_start_time"):
        return {}
    days = {placement_id: revision for _, placement_id, revision in open_planned_days(conn, args["task_id"])}
    moving = args.get("placement_id")
    if moving is None:
        return days
    return {moving: days[moving]} if moving in days else {}


def _summary(kind: str, args: dict[str, Any], task: dict[str, Any] | None) -> str:
    title = f'"{task["title"]}"{_where(task)}' if task else "the task"
    if kind == "create_task":
        where = f' under "{task["parent_title"]}"' if task and task.get("parent_title") else ""
        project = f' in {task["project_name"]}' if task and task.get("project_name") else ""
        due = f", due {_day(args['deadline'])}" if args.get("deadline") else ""
        estimate = f", estimate {args['estimate_minutes']} min" if args.get("estimate_minutes") else ""
        notes = ", with notes" if args.get("notes") else ""
        planned = f", planned {_day(args['planned_date'])}{_at(args)}" if args.get("planned_date") else ""
        return f'Create task "{args["title"]}"{where}{project}{planned}{due}{estimate}{notes}'
    if kind == "update_task":
        # Notes are described as saved, because blank space around them is trimmed.
        saved = {**args, **({"notes": task["notes"]} if task and "notes" in args else {})}
        changes = ", ".join(_change(name, saved[name], (task or {}).get("notes_before") or "") for name in EDITABLE if name in args)
        return f"Edit {title}: {changes}"
    if kind == "assign_task_date":
        if args.get("placement_id"):
            source = f" from {_day(task['moved_from'])}" if task and task.get("moved_from") else ""
            return f"Move {title}{source} to {_day(args['date'])}{_at(args)}"
        others = (task or {}).get("also_planned") or []
        more = f" and {len(others) - MAX_NAMED_DAYS} more" if len(others) > MAX_NAMED_DAYS else ""
        stays = f"; it also stays planned on {', '.join(map(_day, others[:MAX_NAMED_DAYS]))}{more}" if others else ""
        return f"Plan {title} on {_day(args['date'])}{_at(args)}{stays}"
    if kind == "remove_from_day":
        return f"Take {title} off {_day(task['planned_on'])}. The task itself stays"
    if kind == "set_start_time":
        before = f" (was {clock_words(task['time_before'])})" if task.get("time_before") else ""
        return f"Start {title} at {clock_words(args['start_time'])} on {_day(task['planned_on'])}{before}"
    if kind == "complete_task":
        summary = f"{'Mark' if args['complete'] else 'Reopen'} {title}{' complete' if args['complete'] else ''}"
        if args['complete']:
            summary += "; finish any active timer for this task and save confirmed time. Undo reopens the task only"
        return summary
    if kind == "start_timer":
        return f"Start a {args['duration_minutes']}-minute countdown for {title}"
    if kind == "resume_timer":
        return f"Resume the paused countdown for {title}"
    return f"{'Pause the current' if kind == 'pause_timer' else 'Stop and save the'} countdown for {title}"


def _at(args: dict[str, Any]) -> str:
    return f" at {clock_words(args['start_time'])}" if args.get("start_time") else ""


def _change(name: str, value: Any, notes_before: str) -> str:
    """One edited field for the card, saying whether existing notes are kept or replaced."""
    label = name.replace("_", " ")
    if value is None or value == "":
        return f"{label} → cleared"
    if name == "deadline":
        return f"{label} → {_day(value)}"
    if name == "notes" and value == notes_before:
        return "notes stay the same"
    if name == "notes" and notes_before:
        if value.startswith((f"{notes_before}\n", f"{notes_before}\r\n")):
            return f"add to notes: {value[len(notes_before):].strip()} (existing notes are kept)"
        return f"{label} → {value} (replaces the existing notes)"
    return f"{label} → {value}"


def _where(task: dict[str, Any]) -> str:
    """Name an existing task's project (and parent) so duplicates are told apart on the card."""
    place = " / ".join(part for part in (task.get("project_name"), task.get("parent_title")) if part)
    return f" ({place})" if place else ""


def _before(result: dict[str, Any]) -> dict[str, Any]:
    """The task as the user knew it, with the earlier state a summary names."""
    before = result.get("before", {})
    return {**result["task"], **{k: v for k, v in before.items() if k == "title"}, "notes_before": before.get("notes"),
            "moved_from": result.get("moved_from"), "also_planned": result.get("also_planned"),
            "planned_on": result.get("planned_on"), "time_before": result.get("time_before")}


def _day(value: str) -> str:
    """Show the weekday beside a date so the reviewed day is unmistakable."""
    try:
        return f"{date.fromisoformat(value).strftime('%a')} {value}"
    except ValueError:
        return value


def _today() -> date:
    from backend.domain.calendar import application_today

    return application_today()[0]


class _DryRun(Exception):
    def __init__(self, value: Any) -> None:
        self.value = value


def _apply_task_kind(conn: sqlite3.Connection, kind: str, args: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """Run one task action through shared domain helpers; return its result and Undo record."""
    if kind == "create_task":
        require_deadline_not_past(_clean_deadline(args.get("deadline")), _today())
        task = _create_task_tx(conn, args["title"], project_id=args.get("project_id"), parent_id=args.get("parent_id"),
                               notes=args.get("notes"), deadline=args.get("deadline"),
                               estimate_minutes=args.get("estimate_minutes"))
        undo = {"task_id": task.id, "after_revision": task.revision}
        if args.get("planned_date") is None:
            return {"task": _task_view(conn, task.id)}, undo
        # One change: the task and its planned day are saved, and undone, together.
        placement = _create_placement_tx(conn, task.id, args["planned_date"])
        if args.get("start_time"):
            placement = _set_placement_time_tx(conn, placement.id, args["start_time"])
        return {"task": _task_view(conn, task.id), "placement": placement.model_dump(mode="json")}, {
            **undo, "placement_id": placement.id, "placement_after_revision": placement.revision}
    if kind == "update_task":
        before = _task_view(conn, args["task_id"])
        fields = {name: args[name] for name in EDITABLE if name in args}
        if "deadline" in fields:
            require_deadline_not_past(_clean_deadline(fields["deadline"]), _today(), current=before["deadline"])
        task = _update_task_tx(conn, args["task_id"], fields)
        restore = {name: before[name] for name in fields}
        return {"task": _task_view(conn, task.id), "before": restore}, {
            "task_id": task.id, "after_revision": task.revision, "before": restore}
    if kind == "create_task" and args.get("start_time"):
        raise InvalidInput("start_time", "A start time needs a planned day.")
    if kind in ("remove_from_day", "set_start_time"):
        source = _require_placement(conn, args["placement_id"])
        if source["task_id"] != args["task_id"]:
            raise InvalidInput("placement_id", "That planned day belongs to a different task. Ask again; nothing was changed.")
        shown = {"task": _task_view(conn, args["task_id"]), "planned_on": source["planned_date"]}
        if kind == "remove_from_day":
            state = _placement_state(conn, source["id"])
            _remove_placement_tx(conn, source["id"])
            return shown, {"removed": state}
        if source["start_time"] == args["start_time"]:
            raise InvalidInput("start_time", f"It already starts at {clock_words(args['start_time'])} that day. Nothing needs to change.")
        placement = _set_placement_time_tx(conn, source["id"], args["start_time"])
        return {**shown, "placement": placement.model_dump(mode="json"), "time_before": source["start_time"]}, {
            "placement_id": placement.id, "after_revision": placement.revision, "before_time": source["start_time"]}
    if kind == "assign_task_date" and _require_task(conn, args["task_id"])["completed_at"] is not None:
        raise InvalidInput("task_id", "This task is complete. Reopen it before planning it. Nothing was changed.")
    if kind == "assign_task_date" and args.get("placement_id"):
        source = _require_placement(conn, args["placement_id"])
        if source["task_id"] != args["task_id"]:
            raise InvalidInput("placement_id", "That planned day belongs to a different task. Ask again; nothing was changed.")
        if source["planned_date"] == args["date"]:
            raise PlacementConflict(args["date"])
        place = _placement_state(conn, source["id"])["position"]
        placement = _move_placement_tx(conn, source["id"], args["date"])
        timed = {"before_time": source["start_time"]} if args.get("start_time") else {}
        if timed:
            placement = _set_placement_time_tx(conn, source["id"], args["start_time"])
        return {"task": _task_view(conn, args["task_id"]), "placement": placement.model_dump(mode="json"),
                "moved_from": source["planned_date"]}, {
            "placement_id": placement.id, "after_revision": placement.revision, "before_date": source["planned_date"], "before_position": place, **timed}
    if kind == "assign_task_date":
        others = [day for day, _, _ in open_planned_days(conn, args["task_id"])]
        placement = _create_placement_tx(conn, args["task_id"], args["date"])
        if args.get("start_time"):
            placement = _set_placement_time_tx(conn, placement.id, args["start_time"])
        return {"task": _task_view(conn, args["task_id"]), "placement": placement.model_dump(mode="json"),
                **({"also_planned": others} if others else {})}, {
            "placement_id": placement.id, "after_revision": placement.revision}
    row = _require_task(conn, args["task_id"])
    task = _set_completion_tx(conn, args["task_id"], args["complete"])
    return {"task": _task_view(conn, task.id)}, {
        "task_id": task.id, "after_revision": task.revision, "before_completed_at": row["completed_at"]}


def _expected_for(conn: sqlite3.Connection, kind: str, args: dict[str, Any]) -> dict[str, int]:
    # A new subtask is validated against its parent at apply time; pinning the
    # parent's revision would make sibling proposals stale one another.
    if kind == "create_task":
        return {}
    return {args["task_id"]: _require_task(conn, args["task_id"])["revision"]}


def open_planned_days(conn: sqlite3.Connection, task_id: str) -> list[tuple[str, str, int]]:
    """A task's planned days in open weeks as (date, placement ID, revision), earliest first."""
    closed = {row["week_start"] for row in conn.execute("SELECT week_start FROM closed_weeks")}
    rows = conn.execute("SELECT planned_date, id, revision FROM planned_items WHERE task_id = ? ORDER BY planned_date", (task_id,))
    return [(row["planned_date"], row["id"], row["revision"]) for row in rows.fetchall()
            if week_bounds(row["planned_date"])[0].isoformat() not in closed]


def _carry_selections(conn: sqlite3.Connection, monday: date) -> list[dict[str, str]]:
    """Every eligible unfinished task on the same weekday next week; blocked with a reason otherwise."""
    from backend.domain.weeks import _carryover_options, _closed_week

    if _closed_week(conn, monday.isoformat()) is None:
        raise InvalidInput("week", f"The week of {_day(monday.isoformat())} is still open. Close it first: in Plan, "
                           "choose End Week, review and close it, and the carryover choices open next. Nothing was changed.")
    options = _carryover_options(conn, monday)
    chosen = [{"task_id": c.task_id, "planned_date": c.suggested_date.isoformat()}
              for c in options.candidates if c.eligible and c.suggested_date is not None]
    if not chosen:
        skipped = len(options.candidates)
        reason = (f" {skipped} unfinished task{'s' if skipped != 1 else ''} cannot carry over; see Carry unfinished work in Plan for why."
                  if skipped else "")
        raise InvalidInput("week", f"No unfinished work from the week of {_day(monday.isoformat())} can carry over.{reason} Nothing was changed.")
    if len(chosen) > MAX_CARRY:
        raise InvalidInput("week", f"More than {MAX_CARRY} tasks would carry over. Use Carry unfinished work in Plan. Nothing was changed.")
    return sorted(chosen, key=lambda item: item["task_id"])


def _week_summary(monday: str, items: list[dict[str, Any]], skipped: int = 0) -> str:
    """Short card title; the card lists each task's move from preview.items."""
    count = f"{len(items)} unfinished task{'s' if len(items) != 1 else ''}"
    left = f" ({skipped} cannot carry over)" if skipped else ""
    return f"Carry {count} from the week of {_day(monday)} to the same weekday next week{left}"


def _apply_week_kind(conn: sqlite3.Connection, key: str, args: dict[str, Any],
                     preview_token: str | None) -> tuple[dict[str, Any], dict[str, Any]]:
    """Reviewed carryover through the shared weeks helper, in the caller's transaction."""
    from backend.domain.weeks import _apply_carryover_tx, _selections

    if not args.get("selections") or preview_token is None:
        raise InvalidInput("proposal", "This carryover proposal is incomplete. Ask again; nothing was changed.")
    monday, _ = week_bounds(args["week_start"])
    try:
        result = _apply_carryover_tx(conn, monday, _selections(args["selections"]), preview_token, key)
    except WeekConflict as exc:
        raise ActionConflict(exc.field, exc.message) from None
    placements = [p.model_dump(mode="json") for p in result.placements]
    return {"placements": placements}, {"placements": [{"id": p["id"], "after_revision": p["revision"]} for p in placements]}


def _propose_week(db: Database, kind: str, args: dict[str, Any]) -> dict[str, Any]:
    from backend.domain.weeks import _carryover_preview, _carryover_options

    monday, _ = week_bounds(args["week_start"])
    with db.read() as conn:
        conn.execute("BEGIN")
        selections = _carry_selections(conn, monday)
        preview = _carryover_preview(conn, monday, selections)
        skipped = sum(not c.eligible for c in _carryover_options(conn, monday).candidates)
    args = {"week_start": monday.isoformat(), "selections": selections}
    items = [{"task_id": item.task_id, "title": item.task.title, "project_name": item.project_name,
              "parent_title": item.parent_title, "planned_date": item.planned_date.isoformat(),
              "deadline": item.task.deadline.isoformat() if item.task.deadline else None} for item in preview.items]
    return {"kind": kind, "arguments": args,
            "expected": {"tasks": {}, "session_id": None, "session_revision": None, "preview_token": preview.preview_token},
            "summary": _week_summary(args["week_start"], items, skipped), "undoable": True, "preview": {"items": items}}


def _finish_summary(name: str, open_tasks: int, counting: bool) -> str:
    tasks = f" and mark its {f'{open_tasks} open tasks' if open_tasks > 1 else 'open task'} done" if open_tasks else ""
    timed = "; stop and save its countdown" if counting else ""
    return f'Finish project "{name}"{tasks}{timed}'


def _reopen_summary(name: str, reopened: int) -> str:
    tasks = f" and the {f'{reopened} tasks' if reopened > 1 else 'task'} that finishing it marked done" if reopened else ""
    return f'Reopen project "{name}"{tasks}'


def _propose_project(db: Database, timer: TimerService | None, kind: str, args: dict[str, Any]) -> dict[str, Any]:
    def card(arguments: dict[str, Any], summary: str, preview: dict[str, Any], **expected: Any) -> dict[str, Any]:
        return {"kind": kind, "arguments": arguments, "summary": summary, "undoable": kind != "reopen_project", "preview": preview,
                "expected": {"tasks": {}, "session_id": None, "session_revision": None, **expected}}

    if kind == "create_project":
        name = _clean_name(args["name"])
        return card({"name": name}, f'Create project "{name}"', {})
    project_id = args["project_id"]
    if kind == "reopen_project":
        try:
            with db.write() as conn:
                project = _read_project(conn, project_id)
                raise _DryRun((project, _reopen_project_tx(conn, project_id).reopened_tasks))
        except _DryRun as dry:
            project, reopened = dry.value
        if project.completed_at is None:
            raise InvalidInput("project_id", f"“{project.name}” is already open. Nothing needs to change.")
        return card(args, _reopen_summary(project.name, reopened), {}, projects={project_id: project.revision})
    if timer is None:
        raise InvalidInput("tool", "Finishing a project is unavailable in this service. Use Projects.")
    timer.get()  # Notices a countdown that ended or was interrupted since the last look.
    preview = finish_preview(db, project_id)
    if preview.project.completed_at is not None:
        raise InvalidInput("project_id", f"“{preview.project.name}” is already finished. Nothing needs to change.")
    if preview.open_ideas:
        ideas, them = ("1 idea that needs", "it") if preview.open_ideas == 1 else (f"{preview.open_ideas} ideas that need", "them")
        raise ActionConflict("project_id", f"“{preview.project.name}” still has {ideas} details. Finish or delete {them} in the "
                                           "project's Mindmap first, then finish the project.")
    with db.read() as conn:
        countdown = _project_countdown(conn, project_id)
    if countdown is not None and countdown["state"] == "needs_review":
        raise ActionConflict("session", f"Review the interrupted countdown on one of the tasks in “{preview.project.name}” in Track before finishing the project.")
    return card(args, _finish_summary(preview.project.name, len(preview.open_tasks), preview.countdown is not None),
                {"items": [task.model_dump() for task in preview.open_tasks],
                 "countdown": preview.countdown.model_dump() if preview.countdown else None, "completed": preview.completed, "total": preview.total},
                projects={project_id: preview.project.revision}, preview_token=preview.preview_token)


def _apply_project_kind(conn: sqlite3.Connection, timer: TimerService | None, kind: str, args: dict[str, Any],
                        expected: Expected) -> tuple[str, dict[str, Any], dict[str, Any] | None]:
    """The change's summary, result and Undo record, in the caller's transaction."""
    if kind == "create_project":
        project = _create_project_tx(conn, args["name"])
        return f'Create project "{project.name}"', {"project": project.model_dump(mode="json"), **_about_project(project.id)}, {
            "project_id": project.id, "after_revision": project.revision}
    project_id = args["project_id"]
    if set(expected.projects) != {project_id} or (kind == "finish_project" and expected.preview_token is None):
        raise InvalidInput("expected", "This proposal lacks its reviewed project. Ask again; nothing was changed.")
    if conn.execute("SELECT 1 FROM projects WHERE id = ?", (project_id,)).fetchone() is None:
        raise ActionConflict("project_id", "The project in this proposal no longer exists. Ask again; nothing was changed.")
    before = _read_project(conn, project_id)
    if before.revision != expected.projects[project_id] or (before.completed_at is None) != (kind == "finish_project"):
        raise ActionConflict("revision", f"“{before.name}” changed after this proposal was prepared. "
                                         "Ask again to review its current state; nothing was changed.")
    if kind == "reopen_project":
        reopened = _reopen_project_tx(conn, project_id)
        return _reopen_summary(before.name, reopened.reopened_tasks), {**reopened.model_dump(mode="json"), **_about_project(project_id)}, None
    if timer is None:
        raise InvalidInput("kind", "Finishing a project is unavailable in this service. Use Projects.")
    counting = _project_countdown(conn, project_id) is not None
    try:
        finished = _finish_project_tx(conn, project_id, expected.preview_token, timer.finish_completed_task)
    except ProjectConflict as exc:
        raise ActionConflict(exc.field, exc.message) from None
    undo: dict[str, Any] = {"project_id": project_id, "after_revision": finished.project.revision}
    if counting:
        undo["undone"] = f"Undid: {_finish_summary(before.name, finished.completed_tasks, False)}. Its countdown stays stopped and saved"
    return _finish_summary(before.name, finished.completed_tasks, counting), {**finished.model_dump(mode="json"), **_about_project(project_id)}, undo


def _about_project(project_id: str) -> dict[str, Any]:
    """What "it" means after this change is applied."""
    return {"focus": {"area": "projects", "ids": [project_id]}}


def _undo_project(conn: sqlite3.Connection, kind: str, undo: dict[str, Any]) -> dict[str, Any]:
    """Reopen the finished project, or remove the created one while nothing uses it."""
    project_id = undo["project_id"]
    row = conn.execute("SELECT revision FROM projects WHERE id = ?", (project_id,)).fetchone()
    if row is None:
        raise ActionConflict("undo", "The project no longer exists, so this change cannot be undone. Nothing was changed.")
    if row["revision"] != undo["after_revision"]:
        raise ActionConflict("undo", "The project changed after this action, so it cannot be undone here. Nothing was changed. Use Projects instead.")
    if kind == "finish_project":
        said = {"summary": undo["undone"]} if "undone" in undo else {}
        return {"project": _reopen_project_tx(conn, project_id).project.model_dump(mode="json"), **said}
    try:
        _delete_unused_project_tx(conn, project_id)
    except ProjectConflict as exc:
        raise ActionConflict(exc.field, exc.message) from None
    return {"project": None}


def propose_action(db: Database, timer: TimerService | None, kind: str, raw: object) -> dict[str, Any]:
    """Validate a model-requested action against current records without saving it."""
    if kind not in ACTION_MODELS:
        raise InvalidInput("tool", "Unknown action. No changes were made.")
    args = _arguments(kind, raw)
    if kind in WEEK_KINDS:
        return _propose_week(db, kind, args)
    if kind in PROJECT_KINDS:
        return _propose_project(db, timer, kind, args)
    if kind in TASK_KINDS:
        completion_session = None
        if kind == "complete_task" and args["complete"] and timer is not None:
            active = timer.get().active_session
            if active is not None and active.task_id == args["task_id"]:
                if active.state == "needs_review":
                    raise ActionConflict("session", "Review this task's interrupted countdown in Track before completing it.")
                completion_session = active
        # Validate with the exact apply path, then roll back. The write lock is held
        # only for this short dry run, never while waiting on the model.
        try:
            with db.write() as conn:
                expected = _expected_for(conn, kind, args)
                reviewed = _reviewed_days(conn, kind, args)
                pinned = {"placements": reviewed} if reviewed else {}
                result, undo = _apply_task_kind(conn, kind, args)
                raise _DryRun((expected, pinned, result))
        except _DryRun as dry:
            expected, pinned, result = dry.value
        task = result["task"]
        if kind == "create_task" and "project_id" not in args and "parent_id" not in args:
            args = {**args, "project_id": task["project_id"]}  # The card names it, so a later change of default must not move it.
        return {"kind": kind, "arguments": args, "expected": {"tasks": expected,
                "session_id": completion_session.id if completion_session else None,
                "session_revision": completion_session.revision if completion_session else None, **pinned},
                "summary": _summary(kind, args, _before(result)), "undoable": True, "preview": result}
    if timer is None:
        raise InvalidInput("tool", "Timer actions are unavailable in this service. Use Track.")
    view = timer.get()
    active = view.active_session
    if kind == "start_timer":
        if active is not None:
            raise ActionConflict("session", "A countdown is already running, paused or needs review. Finish it in Track first.")
        with db.read() as conn:
            task = _task_view(conn, args["task_id"])
        if task["subtask_count"]:
            raise InvalidInput("task_id", "Choose a subtask; tasks with subtasks cannot be timed directly.")
        if task["completed"]:
            raise InvalidInput("task_id", "This task is complete. Reopen it or choose another task.")
        return {"kind": kind, "arguments": args, "expected": {"tasks": {task["id"]: task["revision"]}, "session_id": None,
                "session_revision": None}, "summary": _summary(kind, args, task), "undoable": False, "preview": {"task": task}}
    if active is None:
        raise ActionConflict("session", "No countdown is running or paused. Nothing was changed.")
    if active.state == "needs_review":
        raise ActionConflict("session", "This countdown needs review in Track before it can be paused, resumed or finished.")
    if kind == "pause_timer" and active.state != "running":
        raise ActionConflict("session", "The countdown is already paused.")
    if kind == "resume_timer" and active.state != "paused":
        raise ActionConflict("session", "The countdown is already running. Nothing was changed.")
    session = active.model_dump(mode="json")
    return {"kind": kind, "arguments": args, "expected": {"tasks": {}, "session_id": active.id,
            "session_revision": session["revision"]},
            "summary": _summary(kind, args, {"title": active.task_title}), "undoable": False, "preview": {"session": session}}


def _replay(row: sqlite3.Row, fingerprint: str) -> dict[str, Any]:
    if row["fingerprint"] != fingerprint:
        raise ActionConflict("operation_id", "This request ID was already used for a different change. Nothing else was changed.")
    return {**json.loads(row["result_json"]), "replayed": True}


def _receipt(conn: sqlite3.Connection, key: str, proposal: Proposal, args: dict[str, Any], fingerprint: str,
             summary: str, result: dict[str, Any], undo: dict[str, Any] | None) -> dict[str, Any]:
    now = utc_now()
    body = {"operation_id": key, "kind": proposal.kind, "summary": summary, "applied_at": now,
            "undoable": undo is not None, **result}
    conn.execute(
        "INSERT INTO assistant_actions (operation_id, kind, fingerprint, request_json, undo_json, result_json, created_at)"
        " VALUES (?, ?, ?, ?, ?, ?, ?)",
        (key, proposal.kind, fingerprint, json.dumps({"arguments": args, "expected": proposal.expected.model_dump()}),
         json.dumps(undo) if undo is not None else None, json.dumps(body), now),
    )
    return {**body, "replayed": False}


def apply_action(db: Database, timer: TimerService | None, proposal: object, operation_id: object) -> dict[str, Any]:
    """Apply a reviewed proposal once; a retried key returns the original result."""
    key = _key(operation_id)
    if is_page_proposal(proposal):
        return apply_page_action(db, proposal, key)  # The Inbox and Study keep their own receipts.
    try:
        parsed = Proposal.model_validate(proposal)
        json.dumps(parsed.model_dump(), ensure_ascii=False).encode()
    except (ValidationError, TypeError, UnicodeEncodeError):
        raise InvalidInput("proposal", "This proposal is malformed. Ask the assistant again; nothing was changed.") from None
    if parsed.kind == LIST_KIND:
        return _apply_list(db, timer, key, parsed)
    args = _arguments(parsed.kind, parsed.arguments)
    if args.get("placement_id") and set(parsed.expected.placements) != {args["placement_id"]}:
        raise InvalidInput("expected", "This move lacks its reviewed planned day. Ask again; nothing was changed.")
    fingerprint = _fingerprint(parsed, args)
    with db.read() as conn:
        prior = conn.execute("SELECT * FROM assistant_actions WHERE operation_id = ?", (key,)).fetchone()
    if prior is not None:
        return _replay(prior, fingerprint)
    if parsed.kind in TIMER_KINDS:
        return _apply_timer(db, timer, key, parsed, args, fingerprint)
    finishing = timer is not None and (parsed.kind == "finish_project" or parsed.kind == "complete_task" and args["complete"])
    with (timer.task_completion_write() if finishing else db.write()) as conn:
        prior = conn.execute("SELECT * FROM assistant_actions WHERE operation_id = ?", (key,)).fetchone()
        if prior is not None:
            return _replay(prior, fingerprint)
        if parsed.kind in PROJECT_KINDS:
            summary, result, undo = _apply_project_kind(conn, timer, parsed.kind, args, parsed.expected)
            return _receipt(conn, key, parsed, args, fingerprint, summary, result, undo)
        _check_expected(conn, parsed.kind, args, parsed.expected)
        if parsed.kind in WEEK_KINDS:
            result, undo = _apply_week_kind(conn, key, args, parsed.expected.preview_token)
            items = _carried_items(conn, result["placements"])
            return _receipt(conn, key, parsed, args, fingerprint, _week_summary(args["week_start"], items), result, undo)
        if finishing:
            _check_session(conn, args["task_id"], parsed.expected)
        result, undo = _apply_task_kind(conn, parsed.kind, args)
        if finishing:
            timer.finish_completed_task(conn, args["task_id"])
        return _receipt(conn, key, parsed, args, fingerprint, _summary(parsed.kind, args, _before(result)), result, undo)


def _listed(changes: object, *, limit: int = MAX_LISTED,
            kinds: Collection[str] = TASK_KINDS) -> list[tuple[Proposal, dict[str, Any]]]:
    """The rows of a reviewed list, each checked like a card of its own."""
    if not isinstance(changes, list) or not 1 <= len(changes) <= limit:
        raise InvalidInput("changes", f"Choose between 1 and {limit} changes. Nothing was changed.")
    rows: list[tuple[Proposal, dict[str, Any]]] = []
    touched: set[tuple[str, str]] = set()
    for change in changes:
        try:
            parsed = Proposal.model_validate(change)
        except ValidationError:
            raise InvalidInput("changes", "One of these changes is malformed. Ask the assistant again; nothing was changed.") from None
        if parsed.kind not in TASK_KINDS:
            raise InvalidInput("changes", "Countdown, week and project changes go on their own card. Nothing was changed.")
        if parsed.kind not in kinds:
            raise InvalidInput("changes", "This plan cannot hold that kind of change. Ask again; nothing was changed.")
        args = _arguments(parsed.kind, parsed.arguments)
        # Each record changes once, so every row can be checked first and undone exactly.
        record = (("task", args["task_id"]) if parsed.kind in ("update_task", "complete_task")
                  else ("day", args.get("placement_id") or f"{args['task_id']} {args['date']}") if parsed.kind != "create_task" else None)
        if record in touched:
            raise InvalidInput("changes", "Two of these change the same thing. Send them one at a time. Nothing was changed.")
        if record:
            touched.add(record)
        rows.append((parsed, args))
    return rows


def _save_list(conn: sqlite3.Connection, timer: TimerService | None, rows: list[tuple[Proposal, dict[str, Any]]],
               *, finishing: bool) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Check every row, then save every row. Any failure leaves the caller's transaction to roll back."""
    for row, args in rows:
        _check_expected(conn, row.kind, args, row.expected)
        if finishing and row.kind == "complete_task" and args["complete"]:
            _check_session(conn, args["task_id"], row.expected)
    saved, undo = [], []
    for row, args in rows:
        result, restore = _apply_task_kind(conn, row.kind, args)
        if finishing and row.kind == "complete_task" and args["complete"] and timer is not None:
            timer.finish_completed_task(conn, args["task_id"])
        saved.append({"kind": row.kind, "summary": _summary(row.kind, args, _before(result)), "task": result["task"]})
        undo.append({"kind": row.kind, "undo": restore})
    return saved, undo


def _list_summary(saved: list[dict[str, Any]]) -> str:
    return f"{len(saved)} change{'s' if len(saved) != 1 else ''}"


def propose_list(db: Database, proposals: list[dict[str, Any]], *, limit: int = MAX_LISTED,
                 kinds: Collection[str] = TASK_KINDS) -> dict[str, Any]:
    """One card for several prepared changes, tried together first and then rolled back."""
    rows = _listed(proposals, limit=limit, kinds=kinds)
    try:
        with db.write() as conn:
            raise _DryRun(_save_list(conn, None, rows, finishing=False)[0])
    except _DryRun as dry:
        saved = dry.value
    changes = [{"kind": row.kind, "arguments": args, "expected": proposal["expected"], "summary": done["summary"]}
               for (row, args), proposal, done in zip(rows, proposals, saved)]
    return {"kind": LIST_KIND, "arguments": {"changes": changes}, "expected": {"tasks": {}, "session_id": None, "session_revision": None},
            "summary": _list_summary(saved), "undoable": True, "preview": {}}


def _apply_list(db: Database, timer: TimerService | None, key: str, proposal: Proposal, *, limit: int = MAX_LISTED,
                kinds: Collection[str] = TASK_KINDS) -> dict[str, Any]:
    """Save the rows the user kept: all of them, or none."""
    if set(proposal.arguments) != {"changes"}:
        raise InvalidInput("arguments", "This list is malformed. Ask the assistant again; nothing was changed.")
    rows = _listed(proposal.arguments["changes"], limit=limit, kinds=kinds)
    args = {"changes": [{"kind": row.kind, "arguments": values, "expected": _reviewed(row.expected)} for row, values in rows]}
    fingerprint = _fingerprint(proposal, args)
    finishing = timer is not None and any(row.kind == "complete_task" and values["complete"] for row, values in rows)
    with (timer.task_completion_write() if finishing and timer is not None else db.write()) as conn:
        prior = conn.execute("SELECT * FROM assistant_actions WHERE operation_id = ?", (key,)).fetchone()
        if prior is not None:
            return _replay(prior, fingerprint)
        saved, undo = _save_list(conn, timer, rows, finishing=finishing)
        return _receipt(conn, key, proposal, args, fingerprint, _list_summary(saved), {"changes": saved}, {"changes": undo})


def _kept_rows(card: Card, rows: object) -> list[dict[str, Any]]:
    """The ticked rows, in the card's own order."""
    if (not isinstance(rows, list) or not rows or any(isinstance(index, bool) or not isinstance(index, int) for index in rows)
            or len(set(rows)) != len(rows)):
        raise InvalidInput("rows", "Choose at least one row of this plan, each once. Nothing was changed.")
    if min(rows) < 0 or max(rows) >= len(card.rows):
        raise InvalidInput("rows", "This plan does not have that row. Ask again; nothing was changed.")
    return [card.rows[index] for index in sorted(rows)]


def _planned_day(row: dict[str, Any]) -> str | None:
    """The day a row plans work on, from what would be saved rather than from what the card displays."""
    field = {"assign_task_date": "date", "create_task": "planned_date"}[row["kind"]]  # exactly CARD_KINDS
    return row["arguments"].get(field)


def _saved_receipt(db: Database, key: str) -> dict[str, Any]:
    """The receipt of a card that left memory. Its rows are gone, so they cannot be compared with the request."""
    with db.read() as conn:
        prior = conn.execute("SELECT * FROM assistant_actions WHERE operation_id = ?", (key,)).fetchone()
    if prior is None:
        raise InvalidInput("card", "This plan is no longer open. Ask again; nothing was changed.")
    if prior["kind"] != LIST_KIND:
        raise ActionConflict("operation_id", "This request ID was already used for a different change. Nothing else was changed.")
    return _replay(prior, prior["fingerprint"])


def apply_card(db: Database, timer: TimerService | None, store: CardStore, card_id: str, rows: object, operation_id: object, *,
               today: date, recheck: Callable[[Card, list[dict[str, Any]]], list[str]] | None = None) -> dict[str, Any]:
    """Save the ticked rows of a goal card once, as one list with one Undo; a retried key returns the original result."""
    key = _key(operation_id)
    card = store.get(card_id)
    if card is None:
        return _saved_receipt(db, key)
    with card.lock:  # Two presses at once: the second waits, then sees that the card was applied.
        if store.get(card_id) is None:
            return _saved_receipt(db, key)
        if card.operation_id not in (None, key):
            raise ActionConflict("card", "This plan was already saved. Nothing else was changed.")
        kept = _kept_rows(card, rows)
        if card.operation_id is None:
            if card.today < today:
                raise ActionConflict("card", "This plan was made on an earlier day. Ask again; nothing was changed.")
            if any(day is not None and day < today.isoformat() for day in map(_planned_day, kept)):
                raise ActionConflict("rows", "This plan has a day that has already passed. Ask again; nothing was changed.")
            problems = recheck(card, kept) if recheck is not None else []
            if problems:
                # A problem with the whole plan comes first: unticking a row would not help.
                first = next((problem for problem in problems if not isinstance(problem, RowProblem)), problems[0])
                raise ActionConflict("row" if isinstance(first, RowProblem) else "card", first)
        changes = [{name: row[name] for name in ("kind", "arguments", "expected")} for row in kept]
        proposal = Proposal(kind=LIST_KIND, arguments={"changes": changes}, expected=Expected())
        receipt = _apply_list(db, timer, key, proposal, limit=GOAL_ROWS, kinds=card.kinds)
        card.operation_id = key
        return receipt


def _check_session(conn: sqlite3.Connection, task_id: str, expected: Expected) -> None:
    active = conn.execute("SELECT id, revision FROM timer_sessions WHERE task_id = ? AND state <> 'finished'", (task_id,)).fetchone()
    if ((active["id"], active["revision"]) if active else (None, None)) != (expected.session_id, expected.session_revision):
        raise ActionConflict("session", "The timer changed after this proposal. Ask again to review the current task and timer.")


def _carried_items(conn: sqlite3.Connection, placements: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{**_task_view(conn, p["task_id"]), "planned_date": p["planned_date"]} for p in placements]


def _apply_timer(db: Database, timer: TimerService | None, key: str, proposal: Proposal, args: dict[str, Any],
                 fingerprint: str) -> dict[str, Any]:
    if timer is None:
        raise InvalidInput("kind", "Timer actions are unavailable in this service. Use Track.")
    # TimerService owns countdown writes and replays this same key after a lost response.
    if proposal.kind == "start_timer":
        with db.read() as conn:
            _check_expected(conn, proposal.kind, args, proposal.expected)
        view = timer.start(args["task_id"], args["duration_minutes"], key)
        title = (view.active_session or view.last_session).task_title
    else:
        if proposal.expected.session_id is None or proposal.expected.session_revision is None:
            raise InvalidInput("expected", "This timer proposal lacks its reviewed countdown. Ask again; nothing was changed.")
        action = {"pause_timer": "pause", "resume_timer": "resume"}.get(proposal.kind, "finish")
        view = timer.control(proposal.expected.session_id, action,
                             expected_revision=proposal.expected.session_revision, operation_id=key)
        title = (view.active_session or view.last_session).task_title
    session = view.active_session or view.last_session
    result = {"session": session.model_dump(mode="json") if session else None}
    with db.write() as conn:
        prior = conn.execute("SELECT * FROM assistant_actions WHERE operation_id = ?", (key,)).fetchone()
        if prior is not None:
            return _replay(prior, fingerprint)
        return _receipt(conn, key, proposal, args, fingerprint, _summary(proposal.kind, args, {"title": title}), result, None)


def _require_after(conn: sqlite3.Connection, table: str, record_id: str, revision: int, label: str) -> None:
    row = conn.execute(f"SELECT revision FROM {table} WHERE id = ?", (record_id,)).fetchone()
    if row is None:
        raise ActionConflict("undo", f"The {label} no longer exists, so this change cannot be undone. Nothing was changed.")
    if row["revision"] != revision:
        raise ActionConflict("undo", f"The {label} changed after this action. Undo would overwrite newer work, "
                             "so nothing was changed. Edit it in Plan instead.")


def _undo_one(conn: sqlite3.Connection, kind: str, undo: dict[str, Any]) -> None:
    if kind == "carry_over_week":
        # All or nothing: any carried plan moved, removed or in a closed week leaves every plan as is.
        for placement in undo["placements"]:
            _require_after(conn, "planned_items", placement["id"], placement["after_revision"], "carried plan")
        for placement in undo["placements"]:
            _remove_placement_tx(conn, placement["id"])
    elif kind == "remove_from_day":
        if conn.execute("SELECT 1 FROM tasks WHERE id = ?", (undo["removed"]["task_id"],)).fetchone() is None:
            raise ActionConflict("undo", "The task no longer exists, so this change cannot be undone. Nothing was changed.")
        _restore_placement_tx(conn, undo["removed"])
    elif kind == "set_start_time":
        _require_after(conn, "planned_items", undo["placement_id"], undo["after_revision"], "planned date")
        _set_placement_time_tx(conn, undo["placement_id"], undo["before_time"])
    elif kind == "assign_task_date":
        _require_after(conn, "planned_items", undo["placement_id"], undo["after_revision"], "planned date")
        if "before_date" in undo:
            _move_placement_tx(conn, undo["placement_id"], undo["before_date"])
            _set_position_tx(conn, undo["placement_id"], undo["before_date"], undo.get("before_position"))
            if "before_time" in undo:
                _set_placement_time_tx(conn, undo["placement_id"], undo["before_time"])
        else:
            _remove_placement_tx(conn, undo["placement_id"])
    else:
        _require_after(conn, "tasks", undo["task_id"], undo["after_revision"], "task")
        if kind == "create_task":
            if "placement_id" in undo:
                # Both or neither: a moved or removed plan leaves the new task as it is.
                _require_after(conn, "planned_items", undo["placement_id"], undo["placement_after_revision"], "planned date")
                _remove_placement_tx(conn, undo["placement_id"])
            _delete_unused_task_tx(conn, undo["task_id"])
        elif kind == "update_task":
            _update_task_tx(conn, undo["task_id"], undo["before"])
        else:
            before = undo["before_completed_at"]
            _set_completion_tx(conn, undo["task_id"], before is not None, completed_at=before)


def undo_action(db: Database, operation_id: object, undo_operation_id: object) -> dict[str, Any]:
    """Restore an applied action's before-state if nothing has changed since; replay-safe."""
    key = _key(operation_id)
    undo_key = _key(undo_operation_id, "undo_operation_id")
    with db.write() as conn:
        receipt = conn.execute("SELECT * FROM assistant_actions WHERE operation_id = ?", (key,)).fetchone()
        if receipt is None:
            raise InvalidInput("operation_id", "No applied assistant action has this ID.")
        done = conn.execute("SELECT * FROM assistant_action_undos WHERE action_operation_id = ?", (key,)).fetchone()
        if done is not None:
            if done["operation_id"] != undo_key:
                raise ActionConflict("undo", "This action was already undone. Nothing else was changed.")
            return {**json.loads(done["result_json"]), "replayed": True}
        if conn.execute("SELECT 1 FROM assistant_action_undos WHERE operation_id = ?", (undo_key,)).fetchone():
            raise ActionConflict("undo_operation_id", "This Undo ID was already used for another action. Nothing was changed.")
        if receipt["undo_json"] is None and receipt["kind"] == "reopen_project":
            raise ActionConflict("undo", "Reopening a project has no Undo. Finish the project again instead. Nothing was changed.")
        if receipt["undo_json"] is None:
            raise ActionConflict("undo", "Timer changes cannot be undone here. Use Track to pause, resume or finish the countdown.")
        undo = json.loads(receipt["undo_json"])
        kind = receipt["kind"]
        restored: dict[str, Any] = {}
        if kind in PROJECT_KINDS:
            restored = _undo_project(conn, kind, undo)
        else:
            for change in reversed(undo["changes"]) if kind == LIST_KIND else [{"kind": kind, "undo": undo}]:
                _undo_one(conn, change["kind"], change["undo"])
        summary = json.loads(receipt["result_json"])["summary"]
        now = utc_now()
        body = {"operation_id": undo_key, "action_operation_id": key, "undone_at": now, "summary": f"Undid: {summary}", **restored}
        conn.execute("INSERT INTO assistant_action_undos (operation_id, action_operation_id, result_json, created_at)"
                     " VALUES (?, ?, ?, ?)", (undo_key, key, json.dumps(body), now))
        return {**body, "replayed": False}
