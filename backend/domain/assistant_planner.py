"""Planning for the assistant's goals: read the facts, lay work into free days, check the result.

Plain code with no model. Only facts() touches the database, and it only reads.
check() is written without schedule(), so that a mistake in one is not repeated in the other.
"""

from __future__ import annotations

import json
import unicodedata
from collections import Counter
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta

from backend.domain.assistant_actions import GOAL_ROWS
from backend.domain.calendar import ApplicationCalendar
from backend.domain.dayplan import MINUTE_US, SMALL_STEP, _by_day, _confirmed, _placements
from backend.domain.planning import week_bounds
from backend.domain.projects import require_project
from backend.domain.tasks import TITLE_MAX_LENGTH, Task, _list_tasks
from backend.storage.db import Database

DEFAULT_MINUTES = 30  # A task with no estimate.
NEW_KEY = "new:"  # Starts the key of a task that does not exist yet.


@dataclass(frozen=True)
class PlacementFact:
    placement_id: str
    task_id: str
    day: date
    start_time: str | None
    revision: int  # 0 for a closed week, whose placements cannot be changed.
    week_open: bool
    locked: bool = False  # The user locked its block in the Day plan. Closing a week drops the lock.


@dataclass(frozen=True)
class TaskFact:
    task_id: str
    title: str
    project_id: str
    project_name: str
    revision: int
    deadline: date | None  # The task's own.
    effective_deadline: date | None  # Earliest of the task and its ancestors.
    deadline_from: str | None  # Ancestor title when the effective deadline is inherited.
    estimate_minutes: int | None
    minutes: int  # What to plan: the estimate less the time already recorded, or DEFAULT_MINUTES without an estimate.
    placements: tuple[PlacementFact, ...]  # Open placements, any day.
    parked: bool  # Parked or snoozed in the Day plan: never scheduled.


@dataclass(frozen=True)
class DayFact:
    day: date
    free_minutes: int  # Left after fixed time and the work already planned that day.
    open_minutes: int = -1  # Left after fixed time only. The same as free_minutes when not given.

    def __post_init__(self) -> None:
        if self.open_minutes < 0:
            object.__setattr__(self, "open_minutes", self.free_minutes)


@dataclass(frozen=True)
class Facts:
    today: date
    days: tuple[DayFact, ...]
    tasks: tuple[TaskFact, ...]  # Open leaf tasks of unfinished projects only.
    missed: tuple[PlacementFact, ...]  # Without days of closed weeks whose task is planned again from today on.
    project_id: str | None
    project_name: str | None
    existing_titles: tuple[str, ...]  # Every task title in the project, when one is given.
    set_aside: tuple[str, ...] = ()  # Titles of parked or snoozed tasks that would otherwise be planned.
    # Minutes left in a project's weekly budget, by project id and Monday. Only projects with a budget; below 0 when over.
    budget_room: dict[tuple[str, date], int] = field(default_factory=dict)


@dataclass(frozen=True)
class Item:
    """One thing to place."""

    key: str  # The task id, or "new:<n>" for a suggested task.
    title: str
    minutes: int
    no_estimate: bool
    deadline: date | None
    deadline_from: str | None
    placement_id: str | None  # Set to move this placement; only ever one in an open week.
    suggested: bool = False
    taken: frozenset[date] = frozenset()  # Days the task is already planned on, apart from the placement to move.


@dataclass(frozen=True)
class Row:
    item: Item
    day: date
    late: bool  # The day is after the deadline.
    overdue: bool = False  # The deadline had already passed when the plan was made.


@dataclass(frozen=True)
class Left:
    item: Item
    reason: str  # "did_not_fit" | "over_limit" | "fixed_time" | "longer_than_a_day" | "second_missed_day" | "already_planned"


@dataclass(frozen=True)
class Draft:
    rows: tuple[Row, ...]
    left: tuple[Left, ...]


# --------------------------------------------------------------------------- facts


def _effective_deadline(task: Task, by_id: dict[str, Task]) -> tuple[date | None, str | None]:
    """The earliest deadline on the task or above it, and the ancestor's title if it comes from one."""
    earliest, source = task.deadline, None
    parent_id = task.parent_id
    while parent_id is not None:
        parent = by_id[parent_id]
        if parent.deadline and (earliest is None or parent.deadline < earliest):
            earliest, source = parent.deadline, parent.title
        parent_id = parent.parent_id
    return earliest, source


def _closed_missed(conn, missed_from: date, today: date) -> list[PlacementFact]:
    """Placements of closed weeks in [missed_from, today). Their start times are kept only in the week's snapshot."""
    rows = conn.execute(
        "SELECT id, task_id, planned_date, week_start FROM closed_placements WHERE planned_date >= ? AND planned_date < ?",
        (missed_from.isoformat(), today.isoformat())).fetchall()
    times: dict[str, str | None] = {}
    for week in {row["week_start"] for row in rows}:
        [saved] = conn.execute("SELECT snapshot_json FROM closed_weeks WHERE week_start = ?", (week,)).fetchone()
        times.update({p["id"]: p.get("start_time") for p in json.loads(saved)["placements"]})
    return [PlacementFact(row["id"], row["task_id"], date.fromisoformat(row["planned_date"]), times.get(row["id"]), 0, False)
            for row in rows]


def _budget_room(budgets: dict[str, int], confirmed: list, planned: Iterable[tuple[str, date, int]],
                 weeks: set[date]) -> dict[tuple[str, date], int]:
    """What each weekly budget still allows: less the time recorded that week, as in the Day plan, and the work planned."""
    if not budgets:
        return {}
    room = {(project_id, week): minutes for project_id, minutes in budgets.items() for week in weeks}
    recorded: Counter[tuple[str, date]] = Counter()
    calendar = ApplicationCalendar.from_environment()
    for row in confirmed:
        for day, credit in _by_day(calendar, row).items():
            recorded[row["project_id"], week_bounds(date.fromisoformat(day))[0]] += credit
    for project_id, day, minutes in planned:
        if (key := (project_id, week_bounds(day)[0])) in room:
            room[key] -= minutes
    return {key: minutes - recorded[key] // MINUTE_US for key, minutes in room.items()}


def facts(db: Database, today: date, *, end: date, free_minutes_on: Callable[[date, int | None], int],
          project_id: str | None = None, missed_from: date | None = None, now_minute: int | None = None) -> Facts:
    """Everything the planner may rely on, read in one transaction. Free time comes from the caller.

    free_minutes_on gets now_minute for today, so that only the rest of today counts, and None for other days.
    Work planned in any project uses up a day, also when project_id limits the tasks.
    """
    with db.read() as conn:
        conn.execute("BEGIN")
        if project_id is not None:
            require_project(conn, project_id)
        projects = conn.execute("SELECT id, name, completed_at FROM projects").fetchall()
        names = {row["id"]: row["name"] for row in projects}
        finished = {row["id"] for row in projects if row["completed_at"] is not None}
        every = _list_tasks(conn)
        placements = _placements(conn)
        closed_weeks = {row["week_start"] for row in conn.execute("SELECT week_start FROM closed_weeks")}
        closed_missed = [] if missed_from is None else _closed_missed(conn, missed_from, today)
        confirmed = _confirmed(conn)
        [body] = conn.execute("SELECT body_json FROM dayplan_preferences WHERE id = 1").fetchone()
    preferences = json.loads(body)

    def week_open(day: date) -> bool:
        return week_bounds(day)[0].isoformat() not in closed_weeks

    recorded: Counter[str] = Counter()
    for row in confirmed:
        recorded[row["task_id"]] += row["active_microseconds"]

    def minutes_to_plan(task: Task) -> int:
        if task.estimate_minutes is None:
            return DEFAULT_MINUTES
        done = recorded[task.id] // MINUTE_US
        # The floor is for what is left of started work; an untouched short task keeps its own estimate.
        return max(SMALL_STEP, task.estimate_minutes - done) if done else task.estimate_minutes

    by_id = {task.id: task for task in every}
    open_leaves = {task.id: task for task in every if not task.is_parent and not task.completed}
    planned: dict[str, list[PlacementFact]] = {}
    used: Counter[date] = Counter()
    for row in placements:
        task = open_leaves.get(row["task_id"])
        if task is None:
            continue
        day = date.fromisoformat(row["planned_date"])
        planned.setdefault(task.id, []).append(
            PlacementFact(row["id"], task.id, day, row["start_time"], row["revision"], week_open(day),
                          bool(row["locked"])))
        if not row["start_time"] and not row["locked"]:  # Timed and locked work is already out of the free time.
            used[day] += minutes_to_plan(task)

    tasks = []
    for task in open_leaves.values():
        if task.project_id in finished or (project_id is not None and task.project_id != project_id):
            continue
        deadline, source = _effective_deadline(task, by_id)
        snoozed_until = preferences["snoozed"].get(task.id)
        tasks.append(TaskFact(
            task_id=task.id, title=task.title, project_id=task.project_id, project_name=names[task.project_id],
            revision=task.revision, deadline=task.deadline, effective_deadline=deadline, deadline_from=source,
            estimate_minutes=task.estimate_minutes, minutes=minutes_to_plan(task),
            placements=tuple(planned.get(task.id, ())),
            parked=task.id in preferences["parked"] or bool(snoozed_until and snoozed_until > today.isoformat())))

    missed: list[PlacementFact] = []
    if missed_from is not None:
        # Work of a closed week that is planned again from today on was already carried over.
        not_carried = {task.task_id for task in tasks if not any(p.day >= today for p in task.placements)}
        missed = [p for task in tasks for p in task.placements if missed_from <= p.day < today]
        missed += [p for p in closed_missed if p.task_id in not_carried]
        missed.sort(key=lambda p: (p.day, p.placement_id))

    def day_fact(day: date) -> DayFact:
        if not week_open(day):
            return DayFact(day, 0, 0)  # Nothing can be planned in a closed week.
        minutes = max(0, free_minutes_on(day, now_minute if day == today else None))
        return DayFact(day, max(0, minutes - used[day]), minutes)

    days = [today + timedelta(days=n) for n in range((end - today).days + 1)]
    coming = ((open_leaves[p.task_id].project_id, p.day, minutes_to_plan(open_leaves[p.task_id]))
              for some in planned.values() for p in some if p.day >= today)
    return Facts(
        today=today,
        days=tuple(day_fact(day) for day in days),
        tasks=tuple(tasks), missed=tuple(missed), project_id=project_id,
        project_name=None if project_id is None else names[project_id],
        existing_titles=() if project_id is None else tuple(task.title for task in every if task.project_id == project_id),
        set_aside=(tuple(task.title for task in tasks if task.parked and _needs_day(task, today, end)) if missed_from is None
                   else missed_set_aside(tasks, missed)),
        budget_room=_budget_room(preferences["budgets"], confirmed, coming, {week_bounds(day)[0] for day in days}),
    )


# --------------------------------------------------------------------------- what to place


def _item(task: TaskFact, placement: PlacementFact | None = None) -> Item:
    moving = placement.placement_id if placement and placement.week_open else None
    return Item(key=task.task_id, title=task.title, minutes=task.minutes, no_estimate=task.estimate_minutes is None,
                deadline=task.effective_deadline, deadline_from=task.deadline_from, placement_id=moving,
                taken=frozenset(p.day for p in task.placements if p.placement_id != moving))


def _needs_day(task: TaskFact, today: date, last: date) -> bool:
    """Due by the last day, or overdue, and not planned from today on."""
    return (task.effective_deadline is not None and task.effective_deadline <= last
            and not any(placement.day >= today for placement in task.placements))


def missed_set_aside(tasks: Iterable[TaskFact], missed: Iterable[PlacementFact]) -> tuple[str, ...]:
    """Titles of the parked or snoozed tasks among the missed ones."""
    ids = {placement.task_id for placement in missed}
    return tuple(task.title for task in tasks if task.parked and task.task_id in ids)


def items_for_week(facts: Facts) -> list[Item]:
    """Work due by the last day, or overdue, that has no planned day from today on."""
    last = facts.days[-1].day if facts.days else facts.today
    return [_item(task) for task in facts.tasks
            if not task.parked and _needs_day(task, facts.today, last)]


def items_for_missed(facts: Facts) -> tuple[list[Item], list[Left]]:
    """One item for each task with a missed day. Timed or locked days and further missed days stay as they are,
    and so does a task that is already planned on today or a later day.

    A day in an open week is chosen before one in a closed week, because it can be moved; then the earliest.
    """
    tasks = {task.task_id: task for task in facts.tasks if not task.parked}
    items: list[Item] = []
    left: list[Left] = []
    chosen: set[str] = set()
    for placement in sorted(facts.missed, key=lambda p: (not p.week_open, p.day, p.placement_id)):
        task = tasks.get(placement.task_id)
        if task is None:
            continue
        item = _item(task, placement)
        if any(p.day >= facts.today for p in task.placements):
            if task.task_id not in chosen:
                chosen.add(task.task_id)
                left.append(Left(item, "already_planned"))
        elif placement.start_time or placement.locked:
            left.append(Left(item, "fixed_time"))
        elif task.task_id in chosen:
            left.append(Left(item, "second_missed_day"))
        else:
            chosen.add(task.task_id)
            items.append(item)
    return items, left


# --------------------------------------------------------------------------- scheduling


def schedule(items: Sequence[Item], days: Sequence[DayFact], today: date, *, keep_order: bool = False,
             spread: bool = False) -> Draft:
    """Give each item the first day with room that it is not already planned on, the most urgent item first.

    The first such day is on or before the deadline whenever there is one by then, so a row after
    its deadline means there was none. A repeated key is placed once. Once there are GOAL_ROWS
    rows, an item that still has a day with room is left as "over_limit".

    keep_order keeps the given order, also in time: no item goes on a day before the previous
    item's, and once one item finds no room, every later one is left out too. An item longer than
    any day is left out alone.

    spread shares a week's work between the days instead of filling the first free one. An item
    goes on a day on or before its deadline (any day in the window when it has none), chosen in
    this order: the day this plan has given the least work so far; a day the item would not more
    than half fill; the earlier day. With no such day it falls back to the first day with room.
    Sharing never costs a deadline: the first-day plan is returned instead when sharing would
    leave out an item that plan places, leave out more items, or put more rows after their deadline.
    """
    if spread:
        shared = _place(items, days, today, keep_order, True)
        packed = _place(items, days, today, keep_order, False)
        cost = lambda draft: (len(draft.left), sum(row.late for row in draft.rows))  # noqa: E731
        out = lambda draft: {left.item.key for left in draft.left}  # noqa: E731
        return shared if out(shared) <= out(packed) and cost(shared) <= cost(packed) else packed
    return _place(items, days, today, keep_order, False)


def _place(items: Sequence[Item], days: Sequence[DayFact], today: date, keep_order: bool, spread: bool) -> Draft:
    room = {fact.day: fact.free_minutes for fact in sorted(days, key=lambda fact: fact.day) if fact.day >= today}
    longest = max((fact.open_minutes for fact in days if fact.day >= today), default=0)
    given: Counter[date] = Counter()  # Minutes this plan has put on each day.
    if not keep_order:
        items = sorted(items, key=lambda item: (item.deadline or date.max, item.title.casefold(), item.key))
    rows: list[Row] = []
    left: list[Left] = []
    seen: set[str] = set()
    earliest = today  # Moves forward only with keep_order.
    stopped: str | None = None  # Why every later item is left out; set only with keep_order.
    for item in items:
        if item.key in seen:
            continue
        seen.add(item.key)
        if stopped:
            left.append(Left(item, stopped))
            continue
        if 0 < longest < item.minutes:
            left.append(Left(item, "longer_than_a_day"))
            continue
        fits = [day for day, free in room.items() if day >= earliest and day not in item.taken and free >= item.minutes]
        in_time = [day for day in fits if item.deadline is None or day <= item.deadline] if spread else []
        day = (min(in_time, key=lambda day: (given[day], room[day] < 2 * item.minutes, day)) if in_time
               else fits[0] if fits else None)
        reason = "did_not_fit" if day is None else "over_limit" if len(rows) == GOAL_ROWS else None
        if day is None or reason:
            left.append(Left(item, reason))
            stopped = reason if keep_order else None
            continue
        room[day] -= item.minutes
        given[day] += item.minutes
        if keep_order:
            earliest = day
        rows.append(Row(item, day, late=item.deadline is not None and day > item.deadline,
                        overdue=item.deadline is not None and item.deadline < today))
    return Draft(tuple(rows), tuple(left))


# --------------------------------------------------------------------------- checking


def _same_title(title: str) -> str:
    return " ".join(unicodedata.normalize("NFC", title).casefold().split())


def _is_blank(title: str) -> bool:
    """Nothing to see: only whitespace and invisible format characters, such as a zero-width space."""
    return all(char.isspace() or unicodedata.category(char) == "Cf" for char in title)


def _has_control(title: str) -> bool:
    """Has a control character, a line break, an invisible format character or half of a surrogate pair.

    The two joiners stay allowed: U+200C is ordinary spelling in Persian and U+200D joins emoji.
    """
    return any(unicodedata.category(char) in ("Cc", "Cf", "Cs", "Zl", "Zp") and char not in "\u200c\u200d" for char in title)


def check(draft: Draft, facts: Facts, today: date, *, known_ids: frozenset[str]) -> list[str]:
    """What is wrong with a draft, in plain sentences; empty when it is sound.

    The minutes, deadline and planned days of a saved task come from `facts`, never from the draft.
    """
    problems: list[str] = []
    if len(draft.rows) > GOAL_ROWS:
        problems.append(f"The plan has {len(draft.rows)} changes; the most is {GOAL_ROWS}.")

    for key, count in Counter(row.item.key for row in draft.rows).items():
        if count > 1:
            title = next(row.item.title for row in draft.rows if row.item.key == key)
            problems.append(f"“{title}” is in the plan {count} times.")

    tasks = {task.task_id: task for task in facts.tasks}
    minutes_on: Counter[date] = Counter()
    for row in draft.rows:
        item = row.item
        new = item.key.startswith(NEW_KEY)
        task = None if new else tasks.get(item.key)
        minutes, deadline, taken_days, own_days = item.minutes, item.deadline, set(item.taken), None
        if task is not None:
            minutes, deadline = task.minutes, task.effective_deadline
            taken_days |= {p.day for p in task.placements if p.placement_id != item.placement_id}
            own_days = {p.placement_id for p in (*task.placements, *facts.missed) if p.task_id == task.task_id}
            if item.minutes != minutes:
                problems.append(f"“{item.title}” takes {minutes} minutes, but the plan counts {item.minutes}.")
            if item.deadline != deadline:
                saved = f"is due {deadline.isoformat()}" if deadline else "has no deadline"
                given = item.deadline.isoformat() if item.deadline else "no deadline"
                problems.append(f"“{item.title}” {saved}, but the plan says {given}.")
        minutes_on[row.day] += minutes
        if row.day < today:
            problems.append(f"“{item.title}” is planned for {row.day.isoformat()}, which is in the past.")
        if row.day in taken_days:
            problems.append(f"“{item.title}” is already planned on {row.day.isoformat()}.")
        if deadline is not None and row.day > deadline and not row.late:
            problems.append(f"“{item.title}” is planned after its deadline {deadline.isoformat()} but is not marked late.")
        if not new and (task is None or item.key not in known_ids):
            problems.append(f"“{item.title}” is not one of the saved tasks.")
        if item.placement_id is not None and item.placement_id not in known_ids:
            problems.append(f"The planned day to move for “{item.title}” is not one of the saved ones.")
        elif item.placement_id is not None and own_days is not None and item.placement_id not in own_days:
            problems.append(f"The planned day to move for “{item.title}” belongs to another task.")

    free_on = {fact.day: fact.free_minutes for fact in facts.days}
    for day, minutes in sorted(minutes_on.items()):
        if day < today:
            continue  # Already reported.
        if day not in free_on:
            problems.append(f"{day.isoformat()} is outside the days being planned.")
        elif minutes > free_on[day]:
            problems.append(f"{day.isoformat()} has {free_on[day]} free minutes, but the plan adds {minutes}.")

    taken = {_same_title(title) for title in facts.existing_titles}
    suggested: set[str] = set()
    for row in draft.rows:
        if not row.item.suggested and not row.item.key.startswith(NEW_KEY):
            continue
        title = row.item.title
        name = _same_title(title)
        if _is_blank(title) or len(title) > TITLE_MAX_LENGTH:
            problems.append(f"A suggested title must have 1 to {TITLE_MAX_LENGTH} characters.")
        elif _has_control(title):
            problems.append("A suggested title must be one line, without control or hidden characters.")
        elif name in taken:
            problems.append(f"“{title}” is already a task in this project.")
        elif name in suggested:
            problems.append(f"“{title}” is suggested more than once.")
        suggested.add(name)
    return problems
