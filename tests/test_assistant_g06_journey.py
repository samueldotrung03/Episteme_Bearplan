"""G-06 HTTP regression: a duplicate title never silently selects a task.

Uses the real route/grounding/action/database stack with a deterministic router,
not a live model. It complements rather than replaces the user's Mac walkthrough.
"""
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest

from backend.app import create_app
from backend.domain.planning import list_placements
from backend.domain.projects import create_project
from backend.domain.tasks import create_task, update_task
from tests.test_assistant import FakeProvider, rows


@pytest.mark.parametrize("edit_before_apply", [False, True])
def test_duplicate_title_plan_apply_replay_and_undo_http(db, edit_before_apply):
    school = create_project(db, "School")
    research = create_project(db, "Research")
    first = create_task(db, "Review Notes", project_id=school.id)
    target = create_task(db, "Review Notes", project_id=research.id)
    before = rows(db)
    provider = FakeProvider(routes=[{
        "intent": "assign_task_date", "task": "Review Notes", "date": "2099-11-20",
    }])
    app = create_app(db, assistant_provider=provider)
    with TestClient(app, base_url="http://127.0.0.1:8765") as client:
        response = client.post("/api/assistant/chat", json={
            "model": "fixture:local", "prompt": "Plan Review Notes for 2099-11-20",
        })
        assert response.status_code == 200
        reply = response.json()
        assert reply["kind"] == "clarify" and reply["proposals"] == []
        choices = reply["clarification"]["choices"]["task_id"]
        assert {item["value"] for item in choices} == {first.id, target.id}
        assert any(item["value"] == target.id and "Research" in item["label"] for item in choices)
        assert rows(db) == before

        response = client.post("/api/assistant/chat", json={
            "model": "fixture:local", "pending": reply["clarification"]["pending"],
            "choice": {"slot": "task_id", "value": target.id},
        })
        assert response.status_code == 200
        selected = response.json()
        assert selected["kind"] == "proposal" and len(selected["proposals"]) == 1
        proposal = selected["proposals"][0]
        assert proposal["arguments"] == {"task_id": target.id, "date": "2099-11-20"}
        assert "Research" in proposal["summary"] and "2099-11-20" in proposal["summary"]
        assert rows(db) == before

        if edit_before_apply:
            update_task(db, target.id, title="Review Notes (revised)")
            after_edit = rows(db)
            response = client.post("/api/assistant/actions/apply", json={
                "proposal": proposal, "operation_id": str(uuid4()),
            })
            assert response.status_code == 409
            assert rows(db) == after_edit and list_placements(db) == []
            return

        operation = str(uuid4())
        payload = {"proposal": proposal, "operation_id": operation}
        response = client.post("/api/assistant/actions/apply", json=payload)
        assert response.status_code == 200
        applied = response.json()
        assert applied["undoable"]
        assert [(p.task_id, str(p.planned_date)) for p in list_placements(db)] == [(target.id, "2099-11-20")]
        after_apply = rows(db)

    # A recreated service must honor the durable receipt after a lost response.
    with TestClient(create_app(db, assistant_provider=FakeProvider()), base_url="http://127.0.0.1:8765") as client:
        replay = client.post("/api/assistant/actions/apply", json=payload)
        assert replay.status_code == 200 and replay.json() == {**applied, "replayed": True}
        assert rows(db) == after_apply
        undo_payload = {"undo_operation_id": str(uuid4())}
        undone = client.post(f"/api/assistant/actions/{operation}/undo", json=undo_payload)
        assert undone.status_code == 200 and list_placements(db) == []
        after_undo = rows(db)
        undo_replay = client.post(f"/api/assistant/actions/{operation}/undo", json=undo_payload)
        assert undo_replay.status_code == 200
        assert undo_replay.json() == {**undone.json(), "replayed": True}
        assert rows(db) == after_undo
        assert rows(db)["tasks"] == before["tasks"]
