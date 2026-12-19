"""Read-only Study timing through the actual Assistant HTTP and SQLite routes."""
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
import json
import os
import sqlite3
import time
from uuid import uuid4

import pytest

from backend.domain import assistant
from backend.domain.assistant_answers import study_answer, study_request
from backend.domain.assistant_tools import tool_schemas
from backend.domain.planning import create_placement
from backend.domain.study import QUEUE_LIMIT, StudyService, due_summary
from backend.domain.tasks import create_task
from tests.test_assistant import rows
from tests.test_assistant_sync_boundary import boundary  # noqa: F401

# The LA fall-back transition: there are 24 local hours until this day's
# midnight at 00:30 PDT, not the usual 23.5.
NOW = datetime(2026, 11, 1, 7, 30, tzinfo=UTC)
MIDNIGHT = datetime(2026, 11, 2, 8, tzinfo=UTC)
PRIVATE = "SYNTHETIC_PRIVATE_DO_NOT_EXPOSE"


def _card(db, instant, *, archived=False):
    study = StudyService(db, lambda: instant)
    new = study.create(f"{PRIVATE}_FRONT", f"{PRIVATE}_BACK", str(uuid4()))
    if archived:
        study.edit(new.id, new.revision, str(uuid4()), fields={"archived": True})
    return new.id


@pytest.fixture
def fixed_today(monkeypatch):
    class FrozenDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return NOW.astimezone(tz) if tz else NOW.replace(tzinfo=None)
    monkeypatch.setattr(assistant, "datetime", FrozenDatetime)
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")


def test_due_summary_timezone_exact_bounds_and_archive(db, fixed_today):
    _card(db, NOW - timedelta(seconds=1))
    _card(db, NOW)
    _card(db, NOW, archived=True)
    _card(db, NOW + timedelta(microseconds=1))
    _card(db, MIDNIGHT - timedelta(microseconds=1))
    _card(db, MIDNIGHT)
    _card(db, MIDNIGHT + timedelta(days=1))
    before = rows(db)
    summary = due_summary(db, now=NOW)
    assert summary.model_dump() == {
        "today": "2026-11-01", "timezone": "America/Los_Angeles",
        "as_of": "2026-11-01T00:30:00.000000-07:00", "due_now": 2,
        "due_later_today": 2, "next_due_today": "2026-11-01T00:30:00.000001-07:00",
    }
    assert due_summary(db, now=MIDNIGHT).due_now == 5
    assert rows(db) == before


@pytest.mark.skipif(not hasattr(time, "tzset"), reason="requires process-local OS timezone rules")
def test_later_study_review_keeps_its_own_offset_during_repeated_hour(db, monkeypatch):
    previous = os.environ.get("TZ")
    monkeypatch.delenv("BEARPLANS_TIMEZONE", raising=False)
    os.environ["TZ"] = "America/Los_Angeles"
    time.tzset()
    try:
        as_of = datetime(2026, 11, 1, 8, 45, tzinfo=UTC)
        later = datetime(2026, 11, 1, 9, 15, tzinfo=UTC)
        _card(db, later)
        before = rows(db)
        reply = study_answer(db, include_plan=False, now=as_of)
        source = reply.sources[0]["data"]
        assert source["timezone"] == "System local (PDT)"
        assert source["as_of"] == "2026-11-01T01:45:00.000000-07:00"
        assert source["next_due_today"] == "2026-11-01T01:15:00.000000-08:00"
        assert "01:15 (UTC-08:00)" in reply.answer and "PDT" not in reply.answer
        assert rows(db) == before
    finally:
        if previous is None:
            os.environ.pop("TZ", None)
        else:
            os.environ["TZ"] = previous
        time.tzset()


def test_due_summary_never_reads_card_details_or_review_history(db, monkeypatch, fixed_today):
    _card(db, NOW)
    _card(db, NOW + timedelta(hours=1))
    ordinary_read = db.read
    seen = []

    def authorize(action, table, column, *_):
        if action == sqlite3.SQLITE_READ:
            seen.append((table, column))
            if table != "study_cards" or column not in ("", "archived", "due_at"):
                return sqlite3.SQLITE_DENY
        return sqlite3.SQLITE_OK

    @contextmanager
    def audited_read():
        with ordinary_read() as conn:
            conn.set_authorizer(authorize)
            yield conn

    monkeypatch.setattr(db, "read", audited_read)
    result = due_summary(db, now=NOW)
    assert result.due_now == 1 and result.due_later_today == 1
    assert ("study_cards", "due_at") in seen and ("study_cards", "archived") in seen


def test_due_summary_count_is_not_truncated_by_queue_preview(db, fixed_today):
    for _ in range(QUEUE_LIMIT + 1):
        _card(db, NOW)
    before = rows(db)
    queue = StudyService(db, lambda: NOW).queue()
    assert len(queue.cards) == QUEUE_LIMIT
    assert due_summary(db, now=NOW).due_now == queue.total_due == QUEUE_LIMIT + 1
    assert rows(db) == before


@pytest.mark.parametrize("prompt,include_plan", [
    ("What’s due in Study?", False),
    ("What is due for review in Study today?", False),
    ("How many flashcards are due for review now?", False),
    ("What's due in Study and how does it fit into today's plan?", True),
    ("What study cards are due for review and how do they fit into today's plan?", True),
])
def test_study_chat_has_sources_but_no_content_nudges_or_writes(db, boundary, fixed_today, prompt, include_plan):
    client, provider, nudges, sync = boundary
    _card(db, NOW)
    _card(db, NOW + timedelta(hours=3))
    archived = _card(db, NOW, archived=True)
    task = create_task(db, "Fixture plan task", notes="Fixture-only plan notes")
    create_placement(db, task.id, "2026-11-01")
    other = create_task(db, "Fixture next day task")
    create_placement(db, other.id, "2026-11-02")
    before = rows(db)
    response = client.post("/api/assistant/chat", json={
        "model": "fixture:local", "prompt": prompt, "context": {"date":"2026-11-02", "project_id":"unknown"},
    })
    assert response.status_code == 200
    reply = response.json()
    assert reply["read_only"] and reply["kind"] == "answer" and reply["proposals"] == []
    assert reply["route"]["agents"] == ["study_direct"] and reply["rounds"] == 0
    assert [s["tool"] for s in reply["sources"]] == ["get_study_due_summary"] + (["get_day_plan"] if include_plan else [])
    assert "1 card due now; 1 more due later today" in reply["answer"]
    evidence = reply["sources"][0]["data"]
    assert evidence["today"] == "2026-11-01" and evidence["next_due_today"] == "2026-11-01T02:30:00.000000-08:00"
    serialized = json.dumps(reply)
    assert PRIVATE not in serialized and archived not in serialized
    assert "Fixture next day task" not in serialized and "Fixture-only plan notes" not in serialized
    assert ("Fixture plan task" in reply["answer"]) is include_plan
    assert ("haven't changed the plan or checked for free time" in reply["answer"]) is include_plan
    assert not provider.route_messages and not provider.messages
    assert rows(db) == before and nudges == [] and not sync._wake.is_set()


def test_empty_study_does_not_suggest_a_review_block(db, boundary, fixed_today):
    client, _, _, _ = boundary
    reply = client.post("/api/assistant/chat", json={
        "model": "fixture:local", "prompt": "What's due in Study and how does it fit into today's plan?",
    }).json()
    assert "0 cards due now; 0 more due later today" in reply["answer"]
    assert "separate block" not in reply["answer"]
    assert reply["sources"][0]["data"]["next_due_today"] is None


@pytest.mark.parametrize("prompt", [
    "What's due in Study tomorrow?",
    "What's due in Study? Also reschedule Fixture plan task.",
    "What study cards are due today and mark them done",
    "Rate my flashcards Easy",
    "Reveal the study cards",
    "Schedule all study cards today",
])
def test_unsupported_study_cannot_reach_write_or_read_tools(db, boundary, fixed_today, prompt):
    client, provider, nudges, sync = boundary
    _card(db, NOW)
    before = rows(db)
    reply = client.post("/api/assistant/chat", json={"model": "fixture:local", "prompt": prompt}).json()
    assert reply["kind"] == "unsupported" and reply["sources"] == [] and reply["proposals"] == []
    assert not provider.route_messages and not provider.messages
    assert rows(db) == before and nudges == [] and not sync._wake.is_set()


def test_study_source_is_not_model_accessible_and_ordinary_task_names_are_not_study():
    assert all("study" not in tool["function"]["name"] for tool in tool_schemas())
    assert study_request("Create a task called Study cards") is None
    assert study_request("Find tasks titled Flashcards") is None
    assert study_request("What is due this week?") is None
