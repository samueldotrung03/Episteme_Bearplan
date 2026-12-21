"""Direct answers: common, fully specified questions answered by code without a model.

The orchestrator supplies only a topic and details it copied from the message
(already checked against the message text). Filters such as day versus week,
incomplete versus complete, or subtasks are recognized here from the user's own
words. When anything is unclear the caller falls back to a model specialist, so
a direct answer is never a guess. Each answer reuses the bounded read tools, so
its source cards hold the same exact records the model would have seen.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
import re
from typing import Any, Literal

from backend.domain.action_library import parse_day, parse_week
from backend.domain.assistant_tools import read_tool
from backend.domain.errors import InvalidInput
from backend.domain.study import due_summary
from backend.storage.db import Database

_WEEK = re.compile(r"\bweek(ly)?\b")
_RELATIVE = re.compile(r"\b(yesterday|last|previous|next|ago|tomorrow|month|year|between|since)\b")
_TOTAL = re.compile(r"\b(total|all[- ]time|overall|altogether|so far|ever)\b")
_INCOMPLETE = re.compile(r"\b(incomplete|unfinished|open|remain(?:ing|ed)?|left|to ?do|pending|outstanding|not\s+(yet\s+)?(done|complete|completed|finished))\b")
_COMPLETE = re.compile(r"\b(done|complete|completed|finished)\b")
_SUBTASKS = re.compile(r"\bsub-?tasks?\b")
_TOP_LEVEL = re.compile(r"\b(top[- ]level|parent|main)\s+tasks?\b")
_LIST = re.compile(r"\b(list|show|check|which|what|all|my)\b")
_DUE = re.compile(r"\b(due|deadlines?|overdue)\b")
_TODO = re.compile(r"\b(to-?dos?|tasks?|assignments?|due|deadlines?)\b")
_TITLED = re.compile(r"\b(?:titled|named|called)\s+[\"“']?(.+?)[\"”']?(?=\s+(?:and|in|from|with)\b|[.?!,;]|$)", re.IGNORECASE)


_TIME_WORDS = re.compile(r"\b(time|hours?|minutes?|worked|work|tracked|spent|saved|sessions?|focus)\b")


def correct_topic(topic: str | None, message: str) -> str | None:
    """Deadline questions are task questions. Measured Nov 12 with router-v9: qwen3:8b
    filed "What is due soonest?" and "what is due next week" under time."""
    said = message.casefold()
    if topic == "time" and _DUE.search(said) and not _TIME_WORDS.search(said):
        return "tasks"
    return topic


@dataclass
class Direct:
    answer: str
    sources: list[dict[str, Any]]


# Explicit Study timing requests only. A recognized stem with an unsupported
# date, action or extra instruction must not fall through to task proposals.
_STUDY_STEM = re.compile(
    r"^(?:what(?:'s| is) due (?:in study|for study(?: review)?|for review in study)"
    r"|(?:what|how many) (?:study cards|flashcards) are due)\b"
)
_STUDY_WHEN = re.compile(r"(?: for review)?(?: today| now)?")
_STUDY_PLAN = re.compile(
    r"(?: for review)?(?: today| now)? and how "
    r"(?:does it|do (?:they|reviews)) fit (?:in|into) today(?:'s plan)?"
)
_STUDY_CHANGE = re.compile(
    r"^(?:please )?(?:mark|rate|review|archive|reveal|create|schedule|edit|show|list|delete|answer)\b"
    r"\s+(?:(?:my|the|our|a|all|due|these|those|this|that|some|new)\s+)*"
    r"(?:study cards?|flashcards?)\b"
)


def study_request(message: str) -> Literal["due", "plan", "unsupported"] | None:
    """Recognize a small no-action path without handing Study to the model."""
    said = " ".join(message.casefold().replace("’", "'").strip().rstrip("?.").split())
    stem = _STUDY_STEM.match(said)
    if not stem:
        return "unsupported" if _STUDY_CHANGE.match(said) else None
    tail = said[stem.end():]
    if _STUDY_WHEN.fullmatch(tail):
        return "due"
    if _STUDY_PLAN.fullmatch(tail):
        return "plan"
    return "unsupported"


def study_answer(db: Database, *, include_plan: bool, now: datetime) -> Direct:
    summary = due_summary(db, now=now)
    sources = _source("get_study_due_summary", {}, summary.model_dump())
    lines = [
        f"Study: {_count(summary.due_now, 'card')} due now; "
        f"{summary.due_later_today} more due later today.",
    ]
    if summary.next_due_today:
        next_due = datetime.fromisoformat(summary.next_due_today)
        clock_and_offset = next_due.isoformat(timespec="minutes").split("T", 1)[1]
        # At a DST transition the later card can have a different offset
        # from the as-of instant's service-local timezone label.
        lines.append(f"Next later review: {clock_and_offset[:5]} (UTC{clock_and_offset[5:]}).")
    if include_plan:
        plan = _plan(db, "today", "today", now)
        if plan is not None:
            sources += plan.sources
            lines.append(plan.answer)
        if summary.due_now or summary.due_later_today:
            lines.append("If you want to review today, set aside a separate block around your planned work. "
                         "I haven't changed the plan or checked for free time.")
    return Direct("\n".join(lines), sources)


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


def _day(value: str) -> str:
    return f"{date.fromisoformat(value).strftime('%a')} {value}"


def _task_line(item: dict) -> str:
    where = item.get("project_name") or ""
    if item.get("parent_title"):
        where = f"{where} / {item['parent_title']}" if where else item["parent_title"]
    due = f", due {item['deadline']}" if item.get("deadline") else ""
    state = "complete" if item.get("completed") else "incomplete"
    return f"• {item['title']}" + (f" — {where}" if where else "") + f" ({state}{due})"


def _source(tool: str, arguments: dict, data: dict) -> list[dict]:
    return [{"tool": tool, "arguments": arguments, "data": data}]


def answer(db: Database, topic: str | None, message: str, *, task: str | None = None,
           project: str | None = None, day_words: str | None = None, now: datetime) -> Direct | None:
    """Return a direct answer, or None when a model specialist should handle it."""
    said = message.casefold()
    # The router often omits details on questions; read them from the user's words.
    titled = _TITLED.search(message)
    task = task or (titled.group(1).strip() if titled else None)
    from backend.domain.calendar import application_today
    week = parse_week(said, application_today(now)[0])
    if task and (parse_week(task, now.date()) or "week" in task.casefold() or parse_day(task, now.date())):
        task = None  # Day and week words are never title search words (A-01: "next week" was searched as a title).
    try:
        project = project or _mentioned_project(db, said)
        if week and not task and topic == "plan" and not _TODO.search(said):
            return None if project else _plan(db, said, None, now, day=week[0])
        if week and not task and (topic in ("tasks", "plan") or (_TODO.search(said) and (topic != "time" or _DUE.search(said)))):
            return _week(db, said, week, project, now)
        if project and topic in ("plan", "time"):
            return None  # Plans and time totals have no project filter; a specialist must scope them.
        if topic == "plan":
            return _plan(db, said, day_words, now)
        if topic == "time":
            return _time(db, said, day_words, now)
        if topic == "tasks":
            return _tasks(db, said, task, project, now)
    except InvalidInput:
        return None  # e.g. an unknown project name: let the specialist explain or ask.
    return None


def _mentioned_project(db: Database, said: str) -> str | None:
    """An exact project name in the message, when exactly one appears."""
    from backend.domain.projects import list_projects

    named = [p.name for p in list_projects(db) if re.search(rf"\b{re.escape(p.name.casefold())}\b", said)]
    return named[0] if len(named) == 1 else None


def _count(number: int, noun: str) -> str:
    return f"{number} {noun}" if number == 1 else f"{number} {noun}s"


def _plan(db: Database, said: str, day_words: str | None, now: datetime, day: date | None = None) -> Direct | None:
    from backend.domain.calendar import application_today

    today = application_today(now)[0]
    if day is not None:
        pass  # A week range already resolved by parse_week.
    elif day_words:
        day = parse_day(day_words, today)
        if day is None:
            return None
    elif _RELATIVE.search(said):
        return None  # "last week", "next week": not a single stated date.
    else:
        day = today
    week = bool(_WEEK.search(said))
    tool = "get_week_plan" if week else "get_day_plan"
    arguments = {"date": day.isoformat()}
    data = read_tool(db, tool, arguments, now=now)
    if week:
        span = f"Week of {_day(data['start_date'])} – {_day(data['end_date'])}"
    else:
        span = f"Today ({_day(data['start_date'])})" if day == today else _day(data["start_date"])
    history = " Closed week: showing the frozen snapshot." if data["historical"] else ""
    if not data["items"]:
        return Direct(f"{span}: nothing is planned.{history}", _source(tool, arguments, data))
    lines = [_task_line(item) + (f" · {_day(item['planned_date'])}" if week else "") for item in data["items"]]
    more = f"\nShowing {len(data['items'])} of {data['total_placements']} placements." if data["truncated"] else ""
    head = (f"{span}: {_count(data['total_placements'], 'planned item')}; {data['completed_leaf_total']} of "
            f"{data['unique_leaf_total']} work items complete.{history}")
    return Direct(head + "\n" + "\n".join(lines) + more, _source(tool, arguments, data))


def _week(db: Database, said: str, week: tuple[date, date, str], project: str | None, now: datetime) -> Direct:
    """A Monday–Sunday week: what is planned in it and what is due in it, labelled (user decision, Nov 11, A-01).

    Across all projects unless the user named one; completed due tasks are left out.
    """
    monday, sunday, words = week
    where = f" in {project}" if project else " across all projects"
    plan_args = {"date": monday.isoformat()}
    plan = read_tool(db, "get_week_plan", plan_args, now=now)
    items = [item for item in plan["items"] if not project or item["project_name"].casefold() == project.casefold()]
    head = f"{words[0].upper()}{words[1:]} ({_day(monday.isoformat())} – {_day(sunday.isoformat())}){where}"
    history = " Closed week: showing the frozen snapshot." if plan["historical"] else ""
    planned = (f"Planned that week ({len(items)}):{history}\n" + "\n".join(
        _task_line(item) + f" · {_day(item['planned_date'])}" for item in items) if items
        else f"Planned that week: nothing.{history}")
    if plan["truncated"]:
        planned += f"\nShowing the first {len(plan['items'])} of {plan['total_placements']} placements."
    sources = _source("get_week_plan", plan_args, plan)
    due_args = {"status": "incomplete", "level": "any", "due_from": monday.isoformat(), "due_to": sunday.isoformat(),
                "order": "deadline", **({"project": project} if project else {})}
    due = read_tool(db, "list_tasks", due_args, now=now)
    today = application_today_iso(now)
    lines = [_task_line({**item, "deadline": None}) + f" — due {_day(item['deadline'])}" +
             (" (overdue)" if item["deadline"] < today else "") for item in due["tasks"]]
    due_text = (f"Due that week, not yet complete ({due['total']}):\n" + "\n".join(lines) if lines
                else "Due that week, not yet complete: nothing.")
    if due["next_offset"] is not None:
        due_text += f"\nShowing {len(lines)} of {due['total']}; ask for more to see the rest."
    return Direct(f"{head}:\n{planned}\n{due_text}", sources + _source("list_tasks", due_args, due))


def application_today_iso(now: datetime) -> str:
    from backend.domain.calendar import application_today
    return application_today(now)[0].isoformat()


def _time(db: Database, said: str, day_words: str | None, now: datetime) -> Direct | None:
    if day_words or _WEEK.search(said) or _RELATIVE.search(said) or "today" in said or not _TOTAL.search(said):
        return None  # Dated or period totals need the time specialist.
    data = read_tool(db, "get_time_summary", {}, now=now)
    completion = data["completion"]
    text = (f"All-time saved active time: {duration(data['active_microseconds'])} across "
            f"{_count(data['session_count'], 'saved session')}. Current completion: {completion['completed']} of "
            f"{completion['total']} work items. Running or uncertain time is not included.")
    return Direct(text, _source("get_time_summary", {}, data))


def _tasks(db: Database, said: str, task: str | None, project: str | None, now: datetime) -> Direct | None:
    status = "incomplete" if _INCOMPLETE.search(said) else "complete" if _COMPLETE.search(said) else None
    level = "subtasks" if _SUBTASKS.search(said) else "top_level" if _TOP_LEVEL.search(said) else None
    scope = {"project": project} if project else {}
    where = f" in {project}" if project else " across all projects"
    if _DUE.search(said) and not task:
        arguments = {"status": "incomplete", "level": "work_items", "has_deadline": True, "order": "deadline", **scope}
        data = read_tool(db, "list_tasks", arguments, now=now)
        if not data["tasks"]:
            return Direct(f"No incomplete tasks{where} have a deadline.", _source("list_tasks", arguments, data))
        from backend.domain.calendar import application_today
        today = application_today(now)[0].isoformat()
        lines = [_task_line({**item, "deadline": None}) + f" — due {_day(item['deadline'])}" +
                 (" (overdue)" if item["deadline"] < today else "") for item in data["tasks"]]
        more = f"\nShowing {len(lines)} of {data['total']}; ask for more to see the rest." if data["next_offset"] is not None else ""
        return Direct(f"Upcoming deadlines{where}, earliest first:\n" + "\n".join(lines) + more,
                      _source("list_tasks", arguments, data))
    if task and status is None and level is None:
        arguments = {"query": task, **scope}
        data = read_tool(db, "search_tasks", arguments, now=now)
        if not data["tasks"]:
            return Direct(f"No current tasks match “{task}”{where}.", _source("search_tasks", arguments, data))
        lines = [_task_line(item) for item in data["tasks"]]
        more = f"\nShowing {len(lines)} of {data['total']}; ask for more to see the rest." if data["next_offset"] is not None else ""
        return Direct(f"{_count(data['total'], 'task')} {'matches' if data['total'] == 1 else 'match'} “{task}”{where}:\n" + "\n".join(lines) + more,
                      _source("search_tasks", arguments, data))
    if task or (status is None and level is None) or not _LIST.search(said):
        return None
    order = {"order": "deadline"} if status == "incomplete" else {}  # A-06: earliest deadline, then title
    arguments = {"status": status or "any", "level": level or "any", **order, **scope}
    data = read_tool(db, "list_tasks", arguments, now=now)
    noun = {"subtasks": "subtask", "top_level": "top-level task", "any": "task"}[arguments["level"]]
    kind = f"{status} {noun}" if status else noun
    if not data["tasks"]:
        return Direct(f"No {kind}s{where}.", _source("list_tasks", arguments, data))
    lines = [_task_line(item) for item in data["tasks"]]
    more = f"\nShowing {len(lines)} of {data['total']}; ask for more to see the rest." if data["next_offset"] is not None else ""
    return Direct(f"{_count(data['total'], kind)}{where}:\n" + "\n".join(lines) + more, _source("list_tasks", arguments, data))
