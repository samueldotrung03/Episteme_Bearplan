"""Daily chain HTTP contract; /api/streaks stays as it was."""

from datetime import timedelta

from tests.test_forest import all_rows
from tests.test_streaks import HOUR, NOW, saved_interval
from tests.test_streaks_api import setup_api


def test_api_returns_the_chain_contract_and_stays_read_only(db, monkeypatch):
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")
    saved_interval(db, NOW - timedelta(hours=2), NOW - timedelta(hours=1), HOUR)
    _, client, _ = setup_api(db)
    before = all_rows(db)
    response = client.get("/api/chain")
    assert response.status_code == 200
    assert response.json() == {
        "today": "2026-10-21", "timezone": "America/Los_Angeles",
        "focus_goal_microseconds": 25 * 60_000_000, "free_passes_per_week": 2,
        "chain_days": 1, "chain_through": "2026-10-21", "passes_left_this_week": 2,
        "today_active": True, "active_days_total": 1,
        "days": [{"date": f"2026-10-{day}", "active_microseconds": HOUR if day == 21 else 0, "reviews": 0,
                  "active": day == 21, "passed": False} for day in range(15, 22)],
    }
    assert client.get("/api/chain").json() == response.json() and all_rows(db) == before
    assert client.get("/api/streaks").status_code == 200
