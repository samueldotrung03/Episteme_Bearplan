"""HTTP boundary for the Inbox, using disposable databases."""
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from backend.app import MAX_REQUEST_BYTES, create_app
from backend.domain.calendar import application_today
from backend.domain.inbox import list_items
from backend.domain.planning import list_placements
from backend.domain.tasks import list_tasks
from backend.storage.db import open_database

ITEMS = "/api/inbox/items"
PROFILE = {"kind": "research", "name": "Synthetic Lab", "stage": "saved"}


def op():
    return str(uuid4())


def add(client, text="Read the synthetic brief"):
    response = client.post(ITEMS, json={"operation_id": op(), "text": text})
    assert response.status_code == 200
    return response.json()


def decide(client, item, action, **fields):
    return client.post(f"{ITEMS}/{item['id']}/decide", json={
        "operation_id": op(), "expected_revision": item["revision"], "action": action, **fields})


def set_now(monkeypatch, instant):
    monkeypatch.setattr("backend.routes.inbox.application_today", lambda: application_today(instant))


def test_create_retry_survives_restart_and_conflicting_reuse(client, db):
    item = add(client)
    url = f"{ITEMS}/{item['id']}/decide"
    payload = {"operation_id": op(), "expected_revision": 1, "action": "create", "title": "Outline",
               "deadline": "2099-11-20", "estimate_minutes": 30, "planned_date": "2099-11-18"}
    first = client.post(url, json=payload)
    assert first.status_code == 200
    result = first.json()
    assert result["item"]["status"] == "linked"
    assert result["item"]["task_id"] == result["task"]["id"] == result["placement"]["task_id"]
    restarted = TestClient(create_app(open_database(db.path)), base_url="http://127.0.0.1:8765")
    replay = restarted.post(url, json=payload)
    assert replay.status_code == 200 and replay.json() == result
    conflict = restarted.post(url, json={**payload, "title": "Different"})
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "week_conflict"
    assert conflict.json()["error"]["field"] == "operation_id"
    assert len(list_tasks(db)) == len(list_placements(db)) == 1


def test_stale_revision_is_409_and_past_deadline_is_422(client, db):
    item = add(client)
    edited = decide(client, item, "edit", text="Edited").json()["item"]
    stale = decide(client, item, "create", title="No")
    assert stale.status_code == 409 and stale.json()["error"]["field"] == "expected_revision"
    past = decide(client, edited, "create", title="No", deadline="2020-01-01")
    assert past.status_code == 422 and past.json()["error"]["field"] == "deadline"
    again = decide(client, edited, "reopen")
    assert again.status_code == 422 and again.json()["error"]["code"] == "invalid_input"
    assert list_tasks(db) == []
    assert client.get(ITEMS).json()["items"] == [edited]


def test_duplicate_source_is_409(client, db, monkeypatch):
    monkeypatch.setattr("backend.domain.inbox._evidence", lambda conn, evidence_id: {"revision": 3, "stale": True})
    payload = {"operation_id": op(), "text": "From a source", "evidence_id": "ev-1", "evidence_revision": 3}
    first = client.post(ITEMS, json=payload)
    assert first.status_code == 200 and first.json()["source_status"] == "stale"
    second = client.post(ITEMS, json={**payload, "operation_id": op()})
    assert second.status_code == 409 and second.json()["error"]["field"] == "evidence_id"
    changed = client.post(ITEMS, json={**payload, "operation_id": op(), "evidence_id": "ev-2", "evidence_revision": 2})
    assert changed.status_code == 409 and changed.json()["error"]["field"] == "evidence_revision"
    assert len(client.get(ITEMS).json()["items"]) == 1


def test_deferred_item_resurfaces_by_the_app_calendar_not_utc(client, monkeypatch):
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")
    set_now(monkeypatch, datetime(2026, 12, 21, 18, tzinfo=UTC))
    deferred = decide(client, add(client), "defer", until="2026-12-22")
    assert deferred.status_code == 200
    # Already December 22 in UTC, still the evening of December 21 in the app's calendar.
    set_now(monkeypatch, datetime(2026, 12, 22, 3, tzinfo=UTC))
    assert client.get(ITEMS).json()["items"][0]["status"] == "deferred"
    set_now(monkeypatch, datetime(2026, 12, 22, 8, tzinfo=UTC))
    assert client.get(ITEMS).json()["items"][0]["status"] == "open"


def test_opportunity_replaces_the_profile_and_creates_no_task(client, db):
    item = add(client)
    url = f"{ITEMS}/{item['id']}/opportunity"
    saved = client.post(url, json={"operation_id": op(), "expected_revision": 1, **PROFILE,
                                   "deadline": None, "papers": ["Synthetic paper"]})
    assert saved.status_code == 200
    assert saved.json()["status"] == "opportunity"
    assert saved.json()["opportunity"]["papers"] == ["Synthetic paper"]
    assert saved.json()["opportunity"]["deadline"] is None
    replaced = client.post(url, json={"operation_id": op(), "expected_revision": 2, **PROFILE, "stage": "applied"})
    assert replaced.status_code == 200
    assert replaced.json()["opportunity"]["papers"] == []
    assert client.get(ITEMS).json()["items"] == [replaced.json()]
    assert list_tasks(db) == [] and list_placements(db) == []


def test_resume_context_round_trip(client):
    task = client.post("/api/tasks", json={"title": "Leaf"}).json()
    url = f"/api/inbox/resume/{task['id']}"
    empty = {"task_id": task["id"], "revision": 0, "next_step": "", "materials": ""}
    assert client.get(url).json() == empty
    body = {"operation_id": op(), "task_revision": 1, "expected_revision": 0, "next_step": "Page 4", "materials": "Notes"}
    saved = client.post(url, json=body)
    assert saved.status_code == 200 and saved.json()["revision"] == 1
    assert client.get(url).json() == client.post(url, json=body).json() == saved.json()
    stale = client.post(url, json={**body, "operation_id": op()})
    assert stale.status_code == 409 and stale.json()["error"]["field"] == "expected_revision"
    assert client.get("/api/inbox/resume/missing").status_code == 422
    assert client.get("/api/tasks").json()["tasks"] == [task]


def test_malformed_and_unknown_fields_change_nothing(client, db):
    item = add(client)
    before = list_items(db, today=application_today()[0])
    task = client.post("/api/tasks", json={"title": "Leaf"}).json()
    decision = {"operation_id": op(), "expected_revision": 1, "action": "park"}
    resume = {"operation_id": op(), "task_revision": 1, "expected_revision": 0, "next_step": "", "materials": ""}
    profile = {"operation_id": op(), "expected_revision": 1, **PROFILE}
    cases = [
        (ITEMS, {"operation_id": op(), "text": "x", "extra": 1}),
        (ITEMS, {"operation_id": "not-a-uuid", "text": "x"}),
        (ITEMS, {"operation_id": op(), "text": " "}),
        (ITEMS, {"operation_id": op(), "text": "x" * 2001}),
        (ITEMS, {"operation_id": op(), "text": "x", "evidence_id": "ev-1"}),
        (f"{ITEMS}/{item['id']}/decide", {**decision, "extra": 1}),
        (f"{ITEMS}/{item['id']}/decide", {**decision, "expected_revision": True}),
        (f"{ITEMS}/{item['id']}/decide", {**decision, "action": "apply"}),
        (f"{ITEMS}/{item['id']}/decide", {**decision, "title": "Not for park"}),
        (f"{ITEMS}/missing/decide", decision),
        (f"{ITEMS}/{item['id']}/opportunity", {**profile, "extra": 1}),
        (f"{ITEMS}/{item['id']}/opportunity", {**profile, "kind": "job"}),
        (f"{ITEMS}/{item['id']}/opportunity", {**profile, "stage": "applied"}),
        (f"{ITEMS}/{item['id']}/opportunity", {**profile, "interview_at": "2027-01-05T10:00:00+08:00:30"}),
        (f"/api/inbox/resume/{task['id']}", {**resume, "extra": 1}),
        (f"/api/inbox/resume/{task['id']}", {**resume, "expected_revision": -1}),
    ]
    for url, body in cases:
        response = client.post(url, json=body)
        assert response.status_code == 422, (url, body)
        assert response.json()["error"]["code"] == "invalid_input"
    assert list_items(db, today=application_today()[0]) == before
    assert client.get(f"/api/inbox/resume/{task['id']}").json()["revision"] == 0
    assert len(list_tasks(db)) == 1


@pytest.mark.parametrize("headers", [
    {"Origin": "https://evil.example"}, {"Origin": "http://127.0.0.1:9999"},
    {"Sec-Fetch-Site": "cross-site"}, {"Sec-Fetch-Site": "same-site"},
])
def test_foreign_reads_and_writes_are_refused(client, db, headers):
    item = add(client)
    task = client.post("/api/tasks", json={"title": "Leaf"}).json()
    resume = f"/api/inbox/resume/{task['id']}"
    for url in (ITEMS, resume):
        response = client.get(url, headers=headers)
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "cross_origin"
    for url, body in [
        (ITEMS, {"operation_id": op(), "text": "Injected"}),
        (f"{ITEMS}/{item['id']}/decide", {"operation_id": op(), "expected_revision": 1, "action": "create", "title": "Injected"}),
        (f"{ITEMS}/{item['id']}/opportunity", {"operation_id": op(), "expected_revision": 1, **PROFILE}),
        (resume, {"operation_id": op(), "task_revision": 1, "expected_revision": 0, "next_step": "x", "materials": ""}),
    ]:
        assert client.post(url, json=body, headers=headers).status_code == 403
    assert client.get(ITEMS, headers={"Sec-Fetch-Site": "same-origin"}).json()["items"] == [item]
    assert len(list_tasks(db)) == 1


def test_responses_are_not_cached_and_large_bodies_are_refused(client):
    assert client.get(ITEMS).headers["cache-control"] == "no-store"
    large = client.post(ITEMS, json={"operation_id": op(), "text": "x" * (MAX_REQUEST_BYTES + 1)})
    assert large.status_code == 413


def test_only_decisions_ask_google_to_sync(client, monkeypatch):
    nudges = []
    monkeypatch.setattr(client.app.state.google_sync, "nudge", lambda: nudges.append(1))
    item = add(client)
    client.post(f"{ITEMS}/{item['id']}/opportunity", json={"operation_id": op(), "expected_revision": 1, **PROFILE})
    assert nudges == []
    assert decide(client, {**item, "revision": 2}, "create", title="Prep").status_code == 200
    assert nudges == [1]
