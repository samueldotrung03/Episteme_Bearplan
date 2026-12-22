"""Forgiving daily chain: 25 focus minutes or one Study review, two free passes a week."""

from datetime import date, timedelta
import json
from uuid import uuid4

import pytest

from backend.domain.chain import FOCUS_GOAL_MICROSECONDS, chain_from_active_days, get_chain
from backend.domain.streaks import get_streaks
from tests.test_forest import all_rows
from tests.test_streaks import HOUR, NOW, iso, saved_interval

TODAY = date(2026, 10, 21)  # A Wednesday; its week runs Monday 19 to Sunday 25.
MINUTE = 60_000_000
BANNED = ("0-day", "0 days", "broke", "lost your", "failed", "you must", "missed")


def days(*numbers):
    return {date(2026, 10, n) for n in numbers}


def saved_review(db, reviewed_at):
    card_id, review_id = str(uuid4()), str(uuid4())
    stamp = iso(reviewed_at)
    with db.write() as conn:
        conn.execute(
            "INSERT INTO study_cards (id, front, back, due_at, archived, revision, fsrs_state_json, created_at, updated_at) "
            "VALUES (?, 'Front', 'Back', ?, 0, 1, '{}', ?, ?)",
            (card_id, stamp, stamp, stamp),
        )
        conn.execute(
            "INSERT INTO study_operations (id, kind, card_id, fingerprint, response_json, created_at) "
            "VALUES (?, 'review', ?, ?, '{}', ?)",
            (review_id, card_id, "0" * 64, stamp),
        )
        conn.execute(
            "INSERT INTO study_reviews (id, card_id, rating, reviewed_at, previous_due_at, next_due_at, "
            "predicted_recall, review_log_json, scheduler_version) VALUES (?, ?, 'good', ?, ?, ?, NULL, ?, 'test')",
            (review_id, card_id, stamp, stamp, iso(reviewed_at + timedelta(days=1)), json.dumps({})),
        )


@pytest.fixture(autouse=True)
def utc_calendar(monkeypatch):
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "UTC")


def test_no_activity_is_an_empty_chain_with_both_passes():
    assert chain_from_active_days(set(), TODAY) == (0, None, set(), 2)


def test_consecutive_days_count_and_today_ends_the_chain_when_active():
    assert chain_from_active_days(days(19, 20, 21), TODAY) == (3, TODAY, set(), 2)


def test_today_is_pending_not_a_miss():
    assert chain_from_active_days(days(19, 20), TODAY) == (2, date(2026, 10, 20), set(), 2)


def test_one_quiet_day_uses_a_pass_and_keeps_the_chain():
    assert chain_from_active_days(days(19, 21), TODAY) == (2, TODAY, days(20), 1)


def test_quiet_day_yesterday_is_covered_while_today_is_still_open():
    assert chain_from_active_days(days(19), TODAY) == (1, date(2026, 10, 19), days(20), 1)


def test_each_week_has_its_own_two_passes():
    # 20 is this week; 17 and 18 are last week's two passes.
    assert chain_from_active_days(days(16, 19, 21), TODAY) == (3, TODAY, days(17, 18, 20), 1)


def test_a_third_quiet_day_in_one_week_ends_the_chain_and_drops_unused_passes():
    # Last week (12 to 18): 18 and 17 use the passes, 16 ends the chain, so 15 is not reached.
    assert chain_from_active_days(days(15, 19, 20, 21), TODAY) == (3, TODAY, set(), 2)


def test_passes_never_stretch_a_chain_past_its_first_active_day():
    assert chain_from_active_days(days(21), TODAY) == (1, TODAY, set(), 2)


def test_view_counts_25_focus_minutes_or_one_review_and_writes_nothing(db):
    saved_interval(db, NOW - timedelta(hours=1), NOW - timedelta(minutes=35), FOCUS_GOAL_MICROSECONDS)
    yesterday = NOW - timedelta(days=1)
    saved_interval(db, yesterday - timedelta(hours=1), yesterday - timedelta(minutes=36), 24 * MINUTE)
    saved_review(db, NOW - timedelta(days=2))
    before = all_rows(db)
    view = get_chain(db, now=NOW)
    # A review or 25 minutes qualifies for Track, never the legacy hour goal.
    legacy = get_streaks(db, now=NOW)
    assert legacy.current_streak == 0 and not any(day.qualified for day in legacy.days)
    assert legacy.days[-1].active_microseconds == 25 * MINUTE
    assert all_rows(db) == before
    by_day = {day.date: day for day in view.days}
    assert [day.date for day in view.days] == [TODAY - timedelta(days=n) for n in reversed(range(7))]
    assert by_day[TODAY].active and by_day[TODAY].active_microseconds == FOCUS_GOAL_MICROSECONDS
    assert not by_day[date(2026, 10, 20)].active and by_day[date(2026, 10, 20)].passed
    assert by_day[date(2026, 10, 19)].active and by_day[date(2026, 10, 19)].reviews == 1
    assert (view.chain_days, view.chain_through, view.passes_left_this_week) == (2, TODAY, 1)
    assert view.today_active and view.active_days_total == 2
    assert view.focus_goal_microseconds == FOCUS_GOAL_MICROSECONDS and view.free_passes_per_week == 2


def test_active_days_total_never_resets_after_a_chain_ends(db):
    for offset in (20, 19, 18):
        start = NOW - timedelta(days=offset)
        saved_interval(db, start - timedelta(hours=1), start, HOUR)
    view = get_chain(db, now=NOW)
    assert view.chain_days == 0 and view.chain_through is None
    assert view.active_days_total == 3


def test_unfinished_sessions_do_not_count(db):
    saved_interval(db, NOW - timedelta(hours=1), NOW, HOUR, state="running", closed=False)
    assert get_chain(db, now=NOW).active_days_total == 0


def test_frontend_chain_copy_has_no_shaming_words():
    from pathlib import Path

    source = (Path(__file__).resolve().parents[1] / "frontend" / "src" / "DailyStreak.tsx").read_text().lower()
    assert [word for word in BANNED if word in source] == []
