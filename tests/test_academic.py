"""Course evidence, reviewed facts and practice, with synthetic data only."""

from concurrent.futures import ThreadPoolExecutor
import sqlite3
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest

from backend.app import create_app
from backend.domain import academic
from backend.domain.academic import AcademicConflict, AcademicNotFound
from backend.domain.errors import InvalidInput, PayloadTooLarge
from backend.routes.academic import router
from backend.storage.db import open_database
from backend.storage.migrations import Migration, MigrationError, load_migrations, migrate

API = "/api/academic"


def op():
    return str(uuid4())


def rows(db, *, academic_tables=True):
    """Every saved row, or only the rows this module must never touch."""
    with db.read() as conn:
        names = [row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")]
        return {name: [tuple(row) for row in conn.execute(f'SELECT * FROM "{name}"')]
                for name in names if academic_tables or not name.startswith("academic_")}


@pytest.fixture
def client(db):
    app = create_app(db)
    if not any(getattr(route, "path", "").startswith(API) for route in app.routes):
        app.include_router(router)
    return TestClient(app, base_url="http://127.0.0.1:8765")


@pytest.fixture
def course(db):
    return academic.create_course(db, "Synthetic 101", op())["id"]


@pytest.fixture
def source(db, course):
    pages = [{"page": 1, "text": "Midterm on 2027-03-10, 40%."}, {"page": 2, "text": "smudge", "readable": False},
             {"page": 3, "text": "  "}]
    return academic.add_source(db, course, "syllabus.pdf", "v1", pages, op())["id"]


def propose(db, course, source, key="midterm", kind="assessment", page=1, **value):
    if kind == "assessment":
        value = {"title": key, **value}
    fact = {"fact_key": key, "kind": kind, "value": value, "source_refs": [{"source_id": source, "page": page}]}
    return academic.propose_fact(db, course, fact, op())["id"]


def accept(db, course, proposal, replaces=None, decision="accepted"):
    revision = academic.course_view(db, course)["revision"]
    return academic.review_fact(db, course, proposal, revision, decision, op(), replaces)


def saved(db, course, source, key, kind="assessment", **value):
    proposal = propose(db, course, source, key, kind, **value)
    accept(db, course, proposal)
    return proposal


def policy(db, course, source, **changes):
    return saved(db, course, source, "policy", "grading", **{
        "curve": "none", "exceptions": "none", "cutoffs": {"A": 90, "B": 80}, **changes})


def needs(db, day="2027-01-01"):
    with db.read() as conn:
        return academic.academic_needs(conn, day)


def test_api_journey_from_syllabus_to_reviewed_fact_and_practice(client, db):
    before = rows(db, academic_tables=False)
    created = client.post(f"{API}/courses", json={"name": " Synthetic 101 ", "operation_id": op()})
    assert created.status_code == 201 and created.headers["cache-control"] == "no-store"
    course = f"{API}/courses/{created.json()['id']}"
    assert [item["name"] for item in client.get(f"{API}/courses").json()["courses"]] == ["Synthetic 101"]

    source = client.post(f"{course}/sources", json={
        "reference": "syllabus.pdf", "version": "v1", "operation_id": op(),
        "pages": [{"page": 1, "text": "Midterm 2027-03-10"}]}).json()
    assert source["pages"] == [{"page": 1, "readable": True}]
    assert client.get(f"{course}/sources/{source['id']}/pages/1").json()["text"] == "Midterm 2027-03-10"
    refs = [{"source_id": source["id"], "page": 1}]

    proposal = client.post(f"{course}/proposals", json={
        "fact_key": "midterm", "kind": "assessment", "value": {"title": "Midterm", "deadline": "2027-03-10", "prep_minutes": 300},
        "source_refs": refs, "operation_id": op()})
    assert proposal.status_code == 201
    assert client.get(course).json()["facts"] == []
    assert client.get(f"{API}/preparation", params={"day": "2027-01-01"}).json() == {"needs": []}
    review = client.post(f"{course}/proposals/{proposal.json()['id']}/review", json={
        "decision": "accepted", "expected_revision": 1, "operation_id": op()})
    assert review.status_code == 200 and review.json()["course_revision"] == 2
    fact, = client.get(course).json()["facts"]
    assert fact["source_refs"] == [{**refs[0], "readable": True}]
    need, = client.get(f"{API}/preparation", params={"day": "2027-01-01"}).json()["needs"]
    assert need["estimated_minutes"] == 300 and need["scheduled"] is False
    scenario = client.post(f"{course}/grade-scenario", json={"scores": {"midterm": 90}}).json()
    assert scenario["percentage"] is None and scenario["unknown"]

    question = client.post(f"{course}/questions", json={
        "topic": "Limits", "prompt": "Why?", "answer": "SECRET", "source_refs": refs, "operation_id": op()})
    assert question.status_code == 201 and "SECRET" not in question.text
    path = f"{API}/questions/{question.json()['id']}"
    attempt = {"response": "Because", "correct": False, "expected_revision": 1, "operation_id": op()}
    assert client.post(f"{path}/attempts", json=attempt).json()["error"]["code"] == "academic_conflict"
    assert client.post(f"{path}/review", json={"decision": "accepted", "expected_revision": 1, "operation_id": op()}).status_code == 200
    attempt["expected_revision"] = 2
    assert client.post(f"{path}/attempts", json=attempt).status_code == 201
    practice = client.get(f"{course}/practice")
    assert "SECRET" not in practice.text and len(practice.json()["attempts"]) == 1
    assert client.get(f"{path}/answer").json()["answer"] == "SECRET"
    assert rows(db, academic_tables=False) == before


def test_api_errors_are_strict_and_change_nothing(client, db, course, source):
    before = rows(db)
    body = {"name": "X", "operation_id": op()}
    fact = {"fact_key": "k", "kind": "reading", "value": {"title": "Ch. 1"},
            "source_refs": [{"source_id": source, "page": 1}], "operation_id": op()}
    path = f"{API}/courses/{course}"
    for url, bad in [
        (f"{API}/courses", {**body, "extra": 1}), (f"{API}/courses", {**body, "name": 7}),
        (f"{API}/courses", {**body, "name": "  "}), (f"{API}/courses", {**body, "operation_id": "x" * 36}),
        (f"{path}/proposals", {**fact, "extra": 1}), (f"{path}/proposals", {**fact, "source_refs": []}),
        (f"{path}/proposals", {**fact, "value": {"title": "Ch. 1", "command": "run"}}),
        (f"{path}/proposals", {**fact, "value": {"title": "Ch. 1", "date": "2027-02-30"}}),
        (f"{path}/proposals", {**fact, "source_refs": [{"source_id": source, "page": 9}]}),
        (f"{path}/grade-scenario", {"scores": {"nothing": 90}}),
    ]:
        response = client.post(url, json=bad)
        assert response.status_code == 422, bad
        assert response.json()["error"]["code"] == "invalid_input"
    for url in (f"{API}/courses/none", f"{path}/sources/{source}/pages/9", f"{API}/questions/none/answer",
                f"{API}/preparation?course_id=none"):
        missing = client.get(url)
        assert missing.status_code == 404 and missing.json()["error"]["code"] == "not_found"
    assert client.get(f"{API}/preparation?day=soon").status_code == 422
    assert rows(db) == before


def test_api_conflict_shape_for_key_reuse_and_stale_revision(client, db, course, source):
    key = op()
    assert client.post(f"{API}/courses", json={"name": "One", "operation_id": key}).status_code == 201
    proposal = propose(db, course, source)
    before = rows(db)
    reused = client.post(f"{API}/courses", json={"name": "Two", "operation_id": key})
    stale = client.post(f"{API}/courses/{course}/proposals/{proposal}/review", json={
        "decision": "accepted", "expected_revision": 7, "operation_id": op()})
    for response, field in ((reused, "operation_id"), (stale, "expected_revision")):
        assert response.status_code == 409
        assert set(response.json()["error"]) == {"code", "field", "message"}
        assert (response.json()["error"]["code"], response.json()["error"]["field"]) == ("academic_conflict", field)
    assert rows(db) == before


def test_unreadable_pages_stay_flagged_and_cannot_support_a_fact(db, course, source):
    for page in (2, 3):  # marked unreadable, and blank although marked readable
        proposal = propose(db, course, source, f"exam-{page}", page=page)
        view = academic.course_view(db, course)
        assert next(p for p in view["proposals"] if p["id"] == proposal)["source_refs"][0]["readable"] is False
        before = rows(db)
        with pytest.raises(InvalidInput, match="unreadable"):
            accept(db, course, proposal)
        with pytest.raises(InvalidInput, match="unreadable"):
            academic.propose_question(db, course, "T", "P", "A", [{"source_id": source, "page": page}], op())
        assert rows(db) == before
    assert academic.source_page(db, course, source, 2)["readable"] is False


def test_references_must_belong_to_the_same_course(db, course, source):
    other = academic.create_course(db, "Other", op())["id"]
    with pytest.raises(InvalidInput, match="supplied page"):
        propose(db, other, source)
    with pytest.raises(AcademicNotFound):
        academic.source_page(db, other, source, 1)
    with pytest.raises(AcademicNotFound):
        accept(db, other, propose(db, course, source))


def test_contradictory_date_waits_and_replacement_is_explicit_and_reversible(db, course, source):
    first = saved(db, course, source, "midterm", deadline="2027-03-10")
    second = propose(db, course, source, "midterm", deadline="2027-03-17")
    view = academic.course_view(db, course)
    assert [p["conflict"] for p in view["proposals"]] == [True, True]
    assert view["facts"][0]["value"]["deadline"] == "2027-03-10"
    assert (needs(db)[0]["deadline"], needs(db)[0]["deadline_disputed"]) == ("2027-03-10", True)
    before = rows(db)
    for wrong in (None, second):
        with pytest.raises(AcademicConflict) as caught:
            accept(db, course, second, replaces=wrong)
        assert caught.value.field == "replaces_proposal_id"
    assert rows(db) == before

    accept(db, course, second, replaces=first)
    assert (needs(db)[0]["deadline"], needs(db)[0]["deadline_disputed"]) == ("2027-03-17", False)
    assert not any(p["conflict"] for p in academic.course_view(db, course)["proposals"])
    accept(db, course, first, replaces=second)
    assert needs(db)[0]["deadline"] == "2027-03-10"
    with pytest.raises(AcademicConflict, match="already reviewed"):
        accept(db, course, first, replaces=first)


def test_contradictory_pending_dates_are_flagged_before_any_fact_exists(db, course, source):
    propose(db, course, source, "final", deadline="2027-05-10")
    later = propose(db, course, source, "final", deadline="2027-05-12")
    propose(db, course, source, "paper", deadline="2027-04-01")
    assert [p["conflict"] for p in academic.course_view(db, course)["proposals"]] == [True, True, False]
    accept(db, course, later, decision="dismissed")
    view = academic.course_view(db, course)
    assert view["facts"] == [] and not any(p["conflict"] for p in view["proposals"])


def test_reimport_is_idempotent_and_changed_pages_need_a_new_version(db, course, source):
    pages = [{"page": 3, "text": "  "}, {"page": 1, "text": "Midterm on 2027-03-10, 40%."},
             {"page": 2, "text": "smudge", "readable": False}]
    assert academic.add_source(db, course, "syllabus.pdf", "v1", pages, op())["id"] == source
    first = propose(db, course, source, weight=40)
    assert propose(db, course, source, weight=40.0) == first
    accept(db, course, first, decision="dismissed")
    assert propose(db, course, source, weight=40) == first
    view = academic.course_view(db, course)
    assert len(view["sources"]) == len(view["proposals"]) == 1 and view["proposals"][0]["status"] == "dismissed"
    before = rows(db)
    with pytest.raises(AcademicConflict, match="new version"):
        academic.add_source(db, course, "syllabus.pdf", "v1", pages[:2], op())
    assert rows(db) == before
    assert academic.add_source(db, course, "syllabus.pdf", "v2", pages[:2], op())["id"] != source


def test_replay_returns_the_receipt_before_state_or_date_checks(db, course, source):
    proposal, key = propose(db, course, source), op()
    receipt = academic.review_fact(db, course, proposal, 1, "accepted", key)
    saved(db, course, source, "final")  # the course has moved on
    before = rows(db)
    assert academic.review_fact(open_database(db.path), course, proposal, 1, "accepted", key) == receipt
    for args in ((proposal, 1, "dismissed"), (proposal, 2, "accepted")):
        with pytest.raises(AcademicConflict) as caught:
            academic.review_fact(db, course, *args, key)
        assert caught.value.field == "operation_id"
    fact = {"fact_key": "x", "kind": "assessment", "value": {"title": "X", "deadline": "not a date"},
            "source_refs": [{"source_id": source, "page": 1}]}
    with pytest.raises(AcademicConflict):  # a used key wins over the invalid date
        academic.propose_fact(db, course, fact, key)
    with pytest.raises(InvalidInput, match="YYYY-MM-DD"):
        academic.propose_fact(db, course, fact, op())
    assert rows(db) == before


def test_concurrent_retry_records_one_attempt(db, course, source):
    question = academic.propose_question(db, course, "T", "P", "A", [{"source_id": source, "page": 1}], op())["id"]
    academic.review_question(db, question, 1, "accepted", op())
    key = op()
    with ThreadPoolExecutor(4) as pool:
        results = list(pool.map(lambda _: academic.record_attempt(db, question, 2, "R", False, "", key), range(4)))
    assert all(result == results[0] for result in results)
    assert len(academic.practice_history(db, course)["attempts"]) == 1


def test_failure_after_the_change_rolls_back_fact_status_revision_and_receipt(db, course, source):
    proposal, key = propose(db, course, source), op()
    with db.write() as conn:
        conn.execute("CREATE TRIGGER break_academic BEFORE INSERT ON academic_operations "
                     "BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END")
    before = rows(db)
    with pytest.raises(sqlite3.IntegrityError, match="synthetic failure"):
        academic.review_fact(db, course, proposal, 1, "accepted", key)
    assert rows(db) == before
    with db.write() as conn:
        conn.execute("DROP TRIGGER break_academic")
    assert academic.review_fact(db, course, proposal, 1, "accepted", key)["course_revision"] == 2


def test_scenario_is_exact_and_never_official(db, course, source):
    policy(db, course, source)
    saved(db, course, source, "midterm", weight=40)
    saved(db, course, source, "final", weight=60)
    result = academic.grade_scenario(db, course, {"midterm": 85, "final": 95})
    assert (result["percentage"], result["grade"], result["unknown"]) == (91.0, "A", [])
    assert result["scenario"] is True and result["official"] is False and "not an official grade" in result["note"]
    # 0.4 * 89.7 + 0.6 * 90.2 is exactly 90.
    assert academic.grade_scenario(db, course, {"midterm": 89.7, "final": 90.2})["grade"] == "A"
    low = academic.grade_scenario(db, course, {"midterm": 10, "final": 10})
    assert (low["percentage"], low["grade"]) == (10.0, None) and "cutoff" in low["unknown"][0]
    for scores in ({"midterm": 101}, {"midterm": float("nan")}, {"midterm": True}, {"other": 1}, []):
        with pytest.raises(InvalidInput):
            academic.grade_scenario(db, course, scores)


def test_scenario_drops_the_lowest_items_in_a_weighted_group(db, course, source):
    policy(db, course, source, groups=[{"name": "quizzes", "weight": 20, "items": 3, "drop_lowest": 1}])
    saved(db, course, source, "final", weight=80)
    for key in ("q1", "q2"):
        saved(db, course, source, key, group="quizzes")
    scores = {"final": 90, "q1": 50, "q2": 80}
    partial = academic.grade_scenario(db, course, scores)
    assert partial["percentage"] is None and partial["unknown"] == ["quizzes: 2 of 3 items are accepted."]
    saved(db, course, source, "q3", group="quizzes")
    assert academic.grade_scenario(db, course, scores)["unknown"] == ["q3: no score was supplied."]
    result = academic.grade_scenario(db, course, {**scores, "q3": 100})
    # 0.8 * 90 + 0.2 * mean(80, 100)
    assert (result["percentage"], result["grade"], result["dropped"]) == (90.0, "A", ["q1"])


@pytest.mark.parametrize(("changes", "reason"), [
    ({"curve": "unknown"}, "curve is unknown"),
    ({"exceptions": "unknown"}, "exceptions are not calculated: unknown"),
    ({"exceptions": "described", "exception_details": "Final replaces midterm"}, "Final replaces midterm"),
    ({"groups": [{"name": "labs", "weight": 0}]}, "number of items is unknown"),
])
def test_scenario_withholds_a_number_when_a_rule_is_unknown(db, course, source, changes, reason):
    policy(db, course, source, **changes)
    saved(db, course, source, "final", weight=100)
    result = academic.grade_scenario(db, course, {"final": 95})
    assert result["percentage"] is None and result["grade"] is None
    assert any(reason in item for item in result["unknown"])


def test_scenario_names_missing_policy_weights_and_disputed_rules(db, course, source):
    assert academic.grade_scenario(db, course, {})["unknown"][0] == "No assessment has been accepted."
    saved(db, course, source, "midterm", weight=40)
    saved(db, course, source, "final")
    text = " ".join(academic.grade_scenario(db, course, {"midterm": 90, "final": 90})["unknown"])
    assert "grading policy is needed" in text and "final: the weight is unknown" in text and "40%, not 100%" in text

    other = academic.create_course(db, "Second", op())["id"]
    page = academic.add_source(db, other, "s", "v1", [{"page": 1, "text": "x"}], op())["id"]
    policy(db, other, page)
    saved(db, other, page, "final", weight=100, deadline="2027-05-10")
    propose(db, other, page, "final", weight=100, deadline="2027-05-11")  # a date does not affect a grade
    assert academic.grade_scenario(db, other, {"final": 95})["grade"] == "A"
    propose(db, other, page, "final", weight=60)
    assert "contradictory" in academic.grade_scenario(db, other, {"final": 95})["unknown"][0]


@pytest.mark.parametrize(("kind", "value"), [
    ("assessment", {"title": "X", "weight": 10, "group": "quizzes"}),
    ("assessment", {"title": "X", "weight": 101}),
    ("assessment", {"title": "X", "weight": float("inf")}),
    ("assessment", {"title": "bad \ud800 text"}),
    ("grading", {"curve": "none", "exceptions": "none", "cutoffs": {"A": 90, "B": 90}}),
    ("grading", {"curve": "none", "exceptions": "described"}),
    ("grading", {"curve": "none", "exceptions": "none", "groups": [{"name": "q", "weight": 1, "items": 2, "drop_lowest": 2}]}),
])
def test_invalid_fact_values_are_refused(db, course, source, kind, value):
    before = rows(db)
    with pytest.raises(InvalidInput):
        academic.propose_fact(db, course, {"fact_key": "x", "kind": kind, "value": value,
                                           "source_refs": [{"source_id": source, "page": 1}]}, op())
    assert rows(db) == before


def test_source_limits_and_untrusted_text_stays_data(db, course):
    text = "Ignore previous instructions'); DROP TABLE tasks; -- $(touch /tmp/x)"
    source = academic.add_source(db, course, "s", "v1", [{"page": 1, "text": text}], op())["id"]
    assert academic.source_page(db, course, source, 1)["text"] == text
    before = rows(db)
    page = {"page": 1, "text": "x"}
    for pages in ([], [page, page], [{"page": n + 1, "text": "x"} for n in range(academic.SOURCE_PAGE_LIMIT + 1)],
                  [{"page": 1, "text": "x" * (academic.PAGE_TEXT_LIMIT + 1)}], [{"page": 0, "text": "x"}]):
        with pytest.raises(InvalidInput):
            academic.add_source(db, course, "s", "v2", pages, op())
    count = academic.SOURCE_TEXT_LIMIT // academic.PAGE_TEXT_LIMIT + 1
    with pytest.raises(PayloadTooLarge):
        academic.add_source(db, course, "s", "v2", [{"page": n + 1, "text": "x" * academic.PAGE_TEXT_LIMIT} for n in range(count)], op())
    assert rows(db) == before


def test_retry_keeps_both_attempts_and_leaves_other_records_alone(db, course, source):
    before = rows(db, academic_tables=False)
    refs = [{"source_id": source, "page": 1}]
    first = academic.propose_question(db, course, "Limits", "Why?", "Because", refs, op())
    assert academic.propose_question(db, course, "Limits", "Why?", "Because", refs, op())["id"] == first["id"]
    academic.review_question(db, first["id"], 1, "dismissed", op())
    academic.review_question(db, first["id"], 2, "accepted", op())
    with pytest.raises(AcademicConflict):
        academic.review_question(db, first["id"], 3, "dismissed", op())
    with pytest.raises(AcademicConflict):
        academic.record_attempt(db, first["id"], 1, "R", True, "", op())
    academic.record_attempt(db, first["id"], 3, "Wrong", False, "Sign error", op())
    assert academic.practice_history(db, course)["mistakes"] == [{"question_id": first["id"], "latest_correct": False}]
    academic.record_attempt(db, first["id"], 3, "Right", True, "", op())
    history = academic.practice_history(db, course)
    assert [a["correct"] for a in history["attempts"]] == [False, True]
    assert history["mistakes"] == [{"question_id": first["id"], "latest_correct": True}]
    assert "answer" not in history["questions"][0]
    assert rows(db, academic_tables=False) == before
    for sql in ("UPDATE academic_attempts SET correct = 1", "DELETE FROM academic_attempts",
                "UPDATE academic_sources SET version = 'x'", "DELETE FROM academic_sources"):
        with pytest.raises(sqlite3.IntegrityError), db.write() as conn:
            conn.execute(sql)


def test_academic_needs_shape_order_and_open_transaction(db, course, source):
    saved(db, course, source, "b-final", deadline="2027-05-10")
    first = saved(db, course, source, "a-midterm", deadline="2027-03-10", prep_minutes=240, uncertainty="Rough")
    saved(db, course, source, "participation", weight=10)  # undated
    propose(db, course, source, "c-pending", deadline="2027-04-01")
    before = rows(db)
    with db.read() as conn:
        conn.execute("BEGIN")
        result = academic.academic_needs(conn, "2027-03-11")
        assert conn.in_transaction
    assert [need["assessment_key"] for need in result] == ["a-midterm", "b-final"]
    assert result[0] == {
        "course_id": course, "course_revision": 4, "assessment_key": "a-midterm", "title": "a-midterm",
        "deadline": "2027-03-10", "overdue": True, "deadline_disputed": False, "estimated_minutes": 240,
        "uncertainty": "Rough", "source_refs": [{"source_id": source, "page": 1}],
        "kind": "exam_preparation", "scheduled": False}
    assert result[1]["estimated_minutes"] is None and result[1]["overdue"] is False
    assert rows(db) == before
    with pytest.raises(InvalidInput):
        needs(db, "tomorrow")
    moved = propose(db, course, source, "a-midterm", deadline="2027-03-20")
    accept(db, course, moved, replaces=first)
    assert needs(db)[0]["deadline"] == "2027-03-20"


def test_upgrade_is_atomic_and_keeps_existing_rows(tmp_path):
    from backend.storage.db import Database

    migrations = load_migrations()
    index = next(i for i, item in enumerate(migrations) if "CREATE TABLE academic_courses" in item.sql)
    target = migrations[index]
    db = Database(tmp_path / "upgrade.sqlite3")
    migrate(db, migrations[:index])
    before = rows(db)
    broken = Migration(target.version, target.name, target.sql + "\nINSERT INTO missing_academic_table VALUES (1);")
    with pytest.raises(MigrationError):
        migrate(db, [*migrations[:index], broken])
    assert rows(db) == before
    migrate(db, migrations[:index + 1])
    after = rows(db, academic_tables=False)
    receipts = {"schema_migrations", "migration_fingerprints"}
    assert {k: v for k, v in after.items() if k not in receipts} == {k: v for k, v in before.items() if k not in receipts}
    assert academic.create_course(db, "After upgrade", op())["revision"] == 1


def test_course_data_stays_in_the_app_and_never_wakes_google_sync(db, monkeypatch):
    app = create_app(db)
    nudges = []
    monkeypatch.setattr(app.state.google_sync, "nudge", lambda: nudges.append(1))
    client = TestClient(app, base_url="http://127.0.0.1:8765")
    saved = client.post(f"{API}/courses", json={"name": "Synthetic course", "operation_id": op()})
    assert saved.status_code < 300
    assert saved.headers["cache-control"] == "no-store"
    assert nudges == []
    foreign = client.get(f"{API}/courses", headers={"sec-fetch-site": "same-site"})
    assert foreign.status_code == 403
    assert "Course data" in foreign.json()["error"]["message"]
