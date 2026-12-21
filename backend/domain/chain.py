"""Read-only daily chain: a forgiving replacement for the 60-minute streak.

A day is active when it has at least 25 minutes of saved, confirmed focus (the
same credit the streak uses) or at least one saved Study review. The chain counts
active days back from today. Up to two inactive days per Monday-Sunday week are
covered by free passes, so one busy day never resets it. Passes never add days.
Today never ends a chain: until it is active, the chain is shown through the last
active day. Nothing here writes; rest days, repairs and exam pauses need saved
marks and are planned separately (docs/plans/second-brain/design/W4-motivation.md).
"""

from __future__ import annotations

from collections import defaultdict
from datetime import UTC, date, datetime, timedelta

from pydantic import BaseModel, ConfigDict

from backend.domain.calendar import ApplicationCalendar
from backend.domain.streaks import StreakDataError, _instant, allocate_confirmed_time
from backend.storage.db import Database

FOCUS_GOAL_MICROSECONDS = 25 * 60_000_000
FREE_PASSES_PER_WEEK = 2
WINDOW_DAYS = 7


class ChainDay(BaseModel):
    model_config = ConfigDict(frozen=True)

    date: date
    active_microseconds: int
    reviews: int
    active: bool
    passed: bool


class ChainView(BaseModel):
    model_config = ConfigDict(frozen=True)

    today: date
    timezone: str
    focus_goal_microseconds: int = FOCUS_GOAL_MICROSECONDS
    free_passes_per_week: int = FREE_PASSES_PER_WEEK
    chain_days: int
    chain_through: date | None
    passes_left_this_week: int
    today_active: bool
    active_days_total: int
    days: list[ChainDay]


def _week(day: date) -> date:
    return day - timedelta(days=day.weekday())


def chain_from_active_days(active: set[date], today: date) -> tuple[int, date | None, set[date], int]:
    """Return (chain days, newest active day in the chain, days covered by a pass, passes left this week).

    Walks back from today. An inactive day uses a pass from its own week while
    that week has one left; a pass only counts once an older active day is found,
    so passes never stretch a chain past its start.
    """
    passes_used: dict[date, int] = defaultdict(int)
    passed: set[date] = set()
    pending: list[date] = []
    first_active = min(active) if active else None
    chain, through = 0, None
    cursor = today if today in active else today - timedelta(days=1)
    while first_active is not None and cursor >= first_active:
        if cursor in active:
            chain += 1
            through = through or cursor
            passed.update(pending)
            pending = []
        elif passes_used[_week(cursor)] < FREE_PASSES_PER_WEEK:
            passes_used[_week(cursor)] += 1
            pending.append(cursor)
        else:
            break
        cursor -= timedelta(days=1)
    used_this_week = sum(1 for day in passed if _week(day) == _week(today))
    return chain, through, passed, FREE_PASSES_PER_WEEK - used_this_week


def get_chain(db: Database, *, now: datetime | None = None) -> ChainView:
    instant = datetime.now(UTC) if now is None else now
    calendar = ApplicationCalendar.from_environment()
    today = calendar.localize(instant).date()
    focus: dict[date, int] = defaultdict(int)
    reviews: dict[date, int] = defaultdict(int)
    with db.read() as conn:
        # One read transaction gives one snapshot of focus and Study history.
        intervals = conn.execute(
            "SELECT i.started_at, i.ended_at, i.active_microseconds "
            "FROM timer_intervals AS i JOIN timer_sessions AS s ON s.id = i.session_id "
            "WHERE s.state = 'finished' AND i.ended_at IS NOT NULL "
            "AND NOT EXISTS (SELECT 1 FROM timer_interruptions AS interruption "
            "WHERE interruption.session_id = s.id AND interruption.resolved_at IS NULL)"
        ).fetchall()
        has_reviews = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'study_reviews'"
        ).fetchone()
        review_rows = conn.execute("SELECT reviewed_at FROM study_reviews").fetchall() if has_reviews else []
    for row in intervals:
        allocate_confirmed_time(focus, calendar, row["started_at"], row["ended_at"], row["active_microseconds"])
    for row in review_rows:
        try:
            reviews[calendar.localize(_instant(row["reviewed_at"])).date()] += 1
        except (ValueError, OverflowError):
            raise StreakDataError() from None
    active = {
        day for day in set(focus) | set(reviews)
        if day <= today and (focus.get(day, 0) >= FOCUS_GOAL_MICROSECONDS or reviews.get(day, 0) > 0)
    }
    chain, through, passed, passes_left = chain_from_active_days(active, today)
    window = [today - timedelta(days=offset) for offset in reversed(range(WINDOW_DAYS)) if today.toordinal() > offset]
    return ChainView(
        today=today, timezone=calendar.label(instant), chain_days=chain, chain_through=through,
        passes_left_this_week=passes_left, today_active=today in active, active_days_total=len(active),
        days=[ChainDay(date=day, active_microseconds=focus.get(day, 0), reviews=reviews.get(day, 0),
                       active=day in active, passed=day in passed) for day in window],
    )
