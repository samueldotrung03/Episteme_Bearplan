"""Manual study tests with deterministic UTC time and disposable SQLite data."""

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from importlib.metadata import version
import sqlite3
from threading import Barrier
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient
from fsrs import Card, Rating, ReviewLog, Scheduler
import pytest

from backend.app import create_app
from backend.domain.errors import InvalidInput
from backend.domain.planning import create_placement
from backend.domain.study import FSRS_VERSION, QUEUE_LIMIT, StudyConflict, StudyService
from backend.domain.tasks import create_task
from backend.domain.timer import TimerService
from backend.storage.db import Database, StorageError, open_database
from backend.storage.migrations import Migration, MigrationError, current_version, load_migrations, migrate
from tests.conftest import after_schema_36
from tests.test_forest import all_rows
from tests.test_timer import FakeClock, observed

START = datetime(2026, 12, 18, 17, 34, 2, 17, tzinfo=UTC)


def op():
    return str(uuid4())


class Clock:
    def __init__(self, instant=START):
        self.instant = instant

    def __call__(self):
        return self.instant


def setup_study(db):
    clock = Clock()
    return StudyService(db, clock), clock


def test_api_manual_cards_and_reversible_archive_without_provider_nudge(db, monkeypatch):
    class ReadyFakeAuth:
        def connected(self):
            return True

        def remember_account(self, *_):
            pytest.fail("Study must not change Google account state")

    def unexpected_factory(*_):
        pytest.fail("Study must not instantiate either ready Google client")

    monkeypatch.setattr("backend.app.GoogleTasksClient", unexpected_factory)
    monkeypatch.setattr("backend.app.GoogleCalendarClient", unexpected_factory)
    app = create_app(db, google_auth=ReadyFakeAuth())
    assert app.state.google_auth.connected()
    app.state.study = StudyService(db, Clock())

    def unexpected_nudge():
        pytest.fail("A study edit must not trigger Google sync")

    monkeypatch.setattr(app.state.google_sync, "nudge", unexpected_nudge)
    # Do not start the independent periodic Google poller: exercise request middleware only.
    client = TestClient(app, base_url="http://127.0.0.1:8765")
    path = "/api/study"
    assert client.get(path + "/queue").json()["cards"] == []
    payload = {"front": " What forms the cell boundary? ", "back": " Membrane ", "operation_id": op()}
    response = client.post(path + "/cards", json=payload)
    assert response.status_code == 201 and response.headers["cache-control"] == "no-store"
    card = response.json()
    assert card["front"] == "What forms the cell boundary?" and card["back"] == "Membrane"
    assert not card["archived"] and card["revision"] == 1
    assert card["created_at"] == card["updated_at"] == card["due_at"] == "2026-12-18T17:34:02.000017Z"
    assert client.post(path + "/cards", json=payload).json() == card
    assert client.post(path + "/cards", json={**payload, "front": "Other"}).status_code == 409

    queue = client.get(path + "/queue").json()
    assert queue == {"cards": [{k: card[k] for k in ("id", "front", "due_at", "revision")}],
                     "total_due": 1, "as_of": card["due_at"]}
    assert "Membrane" not in str(queue)
    entry = path + f"/cards/{card['id']}"
    answer = client.get(entry + "/answer?revision=1")
    assert answer.json() == {"card_id": card["id"], "revision": 1, "back": "Membrane"}

    edit = {"back": "Cell membrane", "operation_id": op(), "expected_revision": 1}
    edited = client.patch(entry, json=edit).json()
    assert edited["revision"] == 2 and edited["due_at"] == card["due_at"]
    assert client.patch(entry, json=edit).json() == edited
    assert client.get(entry + "/answer?revision=1").status_code == 409
    assert client.get(entry + "/answer?revision=2").json()["back"] == "Cell membrane"

    archived = client.patch(entry, json={"archived": True, "operation_id": op(), "expected_revision": 2}).json()
    assert archived["revision"] == 3 and archived["archived"]
    assert client.get(path + "/cards").json()["cards"] == [archived]
    assert client.get(path + "/queue").json()["total_due"] == 0
    assert client.get(entry + "/answer?revision=3").status_code == 409
    assert client.post(entry + "/reviews", json={
        "expected_revision": 3, "rating": "good", "operation_id": op(),
    }).status_code == 409
    restored = client.patch(entry, json={"archived": False, "operation_id": op(), "expected_revision": 3}).json()
    assert restored["revision"] == 4 and not restored["archived"]
    assert client.get(path + "/queue").json()["cards"][0]["id"] == card["id"]
    assert client.get(path + f"/cards/{op()}/answer?revision=1").status_code == 404
    assert client.post(entry + "/reviews", json={
        "expected_revision": 4, "rating": "good", "operation_id": op(),
    }).status_code == 201

def test_api_review_receipt_respects_revision_and_due_time(db):
    when = Clock()
    app = create_app(db)
    app.state.study = StudyService(db, when)
    with TestClient(app, base_url="http://127.0.0.1") as client:
        card = client.post("/api/study/cards", json={"front": "Light", "back": "Energy", "operation_id": op()}).json()
        entry = f"/api/study/cards/{card['id']}"
        request = {"expected_revision": 1, "operation_id": op(), "rating": "good"}
        first = client.post(entry + "/reviews", json=request)
        assert first.status_code == 201
        result = first.json()
        assert result["card"]["revision"] == 2
        assert result["review"]["previous_due_at"] == card["due_at"]
        assert result["review"]["next_due_at"] == result["card"]["due_at"]
        assert result["review"]["predicted_recall"] is None
        assert client.post(entry + "/reviews", json=request).json() == result
        mismatch = client.post(entry + "/reviews", json={**request, "rating": "easy"})
        assert mismatch.status_code == 409 and mismatch.json()["error"]["field"] == "operation_id"
        stale = client.post(entry + "/reviews", json={**request, "operation_id": op()})
        assert stale.status_code == 409 and stale.json()["error"]["field"] == "expected_revision"
        early = client.post(entry + "/reviews", json={**request, "operation_id": op(), "expected_revision": 2})
        assert early.status_code == 409 and early.json()["error"]["field"] == "card_id"
        assert client.get(entry + "/answer?revision=2").status_code == 409
        when.instant = datetime.fromisoformat(result["card"]["due_at"])
        assert client.get(entry + "/answer?revision=2").json()["back"] == "Energy"
        second = client.post(entry + "/reviews", json={"expected_revision": 2, "operation_id": op(), "rating": "hard"})
        assert second.status_code == 201 and 0 <= second.json()["review"]["predicted_recall"] <= 1


@pytest.mark.parametrize("rating,enum", [
    ("again", Rating.Again), ("hard", Rating.Hard), ("good", Rating.Good), ("easy", Rating.Easy),
])
def test_exact_pinned_fsrs_schedules_all_four_ratings(db, rating, enum):
    study, clock = setup_study(db)
    card = study.create("Question", "Answer", op())
    result = study.review(card.id, 1, op(), rating)
    oracle, _ = Scheduler(enable_fuzzing=False).review_card(
        Card(card_id=UUID(card.id).int, due=START), enum, review_datetime=START,
    )
    assert version("fsrs") == FSRS_VERSION == "6.3.4"
    assert result.review.predicted_recall is None
    assert datetime.fromisoformat(result.card.due_at) == oracle.due
    with db.read() as conn:
        saved, = conn.execute("SELECT review_log_json, scheduler_version FROM study_reviews").fetchall()
    assert ReviewLog.from_json(saved["review_log_json"]).rating is enum
    assert saved["scheduler_version"] == FSRS_VERSION
    assert not study.queue().cards
    clock.instant = oracle.due
    assert study.queue().cards[0].id == card.id


def test_replay_survives_restart_and_a_later_edit(db):
    study, clock = setup_study(db)
    create_key, review_key, edit_key = op(), op(), op()
    card = study.create("Prompt", "First answer", create_key)
    first = study.review(card.id, 1, review_key, "again")
    fields = {"front": "Updated", "back": "New answer"}
    revised = study.edit(card.id, 2, edit_key, fields=fields)

    reopened = StudyService(open_database(db.path), clock)
    assert reopened.create("Prompt", "First answer", create_key) == card
    assert reopened.review(card.id, 1, review_key, "again") == first
    assert reopened.edit(card.id, 2, edit_key, fields=fields) == revised
    assert reopened.cards().cards == [revised]
    with db.read() as conn:
        assert conn.execute("SELECT count(*) FROM study_operations").fetchone()[0] == 3
        assert conn.execute("SELECT count(*) FROM study_reviews").fetchone()[0] == 1
    with pytest.raises(StudyConflict, match="different study change"):
        reopened.edit(card.id, 3, create_key, fields={"archived": True})


def test_concurrent_retry_and_distinct_stale_request_cannot_double_review(db):
    study, _ = setup_study(db)
    card = study.create("Prompt", "Answer", op())
    key = op()
    barrier = Barrier(5)

    def rate():
        barrier.wait(timeout=5)
        return study.review(card.id, 1, key, "hard")

    with ThreadPoolExecutor(max_workers=5) as pool:
        futures = [pool.submit(rate) for _ in range(5)]
        results = [future.result(timeout=6) for future in futures]
    assert all(result == results[0] for result in results)
    with pytest.raises(StudyConflict, match="changed"):
        study.review(card.id, 1, op(), "hard")
    assert study.cards().cards[0].revision == 2
    with db.read() as conn:
        assert conn.execute("SELECT count(*) FROM study_reviews").fetchone()[0] == 1


def test_failed_log_insert_rolls_back_both_state_and_receipt(db):
    study, _ = setup_study(db)
    card = study.create("Prompt", "Answer", op())
    key = op()
    with db.write() as conn:
        conn.execute(
            "CREATE TRIGGER break_study BEFORE INSERT ON study_reviews "
            "BEGIN SELECT RAISE(ABORT, 'synthetic log failure'); END"
        )
    original = all_rows(db)
    with pytest.raises(sqlite3.IntegrityError, match="synthetic log failure"):
        study.review(card.id, 1, key, "good")
    assert all_rows(db) == original
    with db.write() as conn:
        conn.execute("DROP TRIGGER break_study")
    assert study.review(card.id, 1, key, "good").card.revision == 2
    for sql in ("UPDATE study_reviews SET rating='again'", "DELETE FROM study_reviews"):
        with pytest.raises(sqlite3.IntegrityError, match="append-only"), db.write() as conn:
            conn.execute(sql)


def test_corrupted_scheduler_state_fails_closed_without_reset(db):
    study, _ = setup_study(db)
    card = study.create("Prompt", "Answer", op())
    with db.write() as conn:
        conn.execute("UPDATE study_cards SET fsrs_state_json = '{}' WHERE id = ?", (card.id,))
    before = all_rows(db)
    with pytest.raises(StorageError, match="saved schedule is invalid"):
        study.review(card.id, 1, op(), "good")
    assert all_rows(db) == before


def test_due_queue_cap_order_and_utc_fall_back_boundary(db):
    pacific = ZoneInfo("America/Los_Angeles")
    clock = Clock(datetime(2026, 11, 1, 1, 30, fold=0, tzinfo=pacific))
    study = StudyService(db, clock)
    first = study.create("First", "One", op())
    assert datetime.fromisoformat(first.due_at).hour == 8
    clock.instant = datetime(2026, 11, 1, 1, 30, fold=1, tzinfo=pacific)
    last = study.create("Second", "Two", op())
    assert datetime.fromisoformat(last.due_at).hour == 9
    for i in range(QUEUE_LIMIT + 2):
        study.create(f"Prompt {i}", "Answer", op())
    queue = study.queue()
    assert queue.total_due == QUEUE_LIMIT + 4
    assert len(queue.cards) == QUEUE_LIMIT and queue.cards[0].id == first.id
    assert "back" not in queue.cards[0].model_dump()
    archived = study.edit(first.id, 1, op(), fields={"archived": True})
    assert archived.due_at == first.due_at
    assert study.queue().total_due == QUEUE_LIMIT + 3
    assert first.id not in [card.id for card in study.queue().cards]
    assert study.queue() == study.queue()


def test_upgrade_from_27_is_atomic_and_preserves_planning_and_reward_rows(tmp_path):
    migrations = load_migrations()
    assert migrations[27].name == "study_cards"
    db = Database(tmp_path / "retained.sqlite3")
    migrate(db, migrations[:27])
    task = create_task(db, "Existing synthetic planner task")
    create_placement(db, task.id, "2026-12-18")
    clock = FakeClock()
    timer = TimerService(db, clock)
    timer.start(task.id, 1, op())
    assert observed(timer, clock, 60).last_session.coin_award == 1
    original = all_rows(db)
    sql = migrations[27].sql + "\nINSERT INTO missing_study_table VALUES (1);"
    with pytest.raises(MigrationError, match="rolled back"):
        migrate(db, [*migrations[:27], Migration(28, migrations[27].name, sql)])
    assert current_version(db) == 27
    assert all_rows(db) == original

    upgraded = open_database(db.path)
    assert current_version(upgraded) == len(load_migrations())
    current = all_rows(upgraded)
    for name, rows in after_schema_36(original).items():
        if name not in {"schema_migrations", "migration_fingerprints"}:
            assert current[name] == rows, name
    assert StudyService(upgraded).cards().cards == []
    assert StudyService(upgraded).queue().total_due == 0
    with upgraded.read() as conn:
        assert conn.execute("PRAGMA quick_check").fetchone()[0] == "ok"
        assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
    assert all_rows(open_database(db.path)) == current


def test_validation_requires_same_origin_for_reads_and_writes(client, db):
    path = "/api/study/cards"
    default = {"front": "Question", "back": "Answer", "operation_id": op()}
    original = all_rows(db)
    for changes in ({"front": " "}, {"back": "\x00"}, {"back": "x" * 4001},
                    {"front": False}, {"operation_id": "x"}, {"optional": 1}):
        response = client.post(path, json={**default, **changes})
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "invalid_input"
    assert client.post(path, json=default, headers={"Origin": "https://elsewhere.invalid"}).status_code == 403
    assert client.get(path, headers={"Origin": "https://elsewhere.invalid"}).status_code == 403
    assert client.get("/api/study/queue", headers={"sec-fetch-site": "cross-site"}).status_code == 403
    # Different loopback port, browser GET with no Origin header.
    assert client.get(path, headers={"sec-fetch-site": "same-site"}).status_code == 403
    assert client.get(path, headers={"sec-fetch-site": "same-origin"}).status_code == 200
    assert client.post(path, json={}, headers={"Content-Length": "1048577"}).status_code == 413
    assert all_rows(db) == original

    card = client.post(path, json=default).json()
    item = f"{path}/{card['id']}"
    for changes in ({"front": None}, {"back": None}, {"archived": None}, {"archived": "yes"}, {"expected_revision": True}):
        res = client.patch(item, json={"expected_revision": 1, "operation_id": op(), **changes})
        assert res.status_code == 422, res.text
    assert client.patch(item, json={"expected_revision": 1, "operation_id": op()}).status_code == 422
    assert client.post(item + "/reviews", json={
        "expected_revision": 1, "operation_id": op(), "rating": 4,
    }).status_code == 422
    assert client.get(path).json()["cards"] == [card]


def test_invalid_clock_and_invalid_unicode_leave_storage_untouched(db):
    study, _ = setup_study(db)
    no_zone = StudyService(db, lambda: START.replace(tzinfo=None))
    original = all_rows(db)
    with pytest.raises(StorageError, match="time zone"):
        no_zone.create("Prompt", "Answer", op())
    with pytest.raises(InvalidInput, match="valid text"):
        study.create("Prompt", chr(0xd800), op())
    assert all_rows(db) == original
