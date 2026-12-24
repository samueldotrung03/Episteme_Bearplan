"""Who may do what: the connector can only read project names and send lists; the page decides."""
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.domain.ai_connector import CONNECTOR_PATHS, TOKEN_FILENAME, TOKEN_HEADER, token_matches
from backend.domain.projects import create_project, list_projects
from backend.domain.tasks import list_tasks
from backend.platform.secrets import secrets_dir

PROJECTS, PROPOSALS = "/api/ai/connector/projects", "/api/ai/connector/proposals"
LIST = {"client": "claude-ai", "project": "Biology Final", "tasks": [{"title": "Review chapters"}, {"title": "Practice exam"}]}


def op():
    return {"operation_id": str(uuid4())}


@pytest.fixture
def token(client):
    assert client.post("/api/ai/connection").status_code == 200
    return (secrets_dir() / TOKEN_FILENAME).read_text(encoding="utf-8")


@pytest.fixture
def key(token):
    return {TOKEN_HEADER: token}


def code(response):
    return response.status_code, response.json()["error"]["code"]


def test_connect_and_disconnect(client, db):
    assert client.get("/api/ai/connection").json() == {"connected": False, "connected_at": None, "command": None, "args": []}
    view = client.post("/api/ai/connection")
    path = secrets_dir() / TOKEN_FILENAME
    old = path.read_text(encoding="utf-8")
    assert path.stat().st_mode & 0o777 == 0o600 and len(old) >= 32
    body = view.json()
    assert body["connected"] and body["connected_at"] and str(db.path.parent) in body["args"] and ".venv" not in body["command"]
    assert client.get("/api/ai/connection").json() == body
    assert client.get(PROJECTS, headers={TOKEN_HEADER: old}).status_code == 200
    assert client.delete("/api/ai/connection").status_code == 204 and not path.exists()
    assert code(client.get(PROJECTS, headers={TOKEN_HEADER: old})) == (401, "connector_disconnected")
    client.post("/api/ai/connection")
    assert not token_matches(old) and token_matches(path.read_text(encoding="utf-8"))
    for text in (view.text, client.get("/api/ai/connection").text, (secrets_dir() / "status.json").read_text()):
        assert old not in text


def test_connector_paths_need_the_token(client, token):
    assert CONNECTOR_PATHS == {PROJECTS, PROPOSALS}
    for headers in ({}, {TOKEN_HEADER: ""}, {TOKEN_HEADER: "x" * len(token)}, {TOKEN_HEADER: token + "x"}):
        assert code(client.get(PROJECTS, headers=headers))[0] == 401
        assert code(client.post(PROPOSALS, headers=headers, json=LIST))[0] == 401
    for extra in ({"Origin": "http://127.0.0.1:8765"}, {"Origin": "https://evil.example"}, {"Origin": "null"}, {"Sec-Fetch-Site": "same-site"}):
        assert code(client.get(PROJECTS, headers={TOKEN_HEADER: token, **extra})) == (403, "cross_origin")
    assert code(client.get(PROJECTS + "/", headers={}))[0] == 401
    assert client.get("/api/ai/proposals").json() == {"proposals": [], "undoable": []}


def test_connector_reads_names_only(client, db, key):
    create_project(db, "Garden")
    body = client.get(PROJECTS, headers=key).json()
    assert set(body) == {"today", "projects"} and "Garden" in body["projects"] and all(isinstance(name, str) for name in body["projects"])


def test_token_cannot_decide(client, db, key):
    sent = client.post(PROPOSALS, headers=key, json=LIST).json()
    assert sent["status"] == "waiting" and sent["repeated"] is False and set(sent) == {"id", "status", "repeated"}
    base = f"/api/ai/proposals/{sent['id']}"
    for method, path, body in (("POST", base + "/add", {**op(), "selected": [0]}), ("POST", base + "/dismiss", op()),
                               ("POST", base + "/undo", op()), ("GET", "/api/ai/proposals", None), ("GET", "/api/ai/connection", None),
                               ("POST", "/api/ai/connection", None), ("DELETE", "/api/ai/connection", None), ("POST", "/api/tasks", {"title": "x"})):
        assert code(client.request(method, path, headers=key, json=body)) == (403, "connector_not_allowed")
    assert list_tasks(db) == [] and len(client.get("/api/ai/proposals").json()["proposals"]) == 1


@pytest.mark.parametrize("headers", [{"Origin": "https://evil.example"}, {"Sec-Fetch-Site": "cross-site"}, {"Sec-Fetch-Site": "same-site"}])
def test_other_sites_cannot_use_page_routes(client, headers):
    for method, path in (("GET", "/api/ai/proposals"), ("GET", "/api/ai/connection"), ("POST", "/api/ai/connection"),
                         ("DELETE", "/api/ai/connection"), ("POST", f"/api/ai/proposals/{uuid4()}/add")):
        assert code(client.request(method, path, headers=headers)) == (403, "cross_origin")


def test_large_and_invalid_bodies(client, key):
    assert code(client.post(PROPOSALS, headers=key, content=b"x" * (1024 * 1024 + 1)))[0] == 413
    assert client.post(PROPOSALS, headers=key, json={**LIST, "apply": True}).status_code == 422
    refused = client.post(PROPOSALS, headers=key, json={**LIST, "tasks": [{"title": "Fine"}, {"title": "Bad", "deadline": "2001-01-01"}]})
    assert refused.status_code == 422 and refused.json()["error"]["field"] == "tasks[1].deadline"
    assert "Task 2 (Bad)" in refused.json()["error"]["message"]


def test_page_adds_and_undoes_and_only_those_wake_google(db, monkeypatch):
    app = create_app(db)
    nudges = []
    monkeypatch.setattr(app.state.google_sync, "nudge", lambda: nudges.append(1))
    client = TestClient(app, base_url="http://127.0.0.1:8765")
    client.post("/api/ai/connection")
    key = {TOKEN_HEADER: (secrets_dir() / TOKEN_FILENAME).read_text()}
    first = client.post(PROPOSALS, headers=key, json=LIST).json()["id"]
    second = client.post(PROPOSALS, headers=key, json={**LIST, "project": "Other"}).json()["id"]
    assert client.post(f"/api/ai/proposals/{second}/dismiss", json=op()).json()["status"] == "dismissed"
    assert client.get("/api/ai/proposals").headers["cache-control"] == "no-store" and nudges == []
    press = {**op(), "selected": [0]}
    added = client.post(f"/api/ai/proposals/{first}/add", json=press)
    assert added.status_code == 200 and added.json()["project"]["name"] == "Biology Final" and nudges == [1]
    assert client.post(f"/api/ai/proposals/{first}/add", json=press).json() == added.json()
    assert code(client.post(f"/api/ai/proposals/{first}/add", json={**op(), "selected": [0]})) == (409, "proposal_conflict")
    assert code(client.post(f"/api/ai/proposals/{uuid4()}/dismiss", json=op())) == (404, "not_found")
    nudges.clear()
    assert client.post(f"/api/ai/proposals/{first}/undo", json=op()).json()["status"] == "undone" and nudges == [1]
    assert list_tasks(db) == [] and [p.name for p in list_projects(db) if not p.is_default] == []
