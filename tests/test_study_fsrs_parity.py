"""S33 scheduling-only evidence: 200 synthetic reviews, not exam-overlay coverage.

Compare the application persistence boundary with the pinned py-fsrs scheduler.
No models, external accounts, user cards, or scheduler fitting are involved.
"""

from datetime import UTC, datetime, timedelta
from importlib.metadata import version
import json
from uuid import UUID, uuid4

from fsrs import Card, Rating, Scheduler
import pytest

from backend.domain.study import FSRS_VERSION, StudyService
from backend.storage.db import open_database
from tests.test_forest import all_rows


# Ten distinct histories x twenty accepted reviews = the design's 200-review cohort.
# Include stable learning, repeated difficulty, lapses, and mixed ratings.
HISTORIES = [
    ("again",),
    ("hard",),
    ("good",),
    ("easy",),
    ("again", "hard", "good", "easy"),
    ("good", "good", "again", "hard", "good"),
    ("easy", "good", "hard", "again"),
    ("hard", "good", "good", "good", "again"),
    ("again", "again", "good", "easy", "good"),
    ("easy", "easy", "again", "good", "hard"),
]
ENUMS = dict(again=Rating.Again, hard=Rating.Hard, good=Rating.Good, easy=Rating.Easy)
STUDY_TABLES = {"study_cards", "study_reviews", "study_operations"}


@pytest.mark.parametrize("history", HISTORIES, ids=[f"history-{n}" for n in range(10)])
def test_s33_twenty_reviews_match_pinned_fsrs_through_retries_and_restarts(db, history):
    assert version("fsrs") == FSRS_VERSION == "6.3.4"
    before = all_rows(db)
    instant = datetime(2026, 12, 19, 18, 0, 0, 17, tzinfo=UTC)
    study = StudyService(db, lambda: instant)
    assert study.scheduler.desired_retention == 0.9
    assert study.scheduler.enable_fuzzing is False
    card = study.create("Synthetic S33 question", "Synthetic answer", str(uuid4()))
    oracle_card = Card(card_id=UUID(card.id).int, due=instant)
    # Retention is explicit so a future application-default change cannot silently pass.
    oracle = Scheduler(desired_retention=0.9, enable_fuzzing=False)

    for index in range(20):
        # Includes exact-on-time and late reviews, with reproducible subsecond timestamps.
        instant = oracle_card.due + timedelta(hours=(0, 6, 24, 72)[index % 4])
        rating = history[index % len(history)]
        operation = str(uuid4())
        revision = card.revision
        previous_due = card.due_at
        recall = (oracle.get_card_retrievability(oracle_card, current_datetime=instant)
                  if oracle_card.last_review is not None else None)
        oracle_card, oracle_log = oracle.review_card(
            oracle_card, ENUMS[rating], review_datetime=instant,
        )
        result = study.review(card.id, revision, operation, rating)
        card = result.card
        assert datetime.fromisoformat(card.due_at) == oracle_card.due
        assert result.review.next_due_at == card.due_at
        assert result.review.previous_due_at == previous_due
        assert result.review.predicted_recall == recall
        assert card.revision == index + 2
        with db.read() as conn:
            state = conn.execute("SELECT fsrs_state_json FROM study_cards WHERE id = ?", (card.id,)).fetchone()[0]
            receipt = conn.execute("SELECT * FROM study_reviews WHERE id = ?", (operation,)).fetchone()
            assert json.loads(state) == json.loads(oracle_card.to_json())
            assert json.loads(receipt["review_log_json"]) == json.loads(oracle_log.to_json())
            assert receipt["scheduler_version"] == "6.3.4"
            assert conn.execute("SELECT count(*) FROM study_reviews").fetchone()[0] == index + 1

        if index % 4 == 0:
            # Reopening at the same saved boundary must preserve scheduling and retry identity.
            study = StudyService(open_database(db.path), lambda: instant)
        saved = all_rows(db)
        assert study.review(card.id, revision, operation, rating) == result
        assert all_rows(db) == saved  # A retry never adds a second schedule/log/operation.

    after = all_rows(db)
    assert {name: rows for name, rows in after.items() if name not in STUDY_TABLES} == {
        name: rows for name, rows in before.items() if name not in STUDY_TABLES
    }
