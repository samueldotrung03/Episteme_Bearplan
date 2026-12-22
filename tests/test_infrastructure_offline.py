"""Core HTTP persistence with model/provider access unavailable (no poller)."""

import socket
import subprocess
from uuid import uuid4

from fastapi.testclient import TestClient

from backend.app import create_app
from backend.platform.ollama import OllamaProvider
from backend.storage.db import open_database


def test_offline_capture_move_restart_and_lost_response_replay(db, monkeypatch):
    attempts = []

    def refused(*args, **kwargs):
        attempts.append("external I/O")
        raise AssertionError("Manual capture/planning must not require external I/O")

    class DisconnectedAuth:
        def connected(self):
            return False

        def account_binding(self):
            return False, None

        def remember_account(self, *args):
            refused()

    monkeypatch.setattr(socket.socket, "connect", refused)
    monkeypatch.setattr(socket, "create_connection", refused)
    monkeypatch.setattr(subprocess, "Popen", refused)
    monkeypatch.setattr(OllamaProvider, "_json", refused)
    monkeypatch.setattr("backend.app.GoogleTasksClient", refused)
    monkeypatch.setattr("backend.app.GoogleCalendarClient", refused)
    payload = {
        "operation_id": str(uuid4()), "title": "Offline review",
        "notes": "Keep the original evidence", "deadline": "2099-11-20",
        "planned_date": "2026-12-21", "estimate_minutes": 30,
    }
    # Deliberately avoid lifespan: this proves request independence, not the
    # background sync scheduler or physical network-disconnection behavior.
    client = TestClient(create_app(db, google_auth=DisconnectedAuth()),
                        base_url="http://127.0.0.1:8765")
    try:
        saved = client.post("/api/task-captures", json=payload)
        assert saved.status_code == 201
        receipt = saved.json()
        task = receipt["task"]
        placement = receipt["placement"]
        plan = client.get("/api/planning", params={"week": "2026-12-21"})
        assert plan.status_code == 200
        assert plan.json()["tasks"] == [task]
        assert plan.json()["placements"] == [placement]
        moved = client.patch(f"/api/placements/{placement['id']}",
                             json={"planned_date": "2026-12-23"})
        assert moved.status_code == 200
        assert moved.json()["id"] == placement["id"]
        assert moved.json()["task_id"] == task["id"]
    finally:
        client.close()

    restarted = TestClient(create_app(open_database(db.path), google_auth=DisconnectedAuth()),
                           base_url="http://127.0.0.1:8765")
    try:
        # A lost-response retry returns its historical receipt, without moving
        # the current placement back or creating another task/date.
        replay = restarted.post("/api/task-captures", json=payload)
        assert replay.status_code == 201
        assert replay.json() == receipt
        plan = restarted.get("/api/planning", params={"week": "2026-12-21"})
        assert plan.status_code == 200
        assert plan.json()["tasks"] == [task]
        assert plan.json()["placements"] == [moved.json()]
        assert plan.json()["placements"][0]["planned_date"] == "2026-12-23"
        assert restarted.get("/api/tasks").json()["tasks"] == [task]
        assert task["notes"] == payload["notes"]
        assert task["deadline"] == payload["deadline"]
        assert attempts == []
    finally:
        restarted.close()
