"""Rule-based day plans: preview, apply once, reverse.

A preview only reads. It lays flexible work into the free minutes of one day and
says why. Apply redoes the same draft inside the write transaction and saves it only
if nothing it depends on has changed. Blocks are private wall-clock minutes; this
module never writes placement_times, tasks, timers, coins or provider records.

The injected callables must be plain reads on the connection they are given:
busy_windows(conn, day) -> [(start_minute, end_minute)] and
academic_needs(conn, day) -> [dict], as in intake.py and academic.py.
"""

from __future__ import annotations

import hashlib
import json
import sqlite3
from collections import defaultdict
from datetime import UTC, date, datetime, time, timedelta
from uuid import UUID

from backend.domain.calendar import ApplicationCalendar, application_today
from backend.domain.errors import InvalidInput
from backend.domain.planning import (
    _check_already_planned, _create_placement_tx, _day_order, _planned_date,
    _remove_placement_tx, _require_leaf, _require_open_week, _save_order, week_bounds,
)
from backend.domain.streaks import allocate_confirmed_time
from backend.domain.weeks import _closed_week
from backend.storage.db import Database, utc_now

DAY_MINUTES = 1440
DEFAULT_START, DEFAULT_END = 9 * 60, 17 * 60
SMALL_STEP = 15  # The shortest block a draft makes by itself, and the smaller step it offers.
HORIZON_DAYS = 56  # Latest starts are worked out for deadlines up to eight weeks ahead.
MAX_TASKS = 200
MAX_BUDGET = 7 * DAY_MINUTES
MINUTE_US = 60_000_000

_PLAN_FIELDS = {"day", "start_minute", "end_minute", "cutoff_day", "cutoff_minute", "task_ids", "moves", "step_minutes", "override_budgets"}
_PREFERENCES = {"budgets", "parked", "snoozed", "protected", "semester_mode", "quiet_mode"}


class DayPlanConflict(InvalidInput):
    """Saved work no longer matches what was reviewed. Nothing was changed."""


# --------------------------------------------------------------------------- input


def _json(value: object) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)


def _integer(value: object, field: str, low: int, high: int) -> int:
    if type(value) is not int or not low <= value <= high:
        raise InvalidInput(field, f"Use a whole number from {low} to {high}.")
    return value


def _flag(value: object, field: str) -> bool:
    if type(value) is not bool:
        raise InvalidInput(field, "Use true or false.")
    return value


def _ids(value: object, field: str) -> list[str]:
    if not isinstance(value, list) or any(not isinstance(item, str) for item in value) or len(set(value)) != len(value):
        raise InvalidInput(field, "Use a list of different task IDs.")
    return sorted(value)


def _mapping(value: object, field: str) -> dict:
    if not isinstance(value, dict) or any(not isinstance(key, str) for key in value):
        raise InvalidInput(field, "Use an object.")
    return value


def _operation_id(value: object, field: str = "operation_id") -> str:
    try:
        if isinstance(value, str) and str(UUID(value)) == value:
            return value
    except ValueError:
        pass
    raise InvalidInput(field, "Use a lowercase UUID with dashes; keep it when retrying.")


def _plan(value: object, today: str | None = None) -> dict:
    """Normalize a plan request without reading saved data or the clock, so a replay can match it first.

    `today` is given for a preview only. A start or cut-off left out stays None
    here; _draft fills it in and shows it in the draft's plan.
    """
    value = _mapping(value, "plan")
    if set(value) - _PLAN_FIELDS:
        raise InvalidInput("plan", "Unknown planning field.")
    day = today if value.get("day") is None else value["day"]
    if day is None:
        raise InvalidInput("day", "Send the day shown in the preview.")
    start = value.get("start_minute")
    if start is not None:
        _integer(start, "start_minute", 0, DAY_MINUTES)
    end = _integer(value.get("end_minute", DEFAULT_END), "end_minute", 0, DAY_MINUTES)
    first = DEFAULT_START if start is None else start
    # A preview made after the window ended shows an empty one, which Apply must accept.
    if first > end or first == end and (today is not None or start is None):
        raise InvalidInput("end_minute", "The window must end after it starts.")
    cutoff, cutoff_day = value.get("cutoff_minute"), value.get("cutoff_day")
    if cutoff is not None:
        _integer(cutoff, "cutoff_minute", 0, DAY_MINUTES)
    task_ids = value.get("task_ids")
    if task_ids is not None:
        task_ids = _ids(task_ids, "task_ids")
        if len(task_ids) > MAX_TASKS:
            raise InvalidInput("task_ids", f"Choose {MAX_TASKS} tasks or fewer.")
    moves = _mapping(value.get("moves", {}), "moves")
    if any(not isinstance(source, str) for source in moves.values()):
        raise InvalidInput("moves", "Give a placement ID for each task to move.")
    steps = {task_id: _integer(step, "step_minutes", 1, DAY_MINUTES)
             for task_id, step in _mapping(value.get("step_minutes", {}), "step_minutes").items()}
    return {"day": _planned_date(day), "start_minute": start, "end_minute": end, "task_ids": task_ids,
            "cutoff_day": None if cutoff_day is None else _planned_date(cutoff_day), "cutoff_minute": cutoff,
            "moves": dict(moves), "step_minutes": steps,
            "override_budgets": _flag(value.get("override_budgets", False), "override_budgets")}


# --------------------------------------------------------------------------- time


def _merge(spans: list) -> list[list[int]]:
    merged: list[list[int]] = []
    for start, end in sorted(spans):
        if merged and start <= merged[-1][1]:
            merged[-1][1] = max(end, merged[-1][1])
        else:
            merged.append([start, end])
    return merged


def _gaps(occupied: list, start: int, end: int) -> list[list[int]]:
    free, cursor = [], start
    for lo, hi in _merge(occupied):
        if cursor < min(lo, end):
            free.append([cursor, min(lo, end)])
        cursor = max(cursor, hi)
    if cursor < end:
        free.append([cursor, end])
    return free


def _size(spans: list) -> int:
    return sum(end - start for start, end in spans)


def _skipped_minutes(day: str) -> list[list[int]]:
    """Clock minutes that never happen because the clocks go forward that day."""
    calendar = ApplicationCalendar.from_environment()
    midnight = datetime.combine(date.fromisoformat(day), time.min)

    def instant(wall: datetime) -> datetime:
        return (wall.replace(tzinfo=calendar.zone) if calendar.zone else wall).astimezone(UTC)

    if instant(midnight + timedelta(days=1)) - instant(midnight) >= timedelta(days=1):
        return []
    skipped = []
    for minute in range(DAY_MINUTES):
        wall = midnight + timedelta(minutes=minute)
        if calendar.localize(instant(wall)).replace(tzinfo=None) != wall:
            skipped.append([minute, minute + 1])
    return _merge(skipped)


def _confirmed(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    """Corrected, finished intervals only: the same evidence daily streaks count."""
    return conn.execute(
        "SELECT i.started_at, i.ended_at, i.active_microseconds, s.task_id, s.project_id "
        "FROM timer_intervals i JOIN timer_sessions s ON s.id = i.session_id "
        "WHERE s.state = 'finished' AND i.ended_at IS NOT NULL AND NOT EXISTS "
        "(SELECT 1 FROM timer_interruptions x WHERE x.session_id = s.id AND x.resolved_at IS NULL) "
        "ORDER BY i.started_at, i.id").fetchall()


def _by_day(calendar: ApplicationCalendar, row: sqlite3.Row) -> dict[str, int]:
    """One interval's credit by local date, split by the same rule as streaks and statistics."""
    totals: defaultdict[date, int] = defaultdict(int)
    allocate_confirmed_time(totals, calendar, row["started_at"], row["ended_at"], row["active_microseconds"])
    return {day.isoformat(): credit for day, credit in totals.items()}


# --------------------------------------------------------------------------- saved rows


def _tasks(conn: sqlite3.Connection) -> dict[str, dict]:
    return {row["id"]: dict(row) for row in conn.execute(
        "SELECT t.id, t.title, t.project_id, t.deadline, t.estimate_minutes, t.completed_at, t.revision, "
        "EXISTS (SELECT 1 FROM tasks c WHERE c.parent_id = t.id) AS is_parent "
        "FROM tasks t ORDER BY t.created_at, t.rowid")}


def _placements(conn: sqlite3.Connection, placement_id: str | None = None) -> list[dict]:
    """Every placement, or just one. A cleared block keeps only its revision."""
    where, values = ("", ()) if placement_id is None else ("WHERE p.id = ? ", (placement_id,))
    return [dict(row) for row in conn.execute(
        "SELECT p.id, p.task_id, p.planned_date, p.revision, t.start_time, "
        "b.start_minute, b.end_minute, COALESCE(b.locked, 0) AS locked, b.revision AS block_revision "
        "FROM planned_items p LEFT JOIN placement_times t ON t.placement_id = p.id "
        f"LEFT JOIN dayplan_blocks b ON b.placement_id = p.id {where}ORDER BY p.planned_date, p.created_at, p.rowid", values)]


def _fixed_span(placement: dict, task: dict) -> tuple[int, int, str] | None:
    """The time a placement holds whatever else is planned, or None if it is flexible."""
    if task["completed_at"] and not placement["locked"]:
        return None  # Finished work needs no more time.
    has_block = placement["start_minute"] is not None
    if placement["start_time"]:
        hours, minutes = placement["start_time"].split(":")
        start = int(hours) * 60 + int(minutes)
        length = task["estimate_minutes"] or (placement["end_minute"] - placement["start_minute"] if has_block else None)
        if length is None:
            return start, DAY_MINUTES, "Has a start time but no known length, so the rest of the day is held"
        return start, min(DAY_MINUTES, start + length), "Has a start time you set"
    return (placement["start_minute"], placement["end_minute"], "Locked by you") if placement["locked"] else None


def _coverage(placements: list[dict], tasks: dict[str, dict], day: str, today: str, cutoff: int, moving: set) -> dict[str, dict]:
    """Time already set aside for each task, the only time that counts towards its remaining work.

    before: spans by date on other days, up to the deadline day; late: minutes after it,
    which count for nothing; here: minutes fixed on the planned day. Only time still ahead
    of today's cut-off counts, and never the placements this plan is moving.
    """
    found = {task_id: {"before": {}, "late": 0, "here": 0} for task_id in tasks}
    for placement in placements:
        when, task = placement["planned_date"], tasks[placement["task_id"]]
        if when < today or placement["id"] in moving:
            continue
        fixed, block = _fixed_span(placement, task), placement["start_minute"] is not None
        if placement["start_time"] and task["estimate_minutes"] is None and not block:
            continue  # A start time of unknown length.
        if not fixed and (not block or when == day):
            continue  # Unlocked work on the planned day is laid out again.
        start, end = fixed[:2] if fixed else (placement["start_minute"], placement["end_minute"])
        start = max(start, cutoff) if when == today else start
        if start >= end:
            continue
        saved = found[task["id"]]
        if when == day:
            saved["here"] = end - start
        elif task["deadline"] and when > task["deadline"]:
            saved["late"] += end - start
        else:
            saved["before"][when] = [[start, end]]
    return found


def _saved(conn: sqlite3.Connection, placement_id: str) -> dict | None:
    """What a plan may change about one placement, plus its place in the day's order."""
    row = next(iter(_placements(conn, placement_id)), None)
    if row is None:
        return None
    order = [item["id"] for item in _day_order(conn, row["planned_date"])]
    block = None if row["start_minute"] is None else [row["start_minute"], row["end_minute"], row["locked"]]
    return {"task_id": row["task_id"], "planned_date": row["planned_date"], "start_time": row["start_time"],
            "block": block, "index": order.index(placement_id)}


def _same(first: dict | None, second: dict | None) -> bool:
    """Equal apart from day order, which shifts when other placements come and go."""
    def content(saved: dict | None) -> dict | None:
        return saved and {key: value for key, value in saved.items() if key != "index"}
    return content(first) == content(second)


def _set_block(conn: sqlite3.Connection, placement_id: str, block: list | None) -> None:
    if block is None:
        # The row stays, so a later block never repeats a revision an old screen may hold.
        conn.execute("UPDATE dayplan_blocks SET start_minute = NULL, end_minute = NULL, locked = 0, revision = revision + 1 "
                     "WHERE placement_id = ?", (placement_id,))
        return
    conn.execute(
        "INSERT INTO dayplan_blocks (placement_id, start_minute, end_minute, locked) VALUES (?, ?, ?, ?) "
        "ON CONFLICT(placement_id) DO UPDATE SET start_minute = excluded.start_minute, "
        "end_minute = excluded.end_minute, locked = excluded.locked, revision = dayplan_blocks.revision + 1",
        (placement_id, *block))


def _move(conn: sqlite3.Connection, placement_id: str, source: str, day: str, index: int | None = None) -> None:
    """move_placement inside this transaction, optionally back to a remembered place."""
    conn.execute("UPDATE planned_items SET planned_date = ?, updated_at = ?, revision = revision + 1 WHERE id = ?",
                 (day, utc_now(), placement_id))
    order = [row["id"] for row in _day_order(conn, day) if row["id"] != placement_id]
    order.insert(len(order) if index is None else index, placement_id)
    _save_order(conn, [row["id"] for row in _day_order(conn, source)])
    _save_order(conn, order)


# --------------------------------------------------------------------------- drafting


def _start_by(free_on, day: str, deadline: str | None, minutes: int | None, *, before: bool = False) -> tuple[str | None, str]:
    """(latest start date, status) for one piece of work on its own.

    Counts free minutes back from the deadline: that day included for a task,
    excluded (before=True) for an exam. Other work competing for the time is not counted.
    """
    if deadline is None:
        return None, "no_deadline"
    if deadline < day:
        return None, "overdue"
    if minutes is None:
        return None, "unknown_estimate"
    first, cursor = date.fromisoformat(day), date.fromisoformat(deadline)
    if (cursor - first).days > HORIZON_DAYS:
        return None, "beyond_horizon"
    if before:
        cursor -= timedelta(days=1)
    while cursor >= first:
        minutes -= _size(free_on(cursor.isoformat()))
        if minutes <= 0:
            return cursor.isoformat(), "start_by"
        cursor -= timedelta(days=1)
    return None, "cannot_fit"


def _need(need: dict, free_on, day: str) -> dict:
    """Explain one accepted exam-preparation need. It is not a task, so it is never placed."""
    try:
        deadline = _planned_date(need.get("deadline"))
    except InvalidInput:
        deadline = None
    minutes = need.get("estimated_minutes")
    minutes = minutes if type(minutes) is int and minutes > 0 else None
    latest, status = _start_by(free_on, day, deadline, minutes, before=True)
    today = status == "cannot_fit" or status == "start_by" and latest <= day
    reason = {
        "start_by": f"About {minutes} minutes of preparation must start by {latest} to fit before {deadline}.",
        "cannot_fit": f"About {minutes} minutes of preparation no longer fit before {deadline}.",
        "unknown_estimate": "Preparation time is unknown, so no latest start can be given.",
        "no_deadline": "The date is unknown, so no latest start can be given.",
        "overdue": f"The saved date {deadline} has passed.",
        "beyond_horizon": f"The date {deadline} is more than {HORIZON_DAYS} days away.",
    }[status]
    disputed = bool(need.get("deadline_disputed"))
    if disputed:
        reason += " Another reading of the source gives a different date, so check it."
    return {"course_id": need.get("course_id"), "assessment_key": need.get("assessment_key"), "title": need.get("title"),
            "deadline": deadline, "deadline_disputed": disputed, "estimated_minutes": minutes, "uncertainty": need.get("uncertainty"),
            "source_refs": need.get("source_refs") or [], "latest_start": latest, "start_status": status,
            "needs_work_today": today, "reason": reason}


class DayPlanService:
    def __init__(self, db: Database, busy_windows=None, academic_needs=None, now=None) -> None:
        self.db = db
        self._busy = busy_windows or (lambda conn, day: [])
        self._needs = academic_needs or (lambda conn, day: [])
        self._now = now or (lambda: datetime.now(UTC))

    def _today(self) -> str:
        return application_today(self._now())[0].isoformat()

    # ----------------------------------------------------------------- preferences

    def preferences(self) -> dict:
        with self.db.read() as conn:
            return self._preferences(conn)

    def _preferences(self, conn: sqlite3.Connection) -> dict:
        row = conn.execute("SELECT revision, body_json FROM dayplan_preferences WHERE id = 1").fetchone()
        return {"revision": row["revision"], **json.loads(row["body_json"])}

    def save_preferences(self, expected_revision: int, body: dict) -> dict:
        body = _mapping(body, "preferences")
        if set(body) != _PREFERENCES:
            raise InvalidInput("preferences", "Send every planning preference.")
        clean = {
            "budgets": {key: _integer(value, "budgets", 0, MAX_BUDGET)
                        for key, value in _mapping(body["budgets"], "budgets").items()},
            "parked": _ids(body["parked"], "parked"),
            "snoozed": {key: _planned_date(value) for key, value in _mapping(body["snoozed"], "snoozed").items()},
            "protected": {},
            "semester_mode": _flag(body["semester_mode"], "semester_mode"),
            "quiet_mode": _flag(body["quiet_mode"], "quiet_mode"),
        }
        for day, spans in _mapping(body["protected"], "protected").items():
            if not isinstance(spans, list) or any(not isinstance(span, (list, tuple)) or len(span) != 2 for span in spans):
                raise InvalidInput("protected", "Give each protected time as a start and an end minute.")
            for start, end in spans:
                if _integer(start, "protected", 0, DAY_MINUTES) >= _integer(end, "protected", 0, DAY_MINUTES):
                    raise InvalidInput("protected", "A protected time must end after it starts.")
            clean["protected"][_planned_date(day)] = _merge(spans)
        with self.db.write() as conn:
            saved = self._preferences(conn)
            if saved["revision"] != expected_revision:
                raise DayPlanConflict("expected_revision", "Planning preferences changed. Reload them and try again; nothing was saved.")
            # Entries saved earlier may name work that has since gone or gained subtasks;
            # they do nothing, and must not stop the rest being saved.
            for task_id in (set(clean["parked"]) - set(saved["parked"])) | (set(clean["snoozed"]) - set(saved["snoozed"])):
                _require_leaf(conn, task_id)
            for project_id in set(clean["budgets"]) - set(saved["budgets"]):
                self._require_project(conn, project_id)
            conn.execute("UPDATE dayplan_preferences SET revision = revision + 1, body_json = ? WHERE id = 1", (_json(clean),))
            return self._preferences(conn)

    @staticmethod
    def _require_project(conn: sqlite3.Connection, project_id: str) -> None:
        if not conn.execute("SELECT 1 FROM projects WHERE id = ?", (project_id,)).fetchone():
            raise InvalidInput("project_id", "Choose an existing project.")

    # ----------------------------------------------------------------- blocks

    def blocks(self, day: str | None = None) -> dict:
        day = _planned_date(self._today() if day is None else day)
        with self.db.read() as conn:
            conn.execute("BEGIN")
            tasks = _tasks(conn)
            found = [p for p in _placements(conn) if p["planned_date"] == day and p["start_minute"] is not None]
        return {"day": day, "blocks": [self._block(p, tasks[p["task_id"]])
                                       for p in sorted(found, key=lambda p: (p["start_minute"], p["end_minute"], p["id"]))]}

    @staticmethod
    def _block(placement: dict, task: dict) -> dict:
        return {"placement_id": placement["id"], "task_id": task["id"], "title": task["title"],
                "day": placement["planned_date"], "start_minute": placement["start_minute"],
                "end_minute": placement["end_minute"], "locked": bool(placement["locked"]),
                "revision": placement["block_revision"]}

    def edit_block(self, placement_id: str, expected_revision: int, *, locked: bool | None = None,
                   start_minute: int | None = None, end_minute: int | None = None) -> dict:
        """The user's own change to one block. A locked block must be unlocked to change its time."""
        with self.db.write() as conn:
            row = next(iter(_placements(conn, placement_id)), None)
            if row is None or row["start_minute"] is None or row["block_revision"] != expected_revision:
                raise DayPlanConflict("expected_revision", "This block changed or is gone. Reload the day; nothing was saved.")
            _require_open_week(conn, row["planned_date"])
            keep = bool(row["locked"]) if locked is None else _flag(locked, "locked")
            start = row["start_minute"] if start_minute is None else _integer(start_minute, "start_minute", 0, DAY_MINUTES)
            end = row["end_minute"] if end_minute is None else _integer(end_minute, "end_minute", 0, DAY_MINUTES)
            if start >= end:
                raise InvalidInput("end_minute", "A block must end after it starts.")
            if row["locked"] and keep and (start, end) != (row["start_minute"], row["end_minute"]):
                raise DayPlanConflict("locked", "Unlock this block before changing its time; nothing was saved.")
            _set_block(conn, placement_id, [start, end, int(keep)])
            [row] = _placements(conn, placement_id)
            return self._block(row, _tasks(conn)[row["task_id"]])

    # ----------------------------------------------------------------- free time

    def free_minutes(self, day: str, after_minute: int | None = None) -> int:
        """Minutes of the default window left on one day, counted as a draft counts a day other than its own.

        Untimed, unlocked work planned that day is not taken off. The part of today already gone is taken off
        only when `after_minute` is given: then free time before that minute of the day does not count.
        """
        day = _planned_date(day)
        with self.db.read() as conn:
            conn.execute("BEGIN")
            prefs, tasks = self._preferences(conn), _tasks(conn)
            fixed = [_fixed_span(p, tasks[p["task_id"]]) for p in _placements(conn) if p["planned_date"] == day]
            busy = [[max(0, lo), min(DAY_MINUTES, hi)] for lo, hi in self._busy(conn, day)]
        spans = [[span[0], span[1]] for span in fixed if span] + [span for span in busy if span[0] < span[1]]
        start = DEFAULT_START if after_minute is None else max(DEFAULT_START, after_minute)
        return _size(_gaps(spans + prefs["protected"].get(day, []) + _skipped_minutes(day), start, DEFAULT_END))

    # ----------------------------------------------------------------- preview

    def preview(self, plan: dict) -> dict:
        plan = _plan(plan, self._today())
        with self.db.read() as conn:
            conn.execute("BEGIN")
            return self._draft(conn, plan)

    def _draft(self, conn: sqlite3.Connection, plan: dict) -> dict:
        day, start, end = plan["day"], plan["start_minute"], plan["end_minute"]
        now = ApplicationCalendar.from_environment().localize(self._now())
        today = now.date().isoformat()
        if day < today:
            raise DayPlanConflict("day", "That day is over. Plan today or a later day; nothing was changed.")
        # Now, rounded up to five minutes: what lies before it has passed.
        passed = -(-(now.hour * 60 + now.minute + bool(now.second or now.microsecond)) // 5) * 5
        if plan["cutoff_day"] not in (None, today):
            raise DayPlanConflict("cutoff_day", "This plan was made on another day. Review a new preview; nothing was changed.")
        cutoff = passed if plan["cutoff_minute"] is None else plan["cutoff_minute"]
        if cutoff > passed:
            raise InvalidInput("cutoff_minute", "The cut-off cannot be later than now.")
        if start is None:
            start = min(end, max(DEFAULT_START, passed)) if day == today else DEFAULT_START
        plan = {**plan, "start_minute": start, "cutoff_day": today, "cutoff_minute": cutoff}
        window_note = "This day's planning window is already over; choose a later end to plan more of it" if start == end else None
        _require_open_week(conn, day)
        prefs, tasks, placements = self._preferences(conn), _tasks(conn), _placements(conn)
        by_id = {p["id"]: p for p in placements}
        on_day: dict[str, list[dict]] = {}
        for placement in placements:
            on_day.setdefault(placement["planned_date"], []).append(placement)
        existing = {p["task_id"]: p for p in on_day.get(day, [])}
        moves, steps = plan["moves"], plan["step_minutes"]

        if plan["task_ids"] is None:
            selected = [task_id for task_id, task in tasks.items() if not task["is_parent"] and not task["completed_at"]]
        else:
            for task_id in plan["task_ids"]:
                _require_leaf(conn, task_id)
            selected = [task_id for task_id in tasks if task_id in set(plan["task_ids"])]
        for field, named in (("moves", moves), ("step_minutes", steps)):
            if set(named) - set(selected):
                raise InvalidInput(field, "Name only unfinished tasks that are part of this plan.")
        for task_id, source_id in moves.items():
            source = by_id.get(source_id)
            if source is None or source["task_id"] != task_id:
                raise DayPlanConflict("moves", "A planned day to move has changed. Refresh the plan; nothing was changed.")
            _require_open_week(conn, source["planned_date"])
            if source["start_time"] or source["locked"]:
                raise DayPlanConflict("moves", "Unlock this work or clear its start time before moving it; nothing was changed.")
            _check_already_planned(conn, task_id, day, except_id=source_id)

        calendar, monday = ApplicationCalendar.from_environment(), week_bounds(day)[0]
        week = {(monday + timedelta(days=n)).isoformat() for n in range(7)}
        recorded: dict[str, int] = {}
        project_week: dict[str, int] = {}
        for row in _confirmed(conn):
            recorded[row["task_id"]] = recorded.get(row["task_id"], 0) + row["active_microseconds"]
            for when, credit in _by_day(calendar, row).items():
                if when in week:
                    project_week[row["project_id"]] = project_week.get(row["project_id"], 0) + credit

        coverage = _coverage(placements, tasks, day, today, cutoff, set(moves.values()))

        # Sort the selected tasks into work to rank and work the user set aside.
        items, excluded = [], []
        left: dict[str, int | None] = {}  # What still needs a place: None if unknown, 0 if covered.
        for task_id in selected:
            task, placed = tasks[task_id], existing.get(task_id)
            reason = None
            if task["completed_at"]:
                reason = "Already complete"
            elif task_id in prefs["parked"]:
                reason = "Parked by you"
            elif prefs["snoozed"].get(task_id, day) > day:
                reason = f"Snoozed by you until {prefs['snoozed'][task_id]}"
            if reason:
                excluded.append({"task_id": task_id, "title": task["title"], "reason": reason})
                continue
            estimate, spent = task["estimate_minutes"], recorded.get(task_id, 0) // MINUTE_US
            remaining = estimate - spent if estimate is not None and spent < estimate else None
            blocked = sum(_size(spans) for spans in coverage[task_id]["before"].values())
            left[task_id] = remaining and max(0, remaining - blocked - coverage[task_id]["here"])
            items.append({
                "task_id": task_id, "title": task["title"], "project_id": task["project_id"], "deadline": task["deadline"],
                "estimate_minutes": estimate, "recorded_minutes": spent, "remaining_minutes": remaining,
                "blocked_elsewhere_minutes": blocked, "blocked_after_deadline_minutes": coverage[task_id]["late"],
                "fixed": bool(placed and _fixed_span(placed, task)), "reasons": [],
            })
        flexible = {item["task_id"] for item in items
                    if not item["fixed"] and (left[item["task_id"]] or steps.get(item["task_id"]))}

        # Existing blocks stay put unless this draft can lay their work out again.
        held = []
        for placement in on_day.get(day, []):
            task = tasks[placement["task_id"]]
            span = _fixed_span(placement, task)
            if span is None and placement["start_minute"] is not None and not task["completed_at"] and task["id"] not in flexible:
                span = placement["start_minute"], placement["end_minute"], "Existing block kept where it is"
            if span:
                held.append({"placement_id": placement["id"], "task_id": task["id"], "title": task["title"],
                             "start_minute": span[0], "end_minute": span[1], "reason": span[2]})

        cache: dict[str, list[list[int]]] = {}
        busy_on: dict[str, list[list[int]]] = {}

        def free_on(when: str) -> list[list[int]]:
            if when not in cache:
                first, last = (start, end) if when == day else (DEFAULT_START, DEFAULT_END)
                if when == day:
                    spans = [[h["start_minute"], h["end_minute"]] for h in held]
                else:
                    fixed = (_fixed_span(p, tasks[p["task_id"]]) for p in on_day.get(when, []))
                    spans = [[span[0], span[1]] for span in fixed if span]
                busy = [[max(0, lo), min(DAY_MINUTES, hi)] for lo, hi in self._busy(conn, when)]
                busy_on[when] = _merge([span for span in busy if span[0] < span[1]])
                cache[when] = _gaps(spans + busy_on[when] + prefs["protected"].get(when, []) + _skipped_minutes(when), first, last)
            return cache[when]

        free = [list(span) for span in free_on(day)]
        capacity, longest = _size(free), max((hi - lo for lo, hi in free), default=0)
        raw_needs = self._needs(conn, day)
        needs = [_need(need, free_on, day) for need in raw_needs]

        order = {task_id: index for index, task_id in enumerate(tasks)}
        for item in items:
            task_id, deadline, remaining = item["task_id"], item["deadline"], item["remaining_minutes"]
            if item["fixed"] or left[task_id] == 0:
                latest, status = None, "fixed" if item["fixed"] else "blocked_elsewhere"
            else:
                # Its own time on other days is already counted, so it is not free for it again.
                own = coverage[task_id]["before"]
                latest, status = _start_by(lambda when: [gap for lo, hi in free_on(when) for gap in _gaps(own.get(when, []), lo, hi)],
                                           day, deadline, left[task_id])
            urgent = status == "cannot_fit" or status == "start_by" and latest <= day
            planned = task_id in moves or task_id in existing
            tier = (0 if deadline and deadline <= day else 1 if urgent else 2 if planned else 3 if deadline else 4)
            item.update(latest_start=latest, start_status=status, required=tier < 3 or plan["task_ids"] is not None)
            item["sort"] = (tier, deadline or "9999-12-31", order[task_id])
            reasons = item["reasons"]
            if deadline is None:
                reasons.append("No deadline")
            else:
                reasons.append(f"{'Overdue since' if deadline < day else 'Due'} {deadline}; the deadline is not changed")
            if status == "cannot_fit":
                reasons.append("The remaining time no longer fits before the deadline")
            elif urgent:
                reasons.append("Must start today to fit before the deadline")
            if item["fixed"]:
                reasons.append("Already has a fixed time this day" if coverage[item["task_id"]]["here"] or not left[item["task_id"]]
                               else "Its fixed time this day has passed")
            elif planned:
                reasons.append("You chose this day for it")
            if item["blocked_elsewhere_minutes"]:
                reasons.append(f"{item['blocked_elsewhere_minutes']} minutes are already set aside on other days")
            if item["blocked_after_deadline_minutes"]:
                reasons.append(f"{item['blocked_after_deadline_minutes']} minutes set aside after the deadline are not counted")
            if item["estimate_minutes"] is None:
                reasons.append("No estimate, so the time it needs is unknown")
            elif remaining is None:
                reasons.append("Recorded time has reached the estimate, so the time left is unknown")
        items.sort(key=lambda item: item.pop("sort"))

        # Lay out work in rank order: the first gap that holds it, else part of it in the longest gap.
        slots = [list(span) for span in free]
        changes, leftover, unknown = [], [], []
        used = {project: spent // MINUTE_US for project, spent in project_week.items()}
        required = known = 0
        for item in items:
            task_id, project = item["task_id"], item["project_id"]
            if not item["fixed"] and item["remaining_minutes"] is None:
                unknown.append(task_id)
            if item["fixed"] and left[task_id]:  # Its time stays put, but does not cover the work.
                known += left[task_id]
                required += left[task_id] if item["required"] else 0
                leftover.append({"task_id": task_id, "title": item["title"], "minutes": left[task_id],
                                 "placed_minutes": coverage[task_id]["here"], "required": item["required"], "smaller_step_minutes": None,
                                 "reason": "Its fixed time still ahead this day is shorter than the work left" if coverage[task_id]["here"]
                                 else "Its fixed time this day has passed. Unlock it or clear its start time to plan the rest"})
            if task_id not in flexible:
                continue
            wanted = steps.get(task_id) or left[task_id]
            work = wanted if left[task_id] is None else left[task_id]  # 0 for a chosen step beyond covered work.
            known += work
            required += work if item["required"] else 0
            limit, budget = wanted, prefs["budgets"].get(project)
            if budget is not None and not plan["override_budgets"]:
                limit = min(wanted, max(0, budget - used.get(project, 0)))
            slot = next((s for s in slots if s[1] - s[0] >= limit), None) or max(slots, key=lambda s: s[1] - s[0], default=None)
            length = min(limit, slot[1] - slot[0]) if slot else 0
            if length < min(SMALL_STEP, wanted):
                length = 0
            source = by_id[moves[task_id]] if task_id in moves else existing.get(task_id)
            block = source and source["start_minute"] is not None
            change = {"task_id": task_id, "title": item["title"], "placement_id": source and source["id"],
                      "from_day": source and source["planned_date"],
                      "from_start_minute": source["start_minute"] if block else None,
                      "from_end_minute": source["end_minute"] if block else None,
                      "day": day, "start_minute": None, "end_minute": None}
            if length:
                change.update(start_minute=slot[0], end_minute=slot[0] + length)
                slot[0] += length
                used[project] = used.get(project, 0) + length
                if source is None:
                    change["action"] = "add"
                elif source["planned_date"] != day:
                    change["action"] = "move"
                else:
                    same = (source["start_minute"], source["end_minute"]) == (change["start_minute"], change["end_minute"])
                    change["action"] = "keep" if same else "retime"
                changes.append(change)
            elif block and source["planned_date"] == day:
                changes.append({**change, "action": "clear"})
            if work > length or not length:
                if window_note:
                    reason = window_note
                elif length == wanted:
                    reason = "You chose a shorter step for this day"
                elif length == limit or limit < min(SMALL_STEP, wanted):
                    reason = "The weekly budget you set for this project is reached; you can override it"
                else:
                    reason = "Not enough free time in this window"
                room = max((hi - lo for lo, hi in slots), default=0)
                leftover.append({"task_id": task_id, "title": item["title"], "minutes": work - length, "placed_minutes": length,
                                 "required": item["required"], "reason": reason,
                                 "smaller_step_minutes": (min(SMALL_STEP, wanted, room) or None) if not length else None})
        changes.sort(key=lambda c: (c["start_minute"] is not None, c["start_minute"] or 0, order[c["task_id"]]))

        def suggestion(item: dict) -> dict:
            step, work = min(SMALL_STEP, longest), left[item["task_id"]]
            offer = step if step and not item["fixed"] and (work is None or work > step) else None
            return {"task_id": item["task_id"], "title": item["title"], "reasons": item["reasons"], "smaller_step_minutes": offer}

        draft = {
            "plan": plan, "day": day, "capacity_minutes": capacity, "window_note": window_note, "free": free,
            "busy": busy_on[day], "protected": prefs["protected"].get(day, []), "held": held,
            "required_minutes": required, "known_work_minutes": known, "shortfall_minutes": max(0, required - capacity),
            "unallocated_minutes": sum(entry["minutes"] for entry in leftover if entry["required"]),
            "next_action": suggestion(items[0]) if items else None,
            "alternative": suggestion(items[1]) if len(items) > 1 else None,
            "ranked": items, "placements": changes, "not_fitting": leftover, "unknown_estimates": unknown,
            "excluded": excluded, "academic_needs": needs,
            "semester_mode": prefs["semester_mode"], "quiet_mode": prefs["quiet_mode"],
        }
        # Revisions catch changes that leave the draft looking the same, such as a new lock.
        shown = set(selected) | set(existing)
        basis = {"preferences": prefs["revision"], "tasks": [[t, tasks[t]["revision"]] for t in tasks if t in shown],
                 "placements": on_day.get(day, []) + [by_id[p] for _, p in sorted(moves.items())], "needs": raw_needs}
        token = hashlib.sha256(_json({"draft": draft, "basis": basis}).encode("utf-8")).hexdigest()
        return {"preview_token": token, **draft}

    # ----------------------------------------------------------------- apply and reverse

    @staticmethod
    def _replay(conn: sqlite3.Connection, operation_id: str, request: str) -> dict | None:
        prior = conn.execute("SELECT request_json, result_json FROM dayplan_operations WHERE operation_id = ?", (operation_id,)).fetchone()
        if prior is None:
            return None
        if prior["request_json"] != request:
            raise DayPlanConflict("operation_id", "This operation ID was used for different work. Use a new one; nothing was changed.")
        return json.loads(prior["result_json"])

    @staticmethod
    def _record(conn: sqlite3.Connection, operation_id: str, request: str, day: str, changes: list[dict], reverses: str | None = None) -> dict:
        action = "reverse" if reverses else "apply"
        result = {"operation_id": operation_id, "action": action, "reverses": reverses, "day": day,
                  "changed": [{key: change[key] for key in ("placement_id", "before", "after")} for change in changes]}
        conn.execute(
            "INSERT INTO dayplan_operations (operation_id, action, reverses, request_json, result_json, changes_json, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (operation_id, action, reverses, request, _json(result), _json(changes), utc_now()))
        return result

    def apply(self, operation_id: str, preview_token: str, plan: dict) -> dict:
        operation_id, plan = _operation_id(operation_id), _plan(plan)
        request = _json({"action": "apply", "plan": plan, "preview_token": preview_token})
        with self.db.write() as conn:
            prior = self._replay(conn, operation_id, request)
            if prior:
                return prior
            draft = self._draft(conn, plan)
            if draft["preview_token"] != preview_token:
                raise DayPlanConflict("preview_token", "The plan changed since this preview. Review a new preview; nothing was changed.")
            changes = []
            for item in draft["placements"]:
                if item["action"] == "keep":
                    continue
                placement_id = item["placement_id"]
                before = _saved(conn, placement_id) if placement_id else None
                if item["action"] == "add":
                    placement_id = _create_placement_tx(conn, item["task_id"], plan["day"]).id
                elif item["action"] == "move":
                    _move(conn, placement_id, item["from_day"], plan["day"])
                _set_block(conn, placement_id, None if item["action"] == "clear" else [item["start_minute"], item["end_minute"], 0])
                changes.append({"placement_id": placement_id, "before": before, "after": _saved(conn, placement_id)})
            return self._record(conn, operation_id, request, plan["day"], changes)

    def reverse(self, operation_id: str, original_operation_id: str) -> dict:
        operation_id = _operation_id(operation_id)
        original_operation_id = _operation_id(original_operation_id, "original_operation_id")
        request = _json({"action": "reverse", "original_operation_id": original_operation_id})
        with self.db.write() as conn:
            prior = self._replay(conn, operation_id, request)
            if prior:
                return prior
            original = conn.execute("SELECT result_json, changes_json FROM dayplan_operations WHERE operation_id = ? AND action = 'apply'",
                                    (original_operation_id,)).fetchone()
            if original is None:
                raise DayPlanConflict("original_operation_id", "No applied day plan has that ID; nothing was changed.")
            if conn.execute("SELECT 1 FROM dayplan_operations WHERE reverses = ?", (original_operation_id,)).fetchone():
                raise DayPlanConflict("original_operation_id", "This day plan was already reversed; nothing was changed.")
            applied = json.loads(original["changes_json"])
            for change in applied:
                if not _same(_saved(conn, change["placement_id"]), change["after"]):
                    raise DayPlanConflict("original_operation_id", "Work from this plan was changed afterwards, so it cannot be reversed. Nothing was changed.")
                if change["before"] is None and conn.execute(
                        "SELECT 1 FROM tasks WHERE id = ? AND completed_at IS NOT NULL", (change["after"]["task_id"],)).fetchone():
                    raise DayPlanConflict("original_operation_id", "A task this plan added is now complete, so its day is kept. Nothing was changed.")
            undone = []
            for change in reversed(applied):  # Last change first, so remembered day order still fits.
                placement_id, before, after = change["placement_id"], change["before"], change["after"]
                if before is None:
                    _remove_placement_tx(conn, placement_id)
                else:
                    _require_open_week(conn, before["planned_date"])
                    if before["planned_date"] != after["planned_date"]:
                        _check_already_planned(conn, before["task_id"], before["planned_date"], except_id=placement_id)
                        _move(conn, placement_id, after["planned_date"], before["planned_date"], before["index"])
                    _set_block(conn, placement_id, before["block"])
                undone.append({"placement_id": placement_id, "before": after, "after": _saved(conn, placement_id)})
            self._check_restored(conn, undone)
            return self._record(conn, operation_id, request, json.loads(original["result_json"])["day"], undone, original_operation_id)

    @staticmethod
    def _check_restored(conn: sqlite3.Connection, undone: list[dict]) -> None:
        """Refuse, and so roll back, a reversal that puts a block over fixed time."""
        tasks, placements = _tasks(conn), _placements(conn)
        for change in undone:
            saved = change["after"]
            if saved is None or saved["block"] is None:
                continue
            for placement in placements:
                if placement["id"] == change["placement_id"] or placement["planned_date"] != saved["planned_date"]:
                    continue
                span = _fixed_span(placement, tasks[placement["task_id"]])
                if span and span[0] < saved["block"][1] and saved["block"][0] < span[1]:
                    raise DayPlanConflict("original_operation_id", "A locked block or start time now uses the time this would restore. Nothing was changed.")

    # ----------------------------------------------------------------- weekly facts

    @staticmethod
    def _monday(week: str, field: str = "week") -> date:
        monday = date.fromisoformat(_planned_date(week))
        if monday.weekday() != 0:
            raise InvalidInput(field, "Give the Monday that starts the week.")
        return monday

    def weekly_facts(self, week: str) -> dict:
        monday = self._monday(week)
        with self.db.read() as conn:
            conn.execute("BEGIN")
            return self._facts(conn, monday)

    def _facts(self, conn: sqlite3.Connection, monday: date) -> dict:
        first, last = monday.isoformat(), (monday + timedelta(days=6)).isoformat()
        closed = _closed_week(conn, first)
        if closed:  # A closed week keeps the task details it was closed with.
            pairs = [(p.task_id, p.planned_date.isoformat()) for p in closed.placements]
            details = {t.id: (t.title, t.project_id, t.estimate_minutes, t.completed) for t in closed.tasks}
        else:
            pairs = [(p["task_id"], p["planned_date"]) for p in _placements(conn) if first <= p["planned_date"] <= last]
            details = {t["id"]: (t["title"], t["project_id"], t["estimate_minutes"], t["completed_at"] is not None)
                       for t in _tasks(conn).values()}
        planned: dict[str, dict] = {}
        for task_id, day in sorted(pairs, key=lambda pair: (pair[1], pair[0])):
            title, project_id, estimate, completed = details[task_id]
            planned.setdefault(task_id, {"task_id": task_id, "title": title, "project_id": project_id, "estimate_minutes": estimate,
                                         "completed": completed, "days": []})["days"].append(day)
        calendar = ApplicationCalendar.from_environment()
        by_day: dict[str, int] = {}
        by_task: dict[str, int] = {}
        for row in _confirmed(conn):
            for day, credit in _by_day(calendar, row).items():
                if first <= day <= last and credit:
                    by_day[day] = by_day.get(day, 0) + credit
                    by_task[row["task_id"]] = by_task.get(row["task_id"], 0) + credit
        estimates = [task["estimate_minutes"] for task in planned.values()]
        return {
            "week_start": first, "week_end": last, "closed": closed is not None, "planned": list(planned.values()),
            "planned_estimate_minutes": sum(value for value in estimates if value is not None),
            "unknown_estimates": estimates.count(None),
            "recorded_microseconds": sum(by_day.values()), "recorded_by_day": by_day, "recorded_by_task": by_task,
            "has_recorded_time": bool(by_day),
            "note": "Recorded time is confirmed countdown time only; none recorded does not mean no work was done. "
                    "Estimates cover whole tasks, not only this week.",
        }

    def save_baseline(self, week: str) -> dict:
        """Keep one ended week's facts as they are now. Saving again returns the first copy."""
        monday = self._monday(week)
        with self.db.write() as conn:
            saved = self._baseline(conn, monday.isoformat())
            if saved:
                return saved
            if self._today() <= (monday + timedelta(days=6)).isoformat():
                raise DayPlanConflict("week", "Save a baseline after the week has ended; nothing was saved.")
            conn.execute("INSERT INTO dayplan_baselines (week, facts_json, created_at) VALUES (?, ?, ?)",
                         (monday.isoformat(), _json(self._facts(conn, monday)), utc_now()))
            return self._baseline(conn, monday.isoformat())

    @staticmethod
    def _baseline(conn: sqlite3.Connection, week: str) -> dict | None:
        row = conn.execute("SELECT facts_json, created_at FROM dayplan_baselines WHERE week = ?", (week,)).fetchone()
        return {"saved_at": row["created_at"], "facts": json.loads(row["facts_json"])} if row else None

    def compare(self, first: str, second: str, project_id: str | None = None, proposed_minutes: int | None = None) -> dict:
        """Two saved weeks side by side, with an optional budget the user is considering. Saves nothing."""
        weeks = [self._monday(first, "first"), self._monday(second, "second")]
        if weeks[0] == weeks[1]:
            raise InvalidInput("second", "Choose two different weeks.")
        if (project_id is None) != (proposed_minutes is None):
            raise InvalidInput("proposed_minutes", "Give a project and its proposed minutes together.")
        with self.db.read() as conn:
            conn.execute("BEGIN")
            baselines = [self._baseline(conn, monday.isoformat()) for monday in weeks]
            if None in baselines:
                raise DayPlanConflict("first" if baselines[0] is None else "second", "Save a baseline for both weeks first.")
            current = [self._facts(conn, monday) for monday in weeks]
            proposal = None
            if project_id is not None:
                self._require_project(conn, project_id)
                prefs = self._preferences(conn)
                proposal = {"project_id": project_id, "current_minutes": prefs["budgets"].get(project_id),
                            "proposed_minutes": _integer(proposed_minutes, "proposed_minutes", 0, MAX_BUDGET),
                            "preferences_revision": prefs["revision"], "applied": False}
        both = all(facts["has_recorded_time"] for facts in current)
        return {
            "first": {"baseline": baselines[0], "current": current[0]},
            "second": {"baseline": baselines[1], "current": current[1]},
            "recorded_difference_microseconds": current[1]["recorded_microseconds"] - current[0]["recorded_microseconds"] if both else None,
            "proposal": proposal,
            "note": "A difference in recorded time is not a measure of productivity. No budget was changed.",
        }
