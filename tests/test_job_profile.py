"""Profile storage, saved answers, schema 27 upgrade, and restart."""

import json
import urllib.error
import urllib.request

import pytest

from backend.domain.profile import Profile, get_profile, save_profile
from backend.domain.saved_answers import create_answer
from backend.domain.tasks import create_task
from backend.domain.planning import create_placement
from backend.platform.paths import DATABASE_FILENAME
from backend.platform.secrets import secrets_dir, secrets_file
from backend.storage.db import Database, open_database
from backend.storage.migrations import Migration, MigrationError, current_version, load_migrations, migrate
from tests.conftest import Service, free_port

TEXT = (
    "full_name", "preferred_name", "first_name", "last_name", "pronouns", "email", "phone",
    "address_line", "city", "region", "postal_code", "country", "linkedin_url", "github_url",
    "portfolio_url", "work_authorization", "earliest_start_date", "resume_text",
)


def body(**overrides):
    payload = {name: "" for name in TEXT}
    payload.update({
        "revision": 0, "other_urls": [], "requires_sponsorship": None, "willing_to_relocate": None,
        "education": [], "experience": [], "skills": [],
    })
    payload.update(overrides)
    return payload


def sample(**overrides):
    payload = body(
        full_name="Ada Lovelace",
        preferred_name="Ada",
        email="ada@example.com",
        phone="510-555-0100",
        city="Berkeley",
        region="CA",
        country="United States",
        linkedin_url="https://www.linkedin.com/in/ada",
        work_authorization="US citizen",
        requires_sponsorship=False,
        willing_to_relocate=False,
        earliest_start_date="2026-06-01",
        other_urls=["https://ada.example"],
        education=[{
            "school": "University of California, Berkeley", "degree": "B.S.", "major": "Computer Science",
            "gpa": "3.85", "start_date": "2023-08-01", "end_date": "",
        }],
        experience=[{
            "company": "Bear Plans", "title": "Engineer", "location": "Berkeley",
            "start_date": "2024-01-01", "end_date": "", "summary": "Local planning.",
        }],
        skills=["Python", "C++"],
        resume_text="Ada Lovelace, engineer.",
    )
    payload.update(overrides)
    return payload


def test_empty_profile_is_revision_zero(client):
    profile = client.get("/api/profile").json()
    assert profile["revision"] == 0
    assert profile["updated_at"] is None
    assert profile["email"] == ""
    assert profile["requires_sponsorship"] is None
    assert profile["education"] == [] and profile["skills"] == []


def test_save_replaces_profile_and_bumps_revision(client, db):
    first = client.put("/api/profile", json=sample(updated_at="2000-01-01T00:00:00.000000Z"))
    assert first.status_code == 200
    saved = first.json()
    assert saved["revision"] == 1
    assert saved["updated_at"] != "2000-01-01T00:00:00.000000Z"
    assert saved["updated_at"].endswith("Z")
    assert saved["requires_sponsorship"] is False
    assert saved["willing_to_relocate"] is False
    assert saved["skills"] == ["Python", "C++"]
    assert saved["education"][0]["school"] == "University of California, Berkeley"
    again = client.put("/api/profile", json=sample(revision=1, email="ada.lovelace@example.com"))
    assert again.status_code == 200
    assert again.json()["revision"] == 2
    assert again.json()["email"] == "ada.lovelace@example.com"
    with db.read() as conn:
        assert conn.execute("SELECT COUNT(*) FROM applicant_profile").fetchone()[0] == 1
        assert conn.execute("SELECT requires_sponsorship FROM applicant_profile").fetchone()[0] == 0
    assert get_profile(db).email == "ada.lovelace@example.com"


def test_stale_revision_returns_the_current_profile_for_retry(client):
    assert client.put("/api/profile", json=sample()).status_code == 200
    stale = client.put("/api/profile", json=sample(revision=0, email="stale@example.com", phone="415-555-0199"))
    assert stale.status_code == 409
    error = stale.json()["error"]
    assert error["code"] == "revision_conflict"
    assert error["revision"] == 1
    assert error["profile"]["revision"] == 1
    assert error["profile"]["email"] == "ada@example.com"
    assert error["profile"]["phone"] == "510-555-0100"
    assert client.get("/api/profile").json() == error["profile"]
    retry = dict(error["profile"])
    retry["email"] = "stale@example.com"
    retry["phone"] = "415-555-0199"
    retry["revision"] = error["revision"]
    saved = client.put("/api/profile", json=retry)
    assert saved.status_code == 200
    assert saved.json()["revision"] == 2
    assert saved.json()["email"] == "stale@example.com"
    assert saved.json()["phone"] == "415-555-0199"
    assert saved.json()["full_name"] == "Ada Lovelace"


def test_conflict_before_first_save_returns_an_empty_profile(client):
    response = client.put("/api/profile", json=sample(revision=4, email="early@example.com"))
    assert response.status_code == 409
    error = response.json()["error"]
    assert error["revision"] == 0
    assert error["profile"]["revision"] == 0
    assert error["profile"]["email"] == ""
    assert error["profile"]["updated_at"] is None
    assert client.get("/api/profile").json()["revision"] == 0


def test_partial_and_invalid_profiles_are_rejected(client):
    missing = client.put("/api/profile", json={"revision": 0})
    assert missing.status_code == 422
    assert missing.json()["error"]["code"] == "invalid_input"
    extra = client.put("/api/profile", json=sample(nickname="Ada"))
    assert extra.status_code == 422
    bad_date = client.put("/api/profile", json=sample(earliest_start_date="2026-02-31"))
    assert bad_date.status_code == 422
    assert bad_date.json()["error"]["field"] == "earliest_start_date"
    negative = client.put("/api/profile", json=sample(revision=-1))
    assert negative.status_code == 422
    string_bool = client.put("/api/profile", json=sample(requires_sponsorship="false"))
    assert string_bool.status_code == 422
    long_name = client.put("/api/profile", json=sample(full_name="A" * 201))
    assert long_name.status_code == 422
    assert long_name.json()["error"]["code"] == "invalid_input"
    huge_resume = client.put("/api/profile", json=sample(resume_text="r" * 50_001))
    assert huge_resume.status_code == 413
    assert huge_resume.json()["error"] == {
        "code": "payload_too_large", "field": "resume_text",
        "message": "Keep resume text to 50000 characters or fewer.",
    }
    assert client.put("/api/profile", json=sample(resume_text="r" * 50_000)).status_code == 200
    too_many = sample()
    too_many["education"] = [{"school": "S", "degree": "", "major": "", "gpa": "", "start_date": "", "end_date": ""}] * 21
    assert client.put("/api/profile", json=too_many).status_code == 422
    assert client.get("/api/profile").json()["revision"] == 1


def test_oversized_request_is_rejected_before_parsing(client):
    response = client.put(
        "/api/profile", content=b'{"revision":0}' + b" " * 1_048_576,
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "payload_too_large"


def test_saved_answers_are_newest_first_and_limited(client):
    first = client.post("/api/answers", json={"question": "Why this company?", "answer": "Local tools."})
    assert first.status_code == 201
    second = client.post("/api/answers", json={"question": "Why this role?", "answer": "I like the work."})
    assert second.status_code == 201
    listed = client.get("/api/answers").json()["answers"]
    assert [item["question"] for item in listed] == ["Why this role?", "Why this company?"]
    edited = client.patch(f"/api/answers/{first.json()['id']}", json={"answer": "I want to build local tools."})
    assert edited.status_code == 200
    assert edited.json()["question"] == "Why this company?"
    assert client.get("/api/answers").json()["answers"][0]["id"] == first.json()["id"]
    assert client.patch(f"/api/answers/{first.json()['id']}", json={}).status_code == 422
    missing = client.patch("/api/answers/missing", json={"answer": "No."})
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "answer_not_found"
    blank = client.post("/api/answers", json={"question": "   ", "answer": "Yes."})
    assert blank.status_code == 422
    long_question = client.post("/api/answers", json={"question": "q" * 1001, "answer": "Yes."})
    assert long_question.status_code == 413
    assert long_question.json()["error"]["field"] == "question"
    assert client.post("/api/answers", json={"question": "q" * 1000, "answer": "a" * 10_000}).status_code == 201
    assert client.post("/api/answers", json={"question": "q", "answer": "a" * 10_001}).status_code == 413
    extra = client.post("/api/answers", json={"question": "Q", "answer": "A", "tag": "x"})
    assert extra.status_code == 422
    removed = client.delete(f"/api/answers/{second.json()['id']}")
    assert removed.status_code == 204
    assert removed.content == b""
    assert client.delete("/api/answers/missing").status_code == 404
    remaining = client.get("/api/answers").json()["answers"]
    assert second.json()["id"] not in [item["id"] for item in remaining]


def test_profile_save_does_not_change_tasks(client, db):
    task = create_task(db, "Keep me")
    placement = create_placement(db, task.id, "2026-12-07")
    with db.read() as conn:
        before_tasks = [tuple(row) for row in conn.execute("SELECT * FROM tasks ORDER BY id")]
        before_plans = [tuple(row) for row in conn.execute("SELECT * FROM planned_items ORDER BY id")]
    assert client.put("/api/profile", json=sample()).status_code == 200
    create_answer(db, "Why this company?", "Because.")
    with db.read() as conn:
        assert [tuple(row) for row in conn.execute("SELECT * FROM tasks ORDER BY id")] == before_tasks
        assert [tuple(row) for row in conn.execute("SELECT * FROM planned_items ORDER BY id")] == before_plans
    assert placement.task_id == task.id


def test_schema_26_upgrade_preserves_rows_and_retries(tmp_path):
    db = Database(tmp_path / "upgrade.sqlite")
    migrations = load_migrations()
    assert migrations[26].version == 27
    migrate(db, migrations[:26])
    assert current_version(db) == 26
    task = create_task(db, "Already planned")
    create_placement(db, task.id, "2026-12-07")
    with db.read() as conn:
        before_tasks = [tuple(row) for row in conn.execute("SELECT * FROM tasks ORDER BY id")]
        before_plans = [tuple(row) for row in conn.execute("SELECT * FROM planned_items ORDER BY id")]
        assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    broken = Migration(27, migrations[26].name, migrations[26].sql + "\nINSERT INTO missing_table VALUES (1);")
    with pytest.raises(MigrationError, match="rolled back"):
        migrate(db, [*migrations[:26], broken])
    assert current_version(db) == 26
    with db.read() as conn:
        assert [tuple(row) for row in conn.execute("SELECT * FROM tasks ORDER BY id")] == before_tasks
        assert not conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'applicant_profile'").fetchone()
        assert not conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'saved_answers'").fetchone()
        assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    migrate(db, migrations[:27])
    assert current_version(db) == 27
    reopened = open_database(db.path)
    assert current_version(reopened) == len(migrations)
    with reopened.read() as conn:
        assert [tuple(row) for row in conn.execute("SELECT * FROM tasks ORDER BY id")] == before_tasks
        assert [tuple(row) for row in conn.execute("SELECT * FROM planned_items ORDER BY id")] == before_plans
        assert conn.execute("SELECT COUNT(*) FROM applicant_profile").fetchone()[0] == 0
    saved = save_profile(reopened, Profile(**sample()))
    assert saved.revision == 1
    assert get_profile(open_database(db.path)).email == "ada@example.com"
    with reopened.read() as conn:
        assert [tuple(row) for row in conn.execute("SELECT * FROM tasks ORDER BY id")] == before_tasks


def _http(method, url, body=None, headers=None):
    data = None if body is None else json.dumps(body).encode()
    request_headers = {"Content-Type": "application/json"}
    if headers:
        request_headers.update(headers)
    request = urllib.request.Request(url, data=data, method=method, headers=request_headers)
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            raw = response.read()
            return response.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as exc:
        raw = exc.read()
        return exc.code, json.loads(raw) if raw else None


def test_profile_and_pairing_survive_restart_outside_the_database(tmp_path):
    data_dir = tmp_path / "service-data"
    service = Service(data_dir, free_port()).start()
    try:
        status, saved = _http("PUT", service.url + "/api/profile", sample())
        assert status == 200 and saved["revision"] == 1
        status, task = _http("POST", service.url + "/api/tasks", {"title": "Stay"})
        assert status == 201
        status, paired = _http("POST", service.url + "/api/extension/pairing")
        assert status == 200
        token = paired["token"]
        assert token not in json.dumps({key: value for key, value in paired.items() if key != "token"})
        extension = {"Origin": "chrome-extension://testid", "X-BearPlans-Token": token}
        status, profile = _http("GET", service.url + "/api/extension/profile", headers=extension)
        assert status == 200 and profile["email"] == "ada@example.com"
        assert token not in json.dumps(profile)
        assert service.stop() == 0
        database = (data_dir / DATABASE_FILENAME).read_bytes()
        assert token.encode() not in database
        assert token not in service.output
        secrets = secrets_file().read_text(encoding="utf-8")
        status_text = (secrets_dir() / "status.json").read_text(encoding="utf-8")
        assert token in secrets
        assert token not in status_text
        assert paired["token_hint"] == token[-4:]
        service = Service(data_dir, service.port).start()
        status, profile = _http("GET", service.url + "/api/profile")
        assert status == 200 and profile["email"] == "ada@example.com" and profile["revision"] == 1
        status, tasks = _http("GET", service.url + "/api/tasks")
        assert tasks["tasks"][0]["id"] == task["id"]
        status, seen = _http("GET", service.url + "/api/extension/status", headers=extension)
        assert status == 200 and seen["ok"] is True and seen["app"] == "BearPlans"
        assert token not in json.dumps(seen)
        status, _ = _http("GET", service.url + "/api/extension/profile", headers={
            "Origin": "chrome-extension://testid", "X-BearPlans-Token": "wrong-token",
        })
        assert status == 401
    finally:
        service.kill()
