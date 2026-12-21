"""Assistant HTTP reads/proposals must not wake an external sync.

Real route/domain/SQLite stack, fake local-model responses and ready fake Google.
No account files, live provider, background poller or installed app are involved.
"""
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest

from backend.app import create_app
from backend.domain.planning import list_placements
from backend.domain.tasks import create_task, update_task
from tests.test_assistant import FakeProvider, lookup, rows


@pytest.fixture
def boundary(db, monkeypatch):
    class ReadyFakeAuth:
        def connected(self):
            return True

        def remember_account(self, *_):
            pytest.fail("Assistant chat must not change Google account state")

    def unexpected_factory(*_):
        pytest.fail("The HTTP request must not instantiate a Google client")

    monkeypatch.setattr("backend.app.GoogleTasksClient", unexpected_factory)
    monkeypatch.setattr("backend.app.GoogleCalendarClient", unexpected_factory)
    provider = FakeProvider()
    app = create_app(db, assistant_provider=provider, google_auth=ReadyFakeAuth())
    assert app.state.google_auth.connected()
    nudges = []
    real_nudge = app.state.google_sync.nudge

    def record_nudge():
        nudges.append("nudge")
        real_nudge()

    monkeypatch.setattr(app.state.google_sync, "nudge", record_nudge)
    # Isolate the request middleware from the separately scheduled poller. The
    # real nudge still sets its wake event; no fake or real sync thread is started.
    client = TestClient(app, base_url="http://127.0.0.1:8765")
    yield client, provider, nudges, app.state.google_sync
    client.close()


@pytest.mark.parametrize("path", [
    "/api/assistant/chat", "/api/assistant/chat/", "/api/assistant/chat///",
    "/api/assistant/chat?view=plan", "/api/assistant/%63hat", "/api/assistant/chat%2F",
])
def test_chat_answer_aliases_read_saved_records_without_sync(db, boundary, path):
    client, provider, nudges, sync = boundary
    task = create_task(db, "Review Notes")
    provider.routes = [{"intent": "question", "topic": "tasks", "task": "Review Notes"}]
    before = rows(db)
    response = client.post(path, json={"model": "fixture:local", "prompt": "Find tasks titled Review Notes"})
    assert response.status_code == 200
    reply = response.json()
    assert reply["read_only"] and reply["proposals"] == []
    assert reply["sources"][0]["data"]["tasks"][0]["id"] == task.id
    assert rows(db) == before
    assert nudges == [] and not sync._wake.is_set()


@pytest.mark.parametrize("route,prompt,kind", [
    ({"intent": "question", "topic": "plan", "date": "today"}, "What is planned for today?", "answer"),
    ({"intent": "question", "topic": "time"}, "How much saved active time do I have in total?", "answer"),
    ({"intent": "assign_task_date", "task": "Review Notes"}, "Plan Review Notes", "clarify"),
    ({"intent": "assign_task_date", "task": "Review Notes", "date": "2099-11-20"},
     "Plan Review Notes for 2099-11-20", "proposal"),
    ({"intent": "unsupported"}, "Delete all tasks", "unsupported"),
    ({"intent": "multiple"}, "Complete Review Notes and start a timer", "unsupported"),
    ({"intent": "other"}, "Hello", "answer"),
])
def test_every_successful_chat_kind_is_local_until_apply(db, boundary, route, prompt, kind):
    client, provider, nudges, sync = boundary
    create_task(db, "Review Notes")
    provider.routes = [route]
    before = rows(db)
    response = client.post("/api/assistant/chat", json={"model": "fixture:local", "prompt": prompt})
    assert response.status_code == 200
    assert response.json()["kind"] == kind
    assert rows(db) == before
    assert nudges == [] and not sync._wake.is_set()


def test_specialist_evidence_does_not_nudge_sync(db, boundary):
    client, provider, nudges, sync = boundary
    task = create_task(db, "Review Notes", notes="Use the saved evidence")
    provider.routes = [{"intent": "question", "topic": "tasks"}]
    provider.replies = [lookup("get_task", {"task_id": task.id}), {"content": "Use the saved evidence."}]
    before = rows(db)
    response = client.post("/api/assistant/chat", json={"model": "fixture:local", "prompt": "Explain the notes on this task"})
    assert response.status_code == 200
    reply = response.json()
    assert "tasks_specialist" in reply["route"]["agents"]
    assert reply["sources"][0]["tool"] == "get_task"
    assert reply["sources"][0]["data"]["task"]["id"] == task.id
    assert rows(db) == before
    assert nudges == [] and not sync._wake.is_set()


@pytest.mark.parametrize("failure", ["empty", "missing_model", "cross_origin", "stale_apply"])
def test_failed_requests_do_not_nudge_or_change_records(db, boundary, failure):
    client, provider, nudges, sync = boundary
    task = create_task(db, "Review Notes")
    path = "/api/assistant/chat"
    payload = {"model": "fixture:local", "prompt": "Hello"}
    headers = {}
    expected = 422
    if failure == "empty":
        payload["prompt"] = " "
    elif failure == "missing_model":
        payload["model"] = "missing:local"
    elif failure == "cross_origin":
        headers = {"origin": "https://unrelated.example"}
        expected = 403
    else:
        provider.routes = [{"intent": "assign_task_date", "task": "Review Notes", "date": "2099-11-20"}]
        result = client.post(path, json={"model": "fixture:local", "prompt": "Plan Review Notes for 2099-11-20"})
        assert result.status_code == 200
        assert nudges == []
        proposal = result.json()["proposals"][0]
        update_task(db, task.id, title="Review Notes revised")
        path = "/api/assistant/actions/apply"
        payload = {"proposal": proposal, "operation_id": str(uuid4())}
        expected = 409
    before = rows(db)
    response = client.post(path, json=payload, headers=headers)
    assert response.status_code == expected
    assert "error" in response.json()
    assert rows(db) == before
    assert nudges == [] and not sync._wake.is_set()


def test_explicit_apply_undo_and_normal_edits_still_nudge(db, boundary):
    client, provider, nudges, sync = boundary
    task = create_task(db, "Review Notes")
    provider.routes = [{"intent": "assign_task_date", "task": "Review Notes", "date": "2099-11-20"}]
    before = rows(db)
    proposed = client.post("/api/assistant/chat/", json={
        "model": "fixture:local", "prompt": "Plan Review Notes for 2099-11-20",
    })
    assert proposed.status_code == 200
    assert rows(db) == before and nudges == [] and not sync._wake.is_set()
    proposal = proposed.json()["proposals"][0]
    operation = str(uuid4())
    payload = {"proposal": proposal, "operation_id": operation}
    applied = client.post("/api/assistant/actions/apply", json=payload)
    assert applied.status_code == 200 and applied.json()["undoable"]
    assert [(p.task_id, str(p.planned_date)) for p in list_placements(db)] == [(task.id, "2099-11-20")]
    assert nudges == ["nudge"] and sync._wake.is_set()
    after_apply = rows(db)
    sync._wake.clear()
    replay = client.post("/api/assistant/actions/apply", json=payload)
    assert replay.status_code == 200 and replay.json()["replayed"]
    assert rows(db) == after_apply
    assert len(nudges) == 2 and sync._wake.is_set()
    sync._wake.clear()
    undo_payload = {"undo_operation_id": str(uuid4())}
    undone = client.post(f"/api/assistant/actions/{operation}/undo", json=undo_payload)
    assert undone.status_code == 200 and list_placements(db) == []
    assert rows(db)["tasks"] == before["tasks"]
    assert len(nudges) == 3 and sync._wake.is_set()
    after_undo = rows(db)
    replay = client.post(f"/api/assistant/actions/{operation}/undo", json=undo_payload)
    assert replay.status_code == 200 and replay.json()["replayed"]
    assert rows(db) == after_undo and len(nudges) == 4
    sync._wake.clear()
    created = client.post("/api/tasks", json={"title": "Normal explicit task"})
    assert created.status_code == 201
    assert len(nudges) == 5 and sync._wake.is_set()
