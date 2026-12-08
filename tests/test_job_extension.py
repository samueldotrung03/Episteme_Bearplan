"""Extension pairing, origin checks, and the extension routes."""

import re

from backend.domain.extension_pairing import (
    EXTENSION_PATHS, PAIRING_PATH, clear_token, issue_token, token_matches,
)
from backend.platform.secrets import secrets_dir, secrets_file, write_secret
from tests.test_job_profile import body, sample

EXTENSION = "chrome-extension://testid"
WEB = "https://boards.greenhouse.io"


def pair(client):
    response = client.post("/api/extension/pairing")
    assert response.status_code == 200
    payload = response.json()
    assert len(payload["token"]) >= 32
    assert payload["token_hint"] == payload["token"][-4:]
    assert payload["paired_at"].endswith("Z")
    return payload


def headers(token, origin=EXTENSION):
    return {"Origin": origin, "X-BearPlans-Token": token}


def assert_no_cors(response):
    assert not any(key.lower().startswith("access-control-") for key in response.headers)


def test_pairing_is_page_only_and_rotates(client, db):
    assert client.get("/api/extension/pairing").json() == {
        "paired": False, "token_hint": None, "paired_at": None,
    }
    issued = pair(client)
    view = client.get("/api/extension/pairing").json()
    assert view == {"paired": True, "token_hint": issued["token_hint"], "paired_at": issued["paired_at"]}
    assert issued["token"] not in client.get("/api/extension/pairing").text
    rotated = pair(client)
    assert rotated["token"] != issued["token"]
    assert token_matches(rotated["token"]) is True
    assert token_matches(issued["token"]) is False
    secrets = secrets_file().read_text(encoding="utf-8")
    status_text = (secrets_dir() / "status.json").read_text(encoding="utf-8")
    assert rotated["token"] in secrets
    assert issued["token"] not in secrets
    assert issued["token"] not in status_text and rotated["token"] not in status_text
    removed = client.delete("/api/extension/pairing")
    assert removed.status_code == 204 and removed.content == b""
    assert token_matches(rotated["token"]) is False
    assert client.get("/api/extension/pairing").json()["paired"] is False
    for method in ("GET", "POST", "DELETE"):
        response = client.request(method, "/api/extension/pairing", headers={"Origin": EXTENSION})
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "cross_origin"
        assert_no_cors(response)
        cross = client.request(method, "/api/extension/pairing", headers={"Origin": WEB})
        assert cross.status_code == 403 and cross.json()["error"]["code"] == "cross_origin"
    assert client.get("/api/extension/pairing").json()["paired"] is False
    database = db.path.read_bytes()
    assert issued["token"].encode() not in database
    assert rotated["token"].encode() not in database


def test_short_stored_token_never_matches(client):
    write_secret("extension_pairing_token", "too-short")
    assert token_matches("too-short") is False
    assert token_matches("x" * 40) is False
    clear_token()
    issued = issue_token()
    assert token_matches(issued["token"]) is True
    assert token_matches("") is False
    clear_token()


def test_extension_routes_require_extension_origin_and_token(client):
    issued = pair(client)
    token = issued["token"]
    ok = client.get("/api/extension/status", headers=headers(token))
    assert ok.status_code == 200
    assert ok.json()["ok"] is True and ok.json()["app"] == "BearPlans"
    assert "profile_filled" in ok.json() and isinstance(ok.json()["ai_available"], bool)
    assert token not in ok.text
    assert_no_cors(ok)
    missing = client.get("/api/extension/profile", headers={"Origin": EXTENSION})
    assert missing.status_code == 401
    assert missing.json()["error"]["code"] == "extension_unpaired"
    assert_no_cors(missing)
    wrong = client.get("/api/extension/profile", headers=headers("not-the-token"))
    assert wrong.status_code == 401
    webpage = client.get("/api/extension/profile", headers=headers(token, WEB))
    assert webpage.status_code == 403
    assert webpage.json()["error"]["code"] == "cross_origin"
    assert_no_cors(webpage)
    no_origin = client.get("/api/extension/profile", headers={"X-BearPlans-Token": token})
    assert no_origin.status_code == 200
    assert no_origin.json()["revision"] == 0
    assert_no_cors(no_origin)
    hostile = client.get("/api/extension/status", headers={
        "Host": "evil.example", "Origin": EXTENSION, "X-BearPlans-Token": token,
    })
    assert hostile.status_code == 400
    assert hostile.json()["error"]["code"] == "invalid_host"
    assert_no_cors(hostile)


def test_options_and_other_responses_grant_no_cors(client):
    issued = pair(client)
    probes = [
        client.options("/api/tasks", headers={"Origin": WEB, "Access-Control-Request-Method": "POST"}),
        client.options("/api/extension/status", headers={"Origin": EXTENSION, "Access-Control-Request-Method": "GET"}),
        client.options("/api/extension/pairing", headers={"Origin": WEB, "Access-Control-Request-Method": "POST"}),
        client.get("/api/profile", headers={"Origin": WEB}),
        client.post("/api/extension/fill-plan", headers=headers(issued["token"]), json={
            "page": {"url": "https://boards.greenhouse.io/example", "title": "Role", "host": "boards.greenhouse.io", "site": "greenhouse"},
            "job_description": "", "fields": [],
        }),
    ]
    for response in probes:
        assert_no_cors(response)


def test_other_mutation_routes_still_reject_extension_origins(client):
    issued = pair(client)
    extension_headers = headers(issued["token"])
    seen = []
    spec = client.get("/api/openapi.json").json()
    for path, operations in spec["paths"].items():
        if path in EXTENSION_PATHS or path == PAIRING_PATH:
            continue
        for method in operations:
            if method in {"get", "head", "options"}:
                continue
            concrete = re.sub(r"\{[^}]+\}", "missing", path)
            response = client.request(method.upper(), concrete, headers=extension_headers, json={})
            assert response.status_code == 403, (method, concrete, response.status_code, response.text)
            assert response.json()["error"]["code"] == "cross_origin"
            assert_no_cors(response)
            seen.append((method.upper(), concrete))
    assert ("POST", "/api/tasks") in seen
    assert ("PUT", "/api/profile") in seen
    assert ("DELETE", "/api/answers/missing") in seen
    assert client.get("/api/tasks").json()["tasks"] == []


def test_extension_can_read_profile_plan_and_save_an_answer(client):
    assert client.put("/api/profile", json=sample()).status_code == 200
    client.post("/api/answers", json={"question": "Why this company?", "answer": "I want to build local tools."})
    token = pair(client)["token"]
    profile = client.get("/api/extension/profile", headers=headers(token))
    assert profile.status_code == 200
    assert profile.json()["email"] == "ada@example.com"
    assert token not in profile.text
    page = {
        "url": "https://boards.greenhouse.io/bear/jobs/1", "title": "Engineer",
        "host": "boards.greenhouse.io", "site": "greenhouse",
    }
    fields = [
        {"field_id": "first", "label": "First Name", "type": "text", "required": True},
        {"field_id": "last", "label": "Legal last name", "type": "text", "required": True},
        {"field_id": "email", "label": "Email", "type": "email", "required": True},
        {"field_id": "linkedin", "label": "LinkedIn Profile", "type": "url", "required": False},
        {"field_id": "site", "label": "Website", "type": "url", "required": False},
        {"field_id": "auth", "label": "Are you legally authorized to work in the United States?",
         "type": "select", "required": True, "options": ["Yes", "No"]},
        {"field_id": "sponsor", "label": "Will you now or in the future require sponsorship for employment visa status?",
         "type": "radio", "required": True, "options": ["Yes", "No"]},
        {"field_id": "school", "label": "School", "type": "text", "required": True},
        {"field_id": "degree", "label": "Degree", "type": "select", "required": True,
         "options": ["Bachelor's", "Bachelor of Science", "Master's"]},
        {"field_id": "major", "label": "Discipline", "type": "text", "required": False},
        {"field_id": "gpa", "label": "GPA", "type": "text", "required": False},
        {"field_id": "grad", "label": "Graduation date", "type": "date", "required": False},
        {"field_id": "company", "label": "Current company", "type": "text", "required": False},
        {"field_id": "gender", "label": "Gender", "type": "select", "required": False, "options": ["Female", "Male"]},
        {"field_id": "resume", "label": "Resume", "type": "file", "required": True},
        {"field_id": "why", "label": "Why this company?", "type": "textarea", "required": False},
        {"field_id": "cover", "label": "Cover letter", "type": "textarea", "required": False},
    ]
    plan = client.post("/api/extension/fill-plan", headers=headers(token), json={
        "page": page, "job_description": "Build local software.", "fields": fields,
    })
    assert plan.status_code == 200
    by_id = {item["field_id"]: item for item in plan.json()["fields"]}
    assert by_id["first"]["value"] == "Ada" and by_id["last"]["value"] == "Lovelace"
    assert by_id["email"]["value"] == "ada@example.com" and by_id["email"]["source"] == "profile"
    assert by_id["linkedin"]["source"] == "profile"
    assert by_id["site"]["matched_key"] == "other_urls"
    assert by_id["auth"]["value"] == "Yes" and by_id["sponsor"]["value"] == "No"
    assert by_id["school"]["value"] == "University of California, Berkeley"
    assert by_id["degree"]["value"] == "Bachelor of Science"
    assert by_id["major"]["value"] == "Computer Science"
    assert by_id["gpa"]["value"] == "3.85"
    assert by_id["grad"]["note"] == "Not in your profile"
    assert by_id["company"]["value"] == "Bear Plans"
    assert by_id["gender"]["note"] == "Answer yourself" and by_id["gender"]["value"] is None
    assert by_id["resume"]["note"] == "Attach manually"
    assert by_id["why"]["source"] == "saved_answer" and by_id["why"]["value"] == "I want to build local tools."
    assert by_id["cover"]["needs_ai"] is True
    saved = client.post("/api/extension/answers", headers=headers(token), json={
        "question": "Cover letter", "answer": "I build local software.",
    })
    assert saved.status_code == 201
    assert saved.json()["question"] == "Cover letter"
    listed = client.get("/api/answers").json()["answers"]
    assert listed[0]["id"] == saved.json()["id"]
    too_many = client.post("/api/extension/fill-plan", headers=headers(token), json={
        "page": page, "job_description": "x" * 20_001,
        "fields": [{"field_id": "a", "label": "Email", "type": "text"}],
    })
    assert too_many.status_code == 413
    assert too_many.json()["error"]["field"] == "job_description"
    wide = client.post("/api/extension/fill-plan", headers=headers(token), json={
        "page": page, "job_description": "",
        "fields": [{"field_id": str(i), "label": "Note", "type": "text"} for i in range(201)],
    })
    assert wide.status_code == 422
    assert wide.json()["error"]["code"] == "invalid_input"
    assert wide.json()["error"]["field"] == "fields"
    extra = client.post("/api/extension/fill-plan", headers=headers(token), json={
        "page": page, "job_description": "", "fields": [], "extra": True,
    })
    assert extra.status_code == 422
    assert client.get("/api/profile").json()["email"] == "ada@example.com"


def test_profile_edits_do_not_nudge_google(client):
    calls = []
    client.app.state.google_sync.nudge = lambda: calls.append("nudge")
    assert client.put("/api/profile", json=body(email="ada@example.com")).status_code == 200
    assert client.post("/api/answers", json={"question": "Q", "answer": "A"}).status_code == 201
    token = pair(client)["token"]
    assert client.post("/api/extension/answers", headers=headers(token), json={"question": "R", "answer": "B"}).status_code == 201
    assert calls == []
    assert client.post("/api/tasks", json={"title": "Still nudges"}).status_code == 201
    assert calls == ["nudge"]


def _page():
    return {
        "url": "https://boards.greenhouse.io/bear/jobs/1", "title": "Engineer",
        "host": "boards.greenhouse.io", "site": "greenhouse",
    }


def _field(**overrides):
    field = {
        "field_id": "note", "label": "Note", "type": "text", "required": False,
        "options": [], "name": "", "autocomplete": "", "placeholder": "",
    }
    field.update(overrides)
    return field


def test_extension_accepts_extension_or_missing_origin_and_rejects_web(client):
    token = pair(client)["token"]
    extension = client.get("/api/extension/profile", headers=headers(token))
    assert extension.status_code == 200
    missing = client.get("/api/extension/profile", headers={"X-BearPlans-Token": token})
    assert missing.status_code == 200 and missing.json()["email"] == ""
    blank = client.get("/api/extension/profile", headers={"Origin": "   ", "X-BearPlans-Token": token})
    assert blank.status_code == 200
    planned = client.post("/api/extension/fill-plan", headers={"X-BearPlans-Token": token}, json={
        "page": _page(), "fields": [_field()],
    })
    assert planned.status_code == 200 and planned.json()["fields"][0]["field_id"] == "note"
    saved = client.post("/api/extension/answers", headers={"X-BearPlans-Token": token}, json={
        "question": "A question", "answer": "A saved answer",
    })
    assert saved.status_code == 201
    for origin in ("https://boards.greenhouse.io", "http://127.0.0.1:8765", "http://evil.example", "null"):
        for path in sorted(EXTENSION_PATHS):
            method = "GET" if path.endswith(("status", "profile")) else "POST"
            denied = client.request(method, path, headers=headers(token, origin), json={})
            assert denied.status_code == 403, (origin, method, path, denied.status_code)
            assert denied.json()["error"]["code"] == "cross_origin"
            assert_no_cors(denied)
    web_bad_token = client.get(
        "/api/extension/profile", headers=headers("not-the-token", "https://boards.greenhouse.io"),
    )
    assert web_bad_token.status_code == 403
    no_token = client.get("/api/extension/profile")
    assert no_token.status_code == 401 and no_token.json()["error"]["code"] == "extension_unpaired"
    wrong = client.post("/api/extension/fill-plan", headers={"X-BearPlans-Token": "not-the-token"}, json={})
    assert wrong.status_code == 401
    assert client.get("/api/extension/pairing").status_code == 200
    same_page = client.get("/api/extension/pairing", headers={"Origin": "http://127.0.0.1:8765"})
    assert same_page.status_code == 200
    for origin in (EXTENSION, "https://boards.greenhouse.io"):
        pairing = client.get("/api/extension/pairing", headers={"Origin": origin})
        assert pairing.status_code == 403 and pairing.json()["error"]["code"] == "cross_origin"


def test_extension_field_limits_match_the_client(client):
    token = pair(client)["token"]
    page = _page()

    def post(fields):
        return client.post("/api/extension/fill-plan", headers=headers(token), json={
            "page": page, "job_description": "", "fields": fields,
        })

    accepted = post([_field(
        label="L" * 1000, type="select",
        options=["o" * 500] + [f"opt-{index}" for index in range(79)],
    )])
    assert accepted.status_code == 200
    assert accepted.json()["fields"][0]["value"] is None
    many = post([_field(field_id=str(index)) for index in range(200)])
    assert many.status_code == 200 and len(many.json()["fields"]) == 200
    omitted = post([{"field_id": "plain", "label": "Note", "type": "text", "options": []}])
    assert omitted.status_code == 200

    def rejected(fields, field_name):
        response = post(fields)
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "invalid_input"
        assert response.json()["error"]["field"] == field_name

    rejected([_field(label="L" * 1001)], "label")
    rejected([_field(type="select", options=["x"] * 81)], "options")
    rejected([_field(type="select", options=["o" * 501])], "options")
    rejected([_field(field_id=str(index)) for index in range(201)], "fields")
    null_name = post([_field(name=None)])
    assert null_name.status_code == 422
    assert null_name.json()["error"]["field"] == "fields.0.name"
