"""All-time reports from one saved snapshot; never persist derived counters.

Completion/estimates describe current leaves. Time describes historical sessions,
including work whose task was removed or became a container. Project attribution
is the project at session start. Closed-week snapshots are never reinterpreted.
Missed work comes only from closed weeks: a planned leaf still unfinished when its
week closed counts once for that week, even if it was later carried over and done.
"""
from __future__ import annotations

from collections import defaultdict
from datetime import UTC, date, datetime

from pydantic import BaseModel, ConfigDict

from backend.domain.calendar import ApplicationCalendar
from backend.domain.planning import ClosedWeek, Placement, _list_placements
from backend.domain.streaks import allocate_confirmed_time
from backend.domain.tasks import Task, _list_tasks
from backend.storage.db import Database


class Completion(BaseModel):
    completed: int = 0
    total: int = 0
    percent: float = 0


class DailyStatistics(BaseModel):
    date: date
    active_microseconds: int
    completed: int


class TaskStatistics(BaseModel):
    task_id: str
    project_id: str
    title: str
    parent_title: str | None
    current_leaf: bool
    completed: bool | None
    estimate_minutes: int | None
    active_microseconds: int = 0
    session_count: int = 0
    missed_count: int = 0


class WeekStatistics(BaseModel):
    week_start: date
    week_end: date
    completed: int
    total: int
    missed: int


class ProjectStatistics(BaseModel):
    project_id: str
    name: str
    completion: Completion
    active_microseconds: int = 0


class StatisticsView(BaseModel):
    model_config = ConfigDict(frozen=True)

    today: date
    timezone: str
    completion: Completion
    active_microseconds: int
    session_count: int
    days: list[DailyStatistics]
    projects: list[ProjectStatistics]
    tasks: list[TaskStatistics]
    missed: int = 0
    weeks: list[WeekStatistics] = []


def _completion(tasks) -> Completion:
    total = len(tasks)
    completed = sum(task.completed for task in tasks)
    return Completion(completed=completed, total=total, percent=round(100 * completed / total, 2) if total else 0)


def _counts(completed: int, total: int) -> Completion:
    return Completion(completed=completed, total=total, percent=round(100 * completed / total, 2) if total else 0)


def _in_range(day: date, start: date | None, end: date | None) -> bool:
    if start is not None and day < start:
        return False
    return not (end is not None and day > end)


def _children(tasks) -> dict[str, list]:
    grouped: dict[str, list] = defaultdict(list)
    for task in tasks:
        if task.parent_id:
            grouped[task.parent_id].append(task)
    return grouped


def _leaves_under(task_id: str, by_id: dict[str, Task], children: dict[str, list]) -> list[Task]:
    """A placed leaf counts itself. A placed container counts its current leaves."""
    task = by_id.get(task_id)
    if task is None:
        return []
    kids = children.get(task_id, [])
    if kids:
        leaves: list[Task] = []
        for child in kids:
            leaves.extend(_leaves_under(child.id, by_id, children))
        return leaves
    if task.is_parent:
        return []
    return [task]


def _scoped_view(
    view: StatisticsView, *, calendar: ApplicationCalendar, intervals, closed: list[ClosedWeek],
    leaves: list[Task], current: list[Task], placements: list[Placement],
    start: date | None, end: date | None, project_ids: frozenset[str] | None,
) -> StatisticsView:
    """Days, focus, tasks done, missed, and closed weeks for one range and project subset.

    The unfiltered view is left unchanged: this runs only when a query asked for a scope.
    Open-week placements describe the open week. Closed-week snapshots describe closed weeks.
    A leaf placed in both counts once. Tasks-done dates are clipped to the range. A closed
    week's own done and missed counts use every placement in that week.
    """
    current_by_id = {task.id: task for task in current}
    current_children = _children(current)
    counted: dict[str, bool] = {}

    def consider(task_id: str, snap_by_id: dict[str, Task], snap_children: dict[str, list]) -> None:
        source_by_id = current_by_id if task_id in current_by_id else snap_by_id
        source_children = current_children if task_id in current_by_id else snap_children
        for leaf in _leaves_under(task_id, source_by_id, source_children):
            if project_ids is not None and leaf.project_id not in project_ids:
                continue
            if leaf.id in counted:
                continue
            live = current_by_id.get(leaf.id)
            counted[leaf.id] = bool(live.completed) if live is not None else bool(leaf.completed)

    for week in closed:
        snap_by_id = {task.id: task for task in week.tasks}
        snap_children = _children(week.tasks)
        for placement in week.placements:
            if _in_range(placement.planned_date, start, end):
                consider(placement.task_id, snap_by_id, snap_children)
    for placement in placements:
        if _in_range(placement.planned_date, start, end):
            consider(placement.task_id, {}, {})

    scoped_time: dict[date, int] = defaultdict(int)
    for row in intervals:
        if project_ids is not None and row["project_id"] not in project_ids:
            continue
        bucket: dict[date, int] = defaultdict(int)
        allocate_confirmed_time(bucket, calendar, row["started_at"], row["ended_at"], row["active_microseconds"])
        for day, amount in bucket.items():
            if _in_range(day, start, end):
                scoped_time[day] += amount
    scoped_completed: dict[date, int] = defaultdict(int)
    for task in leaves:
        if task.completed_at is None:
            continue
        if project_ids is not None and task.project_id not in project_ids:
            continue
        day = calendar.localize(task.completed_at).date()
        if _in_range(day, start, end):
            scoped_completed[day] += 1

    weeks: list[WeekStatistics] = []
    for week in closed:
        if start is not None and week.week_end < start:
            continue
        if end is not None and week.week_start > end:
            continue
        if project_ids is None:
            weeks.append(WeekStatistics(
                week_start=week.week_start, week_end=week.week_end,
                completed=week.completed, total=week.total, missed=week.total - week.completed,
            ))
            continue
        placed = {item.task_id for item in week.placements}
        chosen = [
            task for task in week.tasks
            if task.id in placed and not task.is_parent and task.project_id in project_ids
        ]
        completed = sum(bool(task.completed) for task in chosen)
        weeks.append(WeekStatistics(
            week_start=week.week_start, week_end=week.week_end,
            completed=completed, total=len(chosen), missed=len(chosen) - completed,
        ))
    day_keys = sorted(scoped_time.keys() | scoped_completed.keys(), reverse=True)
    done = sum(counted.values())
    return view.model_copy(update={
        "completion": _counts(done, len(counted)),
        "active_microseconds": sum(scoped_time.values()),
        "days": [
            DailyStatistics(date=day, active_microseconds=scoped_time.get(day, 0), completed=scoped_completed.get(day, 0))
            for day in day_keys
        ],
        "missed": sum(week.missed for week in weeks),
        "weeks": weeks,
    })


def get_statistics(
    db: Database, *, now: datetime | None = None,
    start: date | None = None, end: date | None = None,
    project_ids: frozenset[str] | None = None,
) -> StatisticsView:
    instant = datetime.now(UTC) if now is None else now
    calendar = ApplicationCalendar.from_environment()
    today = calendar.localize(instant).date()
    filtering = start is not None or end is not None or project_ids is not None
    placements: list[Placement] = []
    with db.read() as conn:
        conn.execute("BEGIN")
        current = _list_tasks(conn)
        projects = conn.execute("SELECT id, name FROM projects ORDER BY created_at, rowid").fetchall()
        intervals = conn.execute(
            "SELECT s.id AS session_id, s.task_id, s.project_id, s.task_title, s.project_name, s.parent_title, "
            "i.started_at, i.ended_at, i.active_microseconds "
            "FROM timer_sessions s JOIN timer_intervals i ON i.session_id = s.id "
            "WHERE s.state = 'finished' AND i.ended_at IS NOT NULL "
            "AND NOT EXISTS (SELECT 1 FROM timer_interruptions x "
            "WHERE x.session_id = s.id AND x.resolved_at IS NULL) ORDER BY s.rowid, i.rowid"
        ).fetchall()
        closed = [ClosedWeek.model_validate_json(row["snapshot_json"])
                  for row in conn.execute("SELECT snapshot_json FROM closed_weeks ORDER BY week_start DESC")]
        if filtering:
            placements = _list_placements(conn)

    leaves = [task for task in current if not task.is_parent]
    by_id = {task.id: task for task in current}
    project_rows = {row["id"]: ProjectStatistics(
        project_id=row["id"], name=row["name"],
        completion=_completion([task for task in leaves if task.project_id == row["id"]]),
    ) for row in projects}
    task_rows = {(task.project_id, task.id): TaskStatistics(
        task_id=task.id, project_id=task.project_id, title=task.title,
        parent_title=by_id[task.parent_id].title if task.parent_id in by_id else None,
        current_leaf=True, completed=task.completed, estimate_minutes=task.estimate_minutes,
    ) for task in leaves}
    daily_time: dict[date, int] = defaultdict(int)
    daily_completed: dict[date, int] = defaultdict(int)
    for task in leaves:
        if task.completed_at is not None:
            daily_completed[calendar.localize(task.completed_at).date()] += 1
    sessions: set[str] = set()
    task_sessions: dict[tuple[str, str], set[str]] = defaultdict(set)
    for row in intervals:
        # The exact same integer allocation as streaks, including DST and drift.
        allocate_confirmed_time(daily_time, calendar, row["started_at"], row["ended_at"], row["active_microseconds"])
        key = row["project_id"], row["task_id"]
        if row["project_id"] not in project_rows:
            project_rows[row["project_id"]] = ProjectStatistics(
                project_id=row["project_id"], name=row["project_name"], completion=Completion(),
            )
        if key not in task_rows:
            task_rows[key] = TaskStatistics(
                task_id=row["task_id"], project_id=row["project_id"], title=row["task_title"],
                parent_title=row["parent_title"], current_leaf=False, completed=None, estimate_minutes=None,
            )
        task_rows[key].active_microseconds += row["active_microseconds"]
        project_rows[row["project_id"]].active_microseconds += row["active_microseconds"]
        sessions.add(row["session_id"])
        task_sessions[key].add(row["session_id"])
    for key, row in task_rows.items():
        row.session_count = len(task_sessions[key])
    weeks: list[WeekStatistics] = []
    missed_by_task: dict[str, int] = defaultdict(int)
    for week in closed:
        placed = {p.task_id for p in week.placements}
        for task in week.tasks:
            if task.id in placed and not task.is_parent and not task.completed:
                missed_by_task[task.id] += 1
        weeks.append(WeekStatistics(week_start=week.week_start, week_end=week.week_end, completed=week.completed,
                                    total=week.total, missed=week.total - week.completed))
    for (_, task_id), row in task_rows.items():
        row.missed_count = missed_by_task.get(task_id, 0)
    days = sorted(daily_time.keys() | daily_completed.keys(), reverse=True)
    view = StatisticsView(
        today=today, timezone=calendar.label(instant), completion=_completion(leaves),
        active_microseconds=sum(daily_time.values()), session_count=len(sessions),
        days=[DailyStatistics(date=day, active_microseconds=daily_time.get(day, 0), completed=daily_completed.get(day, 0)) for day in days],
        projects=list(project_rows.values()), tasks=list(task_rows.values()),
        missed=sum(week.missed for week in weeks), weeks=weeks,
    )
    if not filtering:
        return view
    return _scoped_view(
        view, calendar=calendar, intervals=intervals, closed=closed, leaves=leaves, current=current,
        placements=placements, start=start, end=end, project_ids=project_ids,
    )
