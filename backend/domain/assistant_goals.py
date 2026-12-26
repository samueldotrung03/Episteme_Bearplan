"""Whole-message goals: "Plan my week around my deadlines" and "I missed two days. Fix my plan".

Code reads the message, the planner lays out the work, and the result is one goal card. No model is
called and nothing is saved: only the card's own Apply changes data. Work whose day cannot be prepared
is named in the card's notes instead of failing the whole plan.
"""
from __future__ import annotations

import re
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import date, timedelta
from typing import Any
from uuid import uuid4

from pydantic import BaseModel, Field

from backend.domain import calendar
from backend.domain.action_library import declines
from backend.domain.assistant_actions import propose_action, propose_list
from backend.domain.assistant_cards import Card, CardStore
from backend.domain.assistant_planner import (
    DEFAULT_MINUTES, GOAL_ROWS, Facts, Item, Left, Row, check, facts, items_for_missed, items_for_week, schedule,
)
from backend.domain.dayplan import DayPlanService
from backend.domain.errors import InvalidInput
from backend.domain.request_words import _COUNT, _COUNTS, _SPELLINGS, _W, _WEEKDAYS, _normal, is_cancel
from backend.storage.db import Database

PLAN_DAYS = 7  # Today and the six days after it.
MAX_MISSED_DAYS = 31
MAX_RUNS = 50  # Open questions kept; the oldest make room.
ROW_KIND = "assign_task_date"
UNDO_NOTE = "Undo puts every row back, unless one of them is changed afterwards."
CANCELLED = "OK, cancelled. Nothing was changed."
DAYS_QUESTION = "Which days did you miss?"
# Label on the button, and the answer the page sends back. parse_days reads both.
DAYS_CHOICES = (("Yesterday", "yesterday"), ("The last 2 days", "the last 2 days"),
                ("The last 3 days", "the last 3 days"), ("This week so far", "this week so far"))


# --------------------------------------------------------------------------- the user's words

_OPEN = (r"(?:(?:hey|hi|ok|okay|so|and|now|then|please|(?:can|could|would|will)\s+you|help\s+me(?:\s+to)?|let\s+s|lets"
         r"|i\s+(?:want|need|would\s+like|d\s+like)\s+(?:you\s+)?to)\s+)*")
_CLOSE = r"(?:\s+(?:please|for\s+me|thanks|thank\s+you))*"

_PLAN = r"(?:plan(?:\s+out)?|organi[sz]e|sort\s+out|schedule|map\s+out)"
_DEADLINES = r"(?:(?:all|my|the|these|upcoming)\s+)*(?:deadlines?|due\s+dates?)"
_MY_WEEK = r"my\s+(?:(?:whole|entire|study|coming)\s+)?week"
_AROUND = rf"(?:\s+(?:around|by|for|with|using|based\s+on|according\s+to)\s+{_DEADLINES})?"
_WEEK_GOAL = re.compile(
    rf"{_OPEN}(?:{_PLAN}\s+{_MY_WEEK}{_AROUND}|{_PLAN}\s+(?:all\s+)?my\s+(?:upcoming\s+)?(?:deadlines|due\s+dates)"
    rf"(?:\s+(?:(?:for|in)\s+)?(?:this|the|my)\s+week)?|make\s+(?:me\s+)?a\s+(?:study\s+)?plan\s+for\s+{_MY_WEEK}{_AROUND}){_CLOSE}")

_NAMED_DAY = rf"(?:on\s+)?(?:last\s+)?(?:{_W}|yesterday)"
_COUNTED = re.compile(rf"(?:(?:the|these)\s+)?(?:(?:last|past|previous)\s+)?(?P<count>{_COUNT})\s+(?P<unit>day|week)s?")
_WEEKEND = re.compile(r"(?:(?:on|the|this|last)\s+)*weekend")
_SO_FAR = re.compile(r"this\s+week(?:\s+so\s+far)?")
_NAMED = re.compile(rf"{_NAMED_DAY}(?:\s+(?:and\s+)?{_NAMED_DAY})*")
_SPAN = "(?:" + "|".join(pattern.pattern.replace("?P<count>", "?:").replace("?P<unit>", "?:")
                         for pattern in (_COUNTED, _WEEKEND, _SO_FAR, _NAMED)) + ")"
_VAGUE = r"(?:(?:a\s+few|some|several|multiple)\s+days)"  # Days were missed, but which ones is not said.
_ANSWER = re.compile(rf"(?:(?:just|only|about|it\s+was|i\s+(?:ve\s+)?missed)\s+)*(?P<span>{_SPAN}){_CLOSE}")

_I = r"i\s+(?:(?:ve|have|just|also|really|m|am|was)\s+)*"
_BEHIND = r"(?:(?:fell|fallen|got|gotten|been)\s+)?behind"
_MISSED_SPAN = (rf"{_I}(?:missed|skipped|lost|{_BEHIND}(?:\s+(?:by|for))?)\s+(?P<span>{_SPAN}|{_VAGUE})"
                r"(?:\s+(?:in\s+a\s+row|of\s+(?:my\s+)?(?:work|plan|planned\s+work)))?")
_MISSED_SOME = rf"{_I}(?:{_BEHIND}(?:\s+(?:on|with)\s+my\s+(?:work|plan|schedule))?|missed\s+(?:some|a\s+few)\s+(?:tasks|things|work))"
_MY_PLAN = r"my\s+(?:(?:study|weekly)\s+)?(?:plan|schedule)(?:\s+for\s+(?:this|the|my)\s+week)?"
_FIX = rf"(?:(?:fix|redo|re-?\s?plan|sort\s+out|rebuild|repair|rework)\s+{_MY_PLAN}|catch\s+up\s+(?:on|with)\s+{_MY_PLAN})"
_MISSED_GOALS = tuple(re.compile(f"{_OPEN}{body}{_CLOSE}") for body in (
    rf"{_MISSED_SPAN}(?:\s+{_OPEN}(?:{_FIX}|catch\s+up))?",
    rf"{_MISSED_SOME}\s+{_OPEN}(?:{_FIX}|catch\s+up)",
    rf"{_FIX}(?:\s+(?:(?:because|since|as|after)\s+)?{_MISSED_SPAN})?",
))


@dataclass(frozen=True)
class Goal:
    kind: str  # "plan_week" | "catch_up"
    days: tuple[date, ...] | None = None  # catch_up: the missed days; None when the message does not say which.


def _span_days(said: str, today: date) -> tuple[date, ...] | None:
    def back(first: date) -> tuple[date, ...]:
        return tuple(first + timedelta(days=n) for n in range((today - first).days))

    counted = _COUNTED.fullmatch(said)
    if counted:
        count = int(counted["count"]) if counted["count"].isdecimal() else _COUNTS[" ".join(counted["count"].split())]
        count *= 7 if counted["unit"] == "week" else 1
        return back(today - timedelta(days=count)) if 1 <= count <= MAX_MISSED_DAYS else None
    if _SO_FAR.fullmatch(said):
        return back(today - timedelta(days=today.weekday()))  # Empty on a Monday.

    def latest(weekday: int, before: date) -> date:
        return before - timedelta(days=(before.weekday() - weekday) % 7 or 7)

    if _WEEKEND.fullmatch(said):
        # On a Sunday, "last weekend" is not the one still going on.
        saturday = latest(5, today - timedelta(days=1) if today.weekday() == 6 and "last" in said.split() else today)
        return tuple(day for day in (saturday, saturday + timedelta(days=1)) if day < today)
    if _NAMED.fullmatch(said):
        words = [_SPELLINGS.get(word, word) for word in said.split()]
        return tuple(sorted({today - timedelta(days=1) if word == "yesterday" else latest(_WEEKDAYS[word], today)
                             for word in words if word == "yesterday" or word in _WEEKDAYS}))
    return None


def parse_days(text: str, today: date) -> tuple[date, ...] | None:
    """The missed days a whole reply names, all before today; None when it is not such a reply."""
    found = _ANSWER.fullmatch(_normal(text))
    return _span_days(found["span"], today) if found else None


def recognise(message: str, today: date) -> Goal | None:
    """The goal a whole message states. Anything more, such as a task's name or where to move it, is not a goal."""
    said = _normal(message)
    if _WEEK_GOAL.fullmatch(said):
        return Goal("plan_week")
    for pattern in _MISSED_GOALS:
        found = pattern.fullmatch(said)
        if found:
            span = found.groupdict().get("span")
            return Goal("catch_up", _span_days(span, today) if span else None)
    return None


# --------------------------------------------------------------------------- planning


def _date(day: date) -> str:
    return f"{day:%b} {day.day}"


def _weekday(day: date) -> str:
    return f"{day:%a}, {_date(day)}"


def _minute_now(today: date) -> int | None:
    """The local minute of today, from the calendar module's clock. None when that clock shows another day."""
    local = calendar.ApplicationCalendar.from_environment().localize(calendar.datetime.now(calendar.UTC))
    return local.hour * 60 + local.minute if local.date() == today else None


def _facts(db: Database, dayplan: DayPlanService, today: date, end: date, minute: int | None, missed_from: date | None = None) -> Facts:
    return facts(db, today, end=end, free_minutes_on=lambda day, after: dayplan.free_minutes(day.isoformat(), after),
                 missed_from=missed_from, now_minute=minute)


@dataclass(frozen=True)
class _Work:
    """What one kind of goal asks the planner to place."""

    facts: Facts
    items: list[Item]
    left: list[Left]
    title: str
    nothing: str  # The answer when there is no work to place at all.


def _week_work(db: Database, dayplan: DayPlanService, goal: Goal, today: date, minute: int | None) -> _Work:
    last = today + timedelta(days=PLAN_DAYS - 1)
    found = _facts(db, dayplan, today, last, minute)
    return _Work(found, items_for_week(found), [], f"Plan for {_date(today)} – {_date(last)}",
                 f"There is nothing to plan: no open task that is overdue or due by {_date(last)} still needs a day. Nothing was changed.")


def _missed_work(db: Database, dayplan: DayPlanService, goal: Goal, today: date, minute: int | None) -> _Work:
    days = goal.days or ()
    found = _facts(db, dayplan, today, today + timedelta(days=PLAN_DAYS - 1), minute, min(days, default=today))
    # "Monday and Wednesday" leaves Tuesday out.
    found = replace(found, missed=tuple(placement for placement in found.missed if placement.day in days))
    items, left = items_for_missed(found)
    return _Work(found, items, left, "Catch-up plan",
                 "There is nothing to catch up: I found no unfinished work planned on those days. Nothing was changed.")


# Breaking a project into tasks adds its own entry here, its own question in Goals, and "create_task" rows in _proposal.
_WORK: dict[str, Callable[[Database, DayPlanService, Goal, date, int | None], _Work]] = {
    "plan_week": _week_work, "catch_up": _missed_work}


def _proposal(db: Database, row: Row) -> dict[str, Any]:
    """The change for one planned row, checked against the saved records without saving it."""
    raw = {"task_id": row.item.key, "date": row.day.isoformat()}
    if row.item.placement_id is not None:
        raw["placement_id"] = row.item.placement_id
    return propose_action(db, None, ROW_KIND, raw)


def _late_note(row: Row) -> str:
    source = f", from “{row.item.deadline_from}”" if row.item.deadline_from else ""
    return f"“{row.item.title}” is due {_weekday(row.item.deadline)}{source}, but the first day with room is {_weekday(row.day)}."


def _left_note(entry: Left, day_of: dict[str, date]) -> str:
    day = day_of.get(entry.item.placement_id or "")
    stays = f"stays on {_weekday(day)}" if day else "stays on its old day"
    if entry.reason == "fixed_time":
        return f"“{entry.item.title}” has a fixed start time or is locked, so it {stays}."
    if entry.reason == "second_missed_day":
        return f"“{entry.item.title}” was missed more than once. This other missed day {stays}."
    return f"“{entry.item.title}” takes {entry.item.minutes} minutes, longer than the free time in any one day."


def _bullets(lines: list[str]) -> str:
    return "".join(f"\n• {line}" for line in lines)


@dataclass(frozen=True)
class Step:
    """What the assistant says next, and the reply keys that go with it."""

    kind: str
    answer: str
    extra: dict[str, Any] = field(default_factory=dict)


def _run(db: Database, dayplan: DayPlanService, store: CardStore, goal: Goal, today: date, run_id: str) -> Step:
    minute = _minute_now(today)
    work = _WORK[goal.kind](db, dayplan, goal, today, minute)
    known = work.facts
    day_of = {placement.placement_id: placement.day
              for placement in (*known.missed, *(p for task in known.tasks for p in task.placements))}
    draft = schedule(work.items, known.days, today)
    ids = frozenset(day_of) | {task.task_id for task in known.tasks}
    problems = check(draft, known, today, kinds=frozenset({ROW_KIND}), known_ids=ids)
    if problems:
        return Step(goal.kind, f"The plan could not be built: {problems[0]} Nothing was changed.")

    ready: list[tuple[Row, dict[str, Any]]] = []
    left = [_left_note(entry, day_of) for entry in (*work.left, *draft.left) if entry.reason != "did_not_fit"]
    for row in draft.rows:
        try:
            ready.append((row, _proposal(db, row)))
        except InvalidInput as exc:
            left.append(f"“{row.item.title}” could not be prepared: {exc.message}")
    did_not_fit = [f"“{entry.item.title}”" + (f", due {_weekday(entry.item.deadline)}" if entry.item.deadline else "")
                   for entry in draft.left if entry.reason == "did_not_fit"]
    if not ready:
        if not did_not_fit and not left:
            return Step(goal.kind, work.nothing)
        return Step(goal.kind, "No work could be given a new day. Nothing was changed."
                    + _bullets([f"{line}: no free time in the next {PLAN_DAYS} days." for line in did_not_fit] + left))
    try:
        propose_list(db, [{name: made[name] for name in ("kind", "arguments", "expected")} for _, made in ready],
                     limit=GOAL_ROWS, kinds=frozenset({ROW_KIND}))
    except InvalidInput as exc:
        return Step(goal.kind, f"The plan could not be built: {exc.message}")

    names = {task.task_id: task.project_name for task in known.tasks}
    rows, shown = [], []
    for index, (row, made) in enumerate(ready):
        moved_from = day_of[row.item.placement_id].isoformat() if row.item.placement_id else None
        meta = {"day": row.day.isoformat(), "suggested": row.item.suggested, "no_estimate": row.item.no_estimate,
                "late": row.late, "moved_from": moved_from}
        rows.append({**{name: made[name] for name in ("kind", "arguments", "expected", "summary")}, "meta": meta})
        shown.append({"index": index, "summary": made["summary"], **meta, "project_name": names[row.item.key]})
    notes = {"late": [_late_note(row) for row, _ in ready if row.late], "did_not_fit": did_not_fit, "left": left,
             "google": False, "undo": UNDO_NOTE}
    # The minute stays with the stored card: time spent reading the plan must not use up today's room.
    card_id = store.put(rows, kinds=frozenset({ROW_KIND}), today=today, notes={**notes, "from_minute": minute})
    answer = f"Ready to review: {len(rows)} change{'s' if len(rows) != 1 else ''}. Nothing has changed yet."
    if any(row.item.placement_id for row, _ in ready):
        answer += " Moving a task takes it off the day you missed."
    return Step(goal.kind, answer, {
        "goal": {"run": run_id, "kind": goal.kind},
        "card": {"id": card_id, "kind": "goal_card", "title": work.title, "rows": shown, "notes": notes, "undoable": True}})


def recheck(db: Database, dayplan: DayPlanService, card: Card, kept_rows: list[dict[str, Any]], today: date) -> list[str]:
    """Why the ticked rows no longer fit the saved plan, in plain sentences; empty when they still do."""
    planned = [(row, row["arguments"], date.fromisoformat(day)) for row in kept_rows
               if (day := row["arguments"].get("date") or row["arguments"].get("planned_date"))]
    if not planned:
        return []
    known = _facts(db, dayplan, today, max(day for _, _, day in planned), card.notes.get("from_minute"))
    tasks = {task.task_id: task for task in known.tasks}
    again = "Ask again; nothing was changed."
    problems: list[str] = []
    needed: Counter[date] = Counter()
    for row, args, day in planned:
        if "task_id" not in args:  # A new task.
            needed[day] += args.get("estimate_minutes") or DEFAULT_MINUTES
            continue
        task = tasks.get(args["task_id"])
        if task is None:
            problems.append(f"This is no longer an open task: {row['summary']}. {again}")
            continue
        needed[day] += task.minutes
        if any(placement.day == day and placement.placement_id != args.get("placement_id") for placement in task.placements):
            problems.append(f"“{task.title}” is already planned on {_weekday(day)}. {again}")
    free = {fact.day: fact.free_minutes for fact in known.days}
    problems += [f"{_weekday(day)} no longer has room for this plan. {again}"
                 for day, minutes in sorted(needed.items()) if minutes > free.get(day, 0)]
    return problems


# --------------------------------------------------------------------------- the conversation


class GoalState(BaseModel):
    """What the page sends back: the answer to a goal question, or the goal card that is open."""

    run: str | None = Field(default=None, max_length=100)
    answer: str | None = Field(default=None, max_length=200)
    card: str | None = Field(default=None, max_length=100)


class Goals:
    """Open goal questions, in memory only. One assistant request runs at a time, so there is no lock."""

    def __init__(self, db: Database, dayplan: DayPlanService, store: CardStore) -> None:
        self._db, self._dayplan, self._store = db, dayplan, store
        self._runs: dict[str, str] = {}  # run id -> kind of goal
        self._last: str | None = None  # The question just asked. A typed answer comes without its run id.

    def forget(self) -> None:
        """The message is about something else, so a typed answer is no longer expected."""
        if self._last is not None:
            self._runs.pop(self._last, None)
            self._last = None

    def resume(self, state: GoalState, message: str, today: date) -> Step | None:
        """Continue an open question or cancel an open card. None when the message does neither."""
        if state.run is not None:
            # A pressed button: its answer counts, and the message is only its label.
            if self._last == state.run:
                self._last = None
            kind = self._runs.pop(state.run, None)
            if kind is None:
                return Step("catch_up", "That question is no longer open. Send your request again; nothing was changed.")
            return self._begin(Goal(kind, parse_days(state.answer or "", today)), today)
        asked = self._runs.get(self._last) if self._last is not None else None
        self.forget()
        if asked is not None:
            days = parse_days(message, today)
            if days is not None:
                return self._begin(Goal(asked, days), today)
        if state.card is not None and (is_cancel(message) or declines(message)):
            if self._close(state.card):
                return Step("goal_card", CANCELLED, {"replaces": True})
            return Step("goal_card", "That plan was already saved. Use its Undo to take it back.")
        return None

    def start(self, state: GoalState, message: str, today: date) -> Step | None:
        """A new goal, which also replaces an open card. None when the message is not a goal."""
        goal = recognise(message, today)
        if goal is None:
            return None
        replaces = state.card is not None and self._close(state.card)
        step = self._begin(goal, today)
        return replace(step, extra={**step.extra, "replaces": replaces})

    def _close(self, card_id: str) -> bool:
        """Discard an open card; False only when it was already saved."""
        if self._store.discard(card_id):
            return True
        card = self._store.get(card_id)
        return card is None or card.operation_id is None

    def _begin(self, goal: Goal, today: date) -> Step:
        run_id = str(uuid4())
        if goal.kind != "catch_up" or goal.days is not None:
            return _run(self._db, self._dayplan, self._store, goal, today, run_id)
        self._runs = dict([*self._runs.items(), (run_id, goal.kind)][-MAX_RUNS:])
        self._last = run_id
        return Step(goal.kind, DAYS_QUESTION, {
            "goal": {"run": run_id, "kind": goal.kind, "asks": "days"},
            "choices": [{"label": label, "goal_answer": answer} for label, answer in DAYS_CHOICES]})
