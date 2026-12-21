"""Local drafting uses the Assistant's Ollama client and a fake model in tests."""

import asyncio
from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.domain.assistant import AssistantError
from backend.domain.job_draft import build_draft_messages, choose_model, draft_answer, fit_length
from backend.platform.ollama import OllamaProvider
from tests.test_job_extension import headers, pair
from tests.test_job_profile import sample

PAGE = {"url": "https://jobs.lever.co/bear/1", "title": "Engineer", "host": "jobs.lever.co", "site": "lever"}
FIELD = {"field_id": "why", "label": "Why this role?", "type": "textarea", "required": False, "max_length": 40}


class FakeModel:
    def __init__(self, names=None, text="I study at Berkeley and build local software."):
        self.names = names if names is not None else [{"name": "qwen3:8b"}, {"name": "qwen3:4b"}]
        self.text = text
        self.calls = []
        self.error = None

    async def models(self):
        self.calls.append("models")
        if self.error == "down":
            raise AssistantError("ollama_unavailable", "Ollama is not running.", 503)
        return self.names

    async def check_model(self, model):
        self.calls.append(("check", model))
        if self.error == "missing":
            raise AssistantError("model_missing", "That model is not installed.", 503)

    async def complete(self, model, messages, *, max_tokens=800, timeout=90):
        self.calls.append({"model": model, "messages": messages, "max_tokens": max_tokens, "timeout": timeout})
        if self.error == "timeout":
            raise AssistantError("assistant_timeout", "too slow", 504)
        if self.error == "clock":
            raise TimeoutError()
        if self.error == "empty":
            return "   "
        return self.text

    async def chat(self, *args, **kwargs):
        raise AssertionError("drafting must use complete(), not assistant chat")


def app_client(db, provider):
    return TestClient(create_app(db, assistant_provider=provider), base_url="http://127.0.0.1:8765")


def test_fit_length_stops_at_the_last_whole_word():
    assert fit_length("collaborate with the team", 16) == "collaborate with"
    assert fit_length("collaborate with the team", 15) == "collaborate"
    assert fit_length("University", 5) == "Unive"
    assert fit_length("Hello world!!! extra", 14) == "Hello world"
    assert fit_length("Already short", 80) == "Already short"
    assert fit_length("I study at the University of California, Berkeley", 40) == "I study at the University of California"


def test_fit_length_drops_a_dangling_connector_from_the_80_character_sample():
    """A cut through the next word used to leave ', and' at the end of this draft."""
    longer = (
        "I will contribute by completing assigned tasks, learning the codebase, and "
        "helping the team ship a small fix."
    )
    through_and = "I will contribute by completing assigned tasks, learning the codebase, and hel"
    assert fit_length(longer, len(through_and)) == (
        "I will contribute by completing assigned tasks, learning the codebase"
    )


def test_draft_completion_keeps_temperature_at_zero():
    provider = OllamaProvider()
    seen = {}

    async def fake_json(method, path, payload=None, *, timeout=5):
        seen["payload"] = payload
        return {"done": True, "message": {"content": "I study at Berkeley."}}

    provider._json = fake_json
    text = asyncio.run(provider.complete("qwen3:8b", [{"role": "user", "content": "hi"}]))
    assert text == "I study at Berkeley."
    assert seen["payload"]["options"]["temperature"] == 0
    assert seen["payload"]["think"] is False


def test_choose_model_prefers_the_assistant_default():
    assert choose_model(["qwen3:4b", "qwen3:8b", "llama3"]) == "qwen3:8b"
    assert choose_model(["llama3", "qwen3:4b"]) == "qwen3:4b"
    assert choose_model(["llama3"]) is None


def test_prompt_is_grounded_and_names_missing_facts():
    messages = build_draft_messages(
        {
            "full_name": "Ada Lovelace", "email": "ada@example.com", "phone": "",
            "requires_sponsorship": False, "education": [], "experience": [],
            "skills": ["Python"], "other_urls": [], "resume_text": "",
        },
        [{"question": "Why this role?", "answer": "I like local tools."}],
        page=PAGE, job_description="Build a local planner.", field=FIELD,
        instruction="Mention Berkeley.", history=[{"role": "user", "content": "Shorter, please."}],
    )
    system = messages[0]["content"]
    assert "say what is missing" in system
    assert "Do not invent employers, job titles, degrees, schools, dates, GPAs, or other facts." in system
    assert "Describe the applicant only with details that appear in the known facts" in system
    assert "Do not add traits, interests, enthusiasm, or goals" in system
    assert "unless those words are already there" in system
    assert "The job description describes the employer, not the applicant." in system
    assert "Do not answer demographic" in system
    assert "at most 40 characters" in system
    grounded = messages[1]["content"]
    assert "Ada Lovelace" in grounded and "ada@example.com" in grounded
    assert "Requires sponsorship: no" in grounded
    assert "Phone" in grounded and "Not in the profile" in grounded
    assert "I like local tools." in grounded
    assert "Build a local planner." in grounded
    assert "Mention Berkeley." in grounded
    assert messages[2] == {"role": "user", "content": "Shorter, please."}
    assert messages[-1]["content"].startswith("Write the final answer")


def test_draft_route_truncates_and_does_not_write(db, monkeypatch):
    provider = FakeModel(text="I study at the University of California, Berkeley and build local software for myself.")
    client = app_client(db, provider)
    assert client.put("/api/profile", json=sample()).status_code == 200
    token = pair(client)["token"]
    writes = {"n": 0}
    real_write = db.write

    @contextmanager
    def counting():
        writes["n"] += 1
        with real_write() as conn:
            yield conn

    monkeypatch.setattr(db, "write", counting)
    response = client.post("/api/extension/draft", headers=headers(token), json={
        "page": PAGE, "job_description": "Build a local planner. Do not invent a second degree.",
        "field": FIELD, "instruction": "One sentence.", "history": [{"role": "assistant", "content": "Draft one."}],
    })
    assert response.status_code == 200
    assert response.json()["model"] == "qwen3:8b"
    assert response.json()["text"] == fit_length(provider.text, 40)
    assert response.json()["text"] == "I study at the University of California"
    assert not response.json()["text"].endswith(",")
    assert writes["n"] == 0
    sent = provider.calls[-1]
    assert sent["model"] == "qwen3:8b"
    assert sent["timeout"] == 90
    assert "Do not invent" in sent["messages"][0]["content"]
    assert "ada@example.com" in sent["messages"][1]["content"]
    assert "Build a local planner." in sent["messages"][1]["content"]
    assert "chat" not in provider.calls


def test_fill_plan_does_not_call_the_model(db):
    provider = FakeModel()

    async def fail(*args, **kwargs):
        raise AssertionError("fill-plan called the model")

    provider.models = fail
    provider.complete = fail
    provider.check_model = fail
    client = app_client(db, provider)
    token = pair(client)["token"]
    response = client.post("/api/extension/fill-plan", headers=headers(token), json={
        "page": PAGE, "job_description": "Anything",
        "fields": [{"field_id": "email", "label": "Email", "type": "email"}],
    })
    assert response.status_code == 200
    assert response.json()["fields"][0]["value"] is None
    assert provider.calls == []


def test_draft_errors_are_structured_and_prefer_installed_models(db):
    down = FakeModel()
    down.error = "down"
    client = app_client(db, down)
    token = pair(client)["token"]
    response = client.post("/api/extension/draft", headers=headers(token), json={
        "page": PAGE, "field": FIELD,
    })
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "ai_unavailable"
    assert "complete" not in str(down.calls)

    missing = FakeModel(names=[{"name": "llama3"}])
    client = app_client(db, missing)
    token = pair(client)["token"]
    response = client.post("/api/extension/draft", headers=headers(token), json={"page": PAGE, "field": FIELD})
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "ai_unavailable"
    assert missing.calls == ["models"]

    slow = FakeModel()
    slow.error = "timeout"
    client = app_client(db, slow)
    token = pair(client)["token"]
    response = client.post("/api/extension/draft", headers=headers(token), json={"page": PAGE, "field": FIELD})
    assert response.status_code == 504
    assert response.json()["error"]["code"] == "ai_timeout"

    clock = FakeModel()
    clock.error = "clock"
    client = app_client(db, clock)
    token = pair(client)["token"]
    response = client.post("/api/extension/draft", headers=headers(token), json={"page": PAGE, "field": FIELD})
    assert response.status_code == 504 and response.json()["error"]["code"] == "ai_timeout"

    empty = FakeModel()
    empty.error = "empty"
    client = app_client(db, empty)
    token = pair(client)["token"]
    response = client.post("/api/extension/draft", headers=headers(token), json={"page": PAGE, "field": FIELD})
    assert response.status_code == 503 and response.json()["error"]["code"] == "ai_unavailable"

    smaller = FakeModel(names=[{"name": "qwen3:4b"}], text="Four billion.")
    client = app_client(db, smaller)
    token = pair(client)["token"]
    response = client.post("/api/extension/draft", headers=headers(token), json={"page": PAGE, "field": {**FIELD, "max_length": None}})
    assert response.status_code == 200
    assert response.json() == {"text": "Four billion.", "model": "qwen3:4b"}
    status = client.get("/api/extension/status", headers=headers(token))
    assert status.json()["ai_available"] is True and status.json()["model"] == "qwen3:4b"

    listed = FakeModel(names=[{"name": "llama3"}])
    client = app_client(db, listed)
    token = pair(client)["token"]
    status = client.get("/api/extension/status", headers=headers(token))
    assert status.json()["ai_available"] is True and status.json()["model"] is None
    long_instruction = client.post("/api/extension/draft", headers=headers(token), json={
        "page": PAGE, "field": FIELD, "instruction": "i" * 2001,
    })
    assert long_instruction.status_code == 413
    history = client.post("/api/extension/draft", headers=headers(token), json={
        "page": PAGE, "field": FIELD, "history": [{"role": "user", "content": "a"} for _ in range(11)],
    })
    assert history.status_code == 413 and history.json()["error"]["field"] == "history"


def test_history_content_of_8000_is_accepted_and_8001_is_rejected(db):
    provider = FakeModel(text="Kept.")
    client = app_client(db, provider)
    token = pair(client)["token"]
    accepted = client.post("/api/extension/draft", headers=headers(token), json={
        "page": PAGE, "field": {**FIELD, "max_length": None},
        "history": [{"role": "user", "content": "a" * 8000}],
    })
    assert accepted.status_code == 200
    assert accepted.json()["text"] == "Kept."
    for length in (8001, 9000):
        too_long = client.post("/api/extension/draft", headers=headers(token), json={
            "page": PAGE, "field": FIELD, "history": [{"role": "user", "content": "a" * length}],
        })
        assert too_long.status_code == 413
        assert too_long.json()["error"]["field"] == "history"
        assert too_long.json()["error"]["code"] == "payload_too_large"


def test_direct_draft_reads_before_the_model_call(db):
    provider = FakeModel(text="Grounded.")
    result = asyncio.run(draft_answer(
        db, provider, page=PAGE, job_description="Local only.", field=FIELD, instruction=None, history=[],
    ))
    assert result == {"text": "Grounded."[:40], "model": "qwen3:8b"}
    writes = {"n": 0}
    real = db.write

    @contextmanager
    def counting():
        writes["n"] += 1
        with real() as conn:
            yield conn

    db.write = counting
    try:
        asyncio.run(draft_answer(
            db, provider, page=PAGE, job_description="", field=FIELD, instruction=None, history=[],
        ))
    finally:
        db.write = real
    assert writes["n"] == 0


def test_complete_reuses_the_ollama_client_and_drops_reasoning():
    provider = OllamaProvider()
    sent = []

    async def response(method, path, payload, **kwargs):
        sent.append((method, path, payload, kwargs))
        return {
            "done": True, "done_reason": "stop",
            "message": {"content": "  Drafted answer.  ", "thinking": "hidden reasoning"},
        }

    provider._json = response
    text = asyncio.run(provider.complete("qwen3:8b", [{"role": "user", "content": "Hi"}], max_tokens=100, timeout=90))
    assert text == "Drafted answer."
    method, path, payload, kwargs = sent[0]
    assert method == "POST" and path == "/api/chat"
    assert payload["think"] is False
    assert payload["model"] == "qwen3:8b"
    assert kwargs["timeout"] == 90
    assert "hidden reasoning" not in text


@pytest.mark.parametrize("completion", [
    pytest.param({}, id="missing-done"),
    pytest.param({"done": False}, id="unfinished"),
    pytest.param({"done": True, "done_reason": "length"}, id="token-limit"),
])
def test_draft_route_rejects_partial_ollama_completions(db, monkeypatch, completion):
    provider = OllamaProvider()

    async def response(method, path, payload=None, *, timeout=5):
        if (method, path) == ("GET", "/api/tags"):
            return {"models": [{"name": "qwen3:8b"}]}
        if (method, path) == ("POST", "/api/show"):
            return {"capabilities": ["tools"]}
        assert (method, path) == ("POST", "/api/chat")
        return {**completion, "message": {"content": "This appears to be a complete answer."}}

    monkeypatch.setattr(provider, "_json", response)
    client = app_client(db, provider)
    token = pair(client)["token"]
    result = client.post("/api/extension/draft", headers=headers(token), json={"page": PAGE, "field": FIELD})

    assert result.status_code == 502
    assert result.json() == {"error": {
        "code": "ai_incomplete",
        "message": "The local model did not finish the draft. Try a shorter instruction. Nothing was saved.",
    }}
