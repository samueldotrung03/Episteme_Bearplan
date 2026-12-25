"""Bounded read tools shared by assistant adapters. No write capability is exposed."""
from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from backend.domain.calendar import ApplicationCalendar, application_today
from backend.domain.errors import InvalidInput
from backend.domain.planning import _date, get_planning, week_bounds
from backend.domain.projects import list_projects, without_finished_namesakes
from backend.domain.statistics import get_statistics
from backend.domain.tasks import get_task, list_tasks
from backend.storage.db import Database


class Arguments(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class PlanArguments(Arguments):
    date: str | None = Field(default=None, max_length=10)


class SearchArguments(Arguments):
    query: str = Field(min_length=1, max_length=200)
    project_id: str | None = Field(default=None, max_length=100)
    project: str | None = Field(default=None, max_length=100)
    status: Literal["incomplete", "complete", "any"] = "any"
    offset: int = Field(default=0, ge=0, le=10000)
    limit: int = Field(default=10, ge=1, le=20)


class ListArguments(Arguments):
    status: Literal["incomplete", "complete", "any"] = "incomplete"
    level: Literal["subtasks", "top_level", "work_items", "any"] = "any"
    project_id: str | None = Field(default=None, max_length=100)
    project: str | None = Field(default=None, max_length=100)
    has_deadline: bool | None = None
    # Inclusive YYYY-MM-DD range for deadlines, e.g. a Monday–Sunday week.
    due_from: str | None = Field(default=None, max_length=10)
    due_to: str | None = Field(default=None, max_length=10)
    # Inclusive YYYY-MM-DD range for the service-local day of completion.
    completed_from: str | None = Field(default=None, max_length=10)
    completed_to: str | None = Field(default=None, max_length=10)
    order: Literal["created", "deadline"] = "created"
    offset: int = Field(default=0, ge=0, le=10000)
    limit: int = Field(default=20, ge=1, le=20)


class TaskArguments(Arguments):
    task_id: str = Field(min_length=1, max_length=100)


TOOL_MODELS: dict[str, tuple[type[Arguments], str]] = {
    "get_day_plan": (PlanArguments, "Read planned work on a date; omit date for service Today. Includes frozen history for a closed week."),
    "get_week_plan": (PlanArguments, "Read a Monday–Sunday plan containing date; omit date for this service week. Includes frozen history if closed."),
    "search_tasks": (SearchArguments, "Find current tasks by literal case-insensitive title or notes. Optional status (incomplete, complete, any; default any). Optional project (exact name) or project_id limits the search. Returns stable IDs and pagination; duplicate names are distinct."),
    "list_tasks": (ListArguments, "List current tasks by completion and level without a search word. level: subtasks (tasks with a parent), top_level, work_items (tasks without subtasks) or any. Give project (exact name) or project_id only when the user limits it to one project; omit both for all projects. has_deadline=true with order=deadline lists upcoming deadlines earliest first; due_from/due_to (YYYY-MM-DD, inclusive) limit deadlines to a range; completed_from/completed_to (with status=complete) limit completion dates the same way. Returns totals and pagination."),
    "get_task": (TaskArguments, "Read one current task by its exact stable ID, including notes, deadline and completion."),
    "get_time_summary": (Arguments, "Read exact all-time saved active time (say active_time, never the microseconds), current leaf completion and the latest 31 dated totals. Running/uncertain time is excluded."),
}


def tool_schemas() -> list[dict]:
    return [{"type": "function", "function": {"name": name, "description": description,
             "parameters": model.model_json_schema()}} for name, (model, description) in TOOL_MODELS.items()]


def _project_scope(name: str | None, project_id: str | None, projects: dict[str, str]) -> str | None:
    """Resolve an exact project name (case-insensitive) so the model needs no ID lookup."""
    if name is None or not name.strip():
        return project_id
    found = [key for key, value in projects.items() if value.casefold() == name.strip().casefold()]
    if len(found) != 1:
        names = ", ".join(sorted(projects.values())[:20])
        raise InvalidInput("project", f"No single project is named “{name.strip()}”. Projects: {names}.")
    if project_id is not None and project_id != found[0]:
        raise InvalidInput("project", "project and project_id name different projects. Give only one.")
    return found[0]


def duration(microseconds: int) -> str:
    """Readable saved time; the source card keeps the exact microseconds."""
    seconds, micros = divmod(microseconds, 1_000_000)
    hours, rest = divmod(seconds, 3600)
    minutes, seconds = divmod(rest, 60)
    if hours:
        return f"{hours} h {minutes} min"
    if minutes:
        return f"{minutes} min {seconds} s" if seconds else f"{minutes} min"
    return f"{seconds + micros / 1_000_000:g} s"


_STAMPS = ("completed_at", "created_at", "updated_at")


def _task_data(task, projects: dict[str, str], **extra) -> dict[str, Any]:
    """A task for the model, with stored UTC instants shown in the service's local time.

    Raw UTC values were read back as local clock times ("10:58 PM" for 2:58 PM
    Pacific), so the model only sees local wall-clock times with their zone.
    """
    data = task.model_dump(mode="json")
    calendar = ApplicationCalendar.from_environment()
    for key in _STAMPS:
        value = getattr(task, key, None)
        if value is not None:
            local = calendar.localize(value)
            data[key] = f"{local:%Y-%m-%d %H:%M} {local.tzname()} (local)"
    return {**data, "project_name": projects.get(task.project_id, ""), **extra}


def read_tool(db: Database, name: str, raw: dict, *, now: datetime | None = None) -> dict[str, Any]:
    """Validate before reading. Callers cannot select SQL, file paths or mutations."""
    if name not in TOOL_MODELS:
        raise ValueError("Only the documented read tools are available. No changes were made.")
    args = TOOL_MODELS[name][0].model_validate(raw).model_dump()
    instant = datetime.now(UTC) if now is None else now
    if name == "get_time_summary":
        report = get_statistics(db, now=instant)
        return {"scope": "all_time_saved", "today": str(report.today), "timezone": report.timezone,
                "active_microseconds": report.active_microseconds,
                "active_time": duration(report.active_microseconds), "session_count": report.session_count,
                "completion": report.completion.model_dump(),
                "days": [{**day.model_dump(mode="json"), "active_time": duration(day.active_microseconds)}
                         for day in report.days[:31]],
                "days_truncated": len(report.days) > 31}
    known = list_projects(db)
    projects = {p.id: p.name for p in known}
    if "project" in args:
        args["project_id"] = _project_scope(args.pop("project"), args["project_id"],
                                            {p.id: p.name for p in without_finished_namesakes(known)})
    if name == "get_task":
        task = get_task(db, args["task_id"])
        return {"task": _task_data(task, projects)}
    if name == "list_tasks":
        everything = list_tasks(db, args["project_id"])
        by_id = {t.id: t for t in everything}
        level = {"subtasks": lambda t: t.parent_id is not None, "top_level": lambda t: t.parent_id is None,
                 "work_items": lambda t: not t.is_parent, "any": lambda t: True}[args["level"]]
        status = {"incomplete": lambda t: not t.completed, "complete": lambda t: t.completed, "any": lambda t: True}[args["status"]]
        due_from = _date(args["due_from"], "due_from") if args["due_from"] else None
        due_to = _date(args["due_to"], "due_to") if args["due_to"] else None
        done_from = _date(args["completed_from"], "completed_from") if args["completed_from"] else None
        done_to = _date(args["completed_to"], "completed_to") if args["completed_to"] else None
        calendar = ApplicationCalendar.from_environment()
        done_on = {t.id: calendar.localize(t.completed_at).date() for t in everything if t.completed_at}
        tasks = [t for t in everything if level(t) and status(t)
                 and (args["has_deadline"] is None or (t.deadline is not None) == args["has_deadline"])
                 and (due_from is None or (t.deadline is not None and t.deadline >= due_from))
                 and (due_to is None or (t.deadline is not None and t.deadline <= due_to))
                 and (done_from is None or (t.id in done_on and done_on[t.id] >= done_from))
                 and (done_to is None or (t.id in done_on and done_on[t.id] <= done_to))]
        if args["order"] == "deadline":
            # Earliest deadline first, then title (A-06); undated tasks last.
            tasks.sort(key=lambda t: (t.deadline is None, t.deadline or date.max, t.title.casefold()))
        page = tasks[args["offset"]:args["offset"] + args["limit"]]
        return {"total": len(tasks), "offset": args["offset"], "status": args["status"], "level": args["level"],
                "has_deadline": args["has_deadline"], "due_from": args["due_from"], "due_to": args["due_to"],
                "completed_from": args["completed_from"], "completed_to": args["completed_to"],
                "order": args["order"],
                "scope_project_id": args["project_id"], "scope_project_name": projects.get(args["project_id"]),
                "next_offset": args["offset"] + len(page) if args["offset"] + len(page) < len(tasks) else None,
                "tasks": [_task_data(t, projects, notes=t.notes[:200], notes_truncated=len(t.notes) > 200,
                                     parent_title=by_id[t.parent_id].title if t.parent_id in by_id else None)
                          for t in page]}
    if name == "search_tasks":
        query = args["query"].strip().casefold()
        if not query:
            raise ValueError("Enter a nonempty search query.")
        wanted = {"incomplete": False, "complete": True}.get(args["status"])
        tasks = [t for t in list_tasks(db, args["project_id"])
                 if (query in t.title.casefold() or query in t.notes.casefold())
                 and (wanted is None or t.completed == wanted)]
        page = tasks[args["offset"]:args["offset"] + args["limit"]]
        return {"total": len(tasks), "offset": args["offset"],
                "scope_project_id": args["project_id"], "scope_project_name": projects.get(args["project_id"]),
                "next_offset": args["offset"] + len(page) if args["offset"] + len(page) < len(tasks) else None,
                "tasks": [_task_data(t, projects, notes=t.notes[:400], notes_truncated=len(t.notes) > 400)
                          for t in page]}
    today, _ = application_today(instant)
    day = today if args["date"] is None else _date(args["date"], "date")
    start, end = (day, day) if name == "get_day_plan" else week_bounds(day)
    plan = get_planning(db, day, now=instant)
    closed = plan.closed_week
    placements = [p for p in (closed.placements if closed else plan.placements) if start <= p.planned_date <= end]
    tasks = {t.id: t for t in (closed.tasks if closed else plan.tasks)}
    items = []
    for placement in placements[:50]:
        task = tasks[placement.task_id]
        items.append({"placement_id": placement.id, "planned_date": str(placement.planned_date),
                      "start_time": placement.start_time,
                      "task_id": task.id, "title": task.title, "project_name": getattr(task, "project_name", projects.get(task.project_id, "")),
                      "parent_title": getattr(task, "parent_title", tasks[task.parent_id].title if task.parent_id in tasks else None),
                      "deadline": str(task.deadline) if task.deadline else None, "completed": task.completed,
                      "estimate_minutes": task.estimate_minutes})
    leaves = {p.task_id: tasks[p.task_id] for p in placements if not tasks[p.task_id].is_parent}
    return {"today": str(today), "timezone": plan.timezone, "start_date": str(start), "end_date": str(end),
            "historical": closed is not None, "total_placements": len(placements), "truncated": len(placements) > 50,
            "unique_leaf_total": len(leaves), "completed_leaf_total": sum(t.completed for t in leaves.values()), "items": items}
