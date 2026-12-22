"""The assembled app: a source, a course fact and a task meet in one day plan. Synthetic data."""

from datetime import timedelta
from uuid import uuid4

from fastapi.testclient import TestClient

from backend.app import create_app
from backend.domain.calendar import application_today
from backend.domain.dayplan import DayPlanService
from backend.domain.intake import busy_windows
from backend.domain.academic import academic_needs


def op():
    return str(uuid4())


def test_source_to_inbox_to_day_plan_and_back(db, monkeypatch):
    app = create_app(db)
    nudges = []
    monkeypatch.setattr(app.state.google_sync, "nudge", lambda: nudges.append(1))
    assert isinstance(app.state.dayplan, DayPlanService)
    assert (app.state.dayplan._busy, app.state.dayplan._needs) == (busy_windows, academic_needs)
    client = TestClient(app, base_url="http://127.0.0.1:8765")
    today = application_today()[0]
    day = (today + timedelta(days=1)).isoformat()

    account = client.post("/api/intake/accounts", json={
        "provider": "calendar", "account_key": "synthetic", "scopes": ["primary"], "operation_id": op()}).json()
    page = client.post(f"/api/intake/accounts/{account['id']}/pages", json={
        "account_key": "synthetic", "expected_revision": account["revision"], "operation_id": op(), "items": [{
            "remote_id": "all-day", "scope": "primary", "kind": "event", "title": "Synthetic all-day event",
            "source_version": 1, "posted_date": today.isoformat(), "all_day": True,
            "start": day, "end": (today + timedelta(days=2)).isoformat()}]})
    assert page.status_code == 200, page.text

    item = client.post("/api/inbox/items", json={"text": "Read chapter one", "operation_id": op()}).json()
    made = client.post(f"/api/inbox/items/{item['id']}/decide", json={
        "action": "create", "expected_revision": item["revision"], "operation_id": op(),
        "title": "Read chapter one", "deadline": day, "estimate_minutes": 30})
    assert made.status_code == 200, made.text
    nudges.clear()

    # The real busy calendar reaches the planner: a full day leaves no room.
    full = client.post("/api/dayplan/preview", json={"day": day})
    assert full.status_code == 200, full.text
    assert (full.json()["capacity_minutes"], full.json()["placements"]) == (0, [])
    assert [left["placed_minutes"] for left in full.json()["not_fitting"]] == [0]
    assert client.post("/api/dayplan/preview", json={"day": day}).json() == full.json()
    assert full.headers["cache-control"] == "no-store"
    before = client.get("/api/planning").json()
    # An explicit window, so the hour this test runs at does not matter.
    draft = client.post("/api/dayplan/preview", json={"day": today.isoformat(), "start_minute": 540}).json()
    assert nudges == [] and client.get("/api/planning").json() == before

    key = op()
    body = {"operation_id": key, "preview_token": draft["preview_token"], "plan": draft["plan"]}
    saved = client.post("/api/dayplan/apply", json=body)
    assert saved.status_code == 200, saved.text
    assert client.post("/api/dayplan/apply", json=body).json() == saved.json()
    task_id = made.json()["task"]["id"]
    assert [p["task_id"] for p in client.get("/api/planning").json()["placements"]] == [task_id]
    assert nudges
    undone = client.post("/api/dayplan/reverse", json={"operation_id": op(), "original_operation_id": key})
    assert undone.status_code == 200, undone.text
    assert client.get("/api/planning").json()["placements"] == []
    assert client.get("/api/dayplan/preferences", headers={"sec-fetch-site": "same-site"}).status_code == 403
