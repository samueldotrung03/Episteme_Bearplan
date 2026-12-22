"""R0b combined disposable restore; simulated clocks are not Mac sleep evidence."""

from datetime import timedelta
from pathlib import Path
from uuid import uuid4

import pytest

from backend.domain.backups import create_backup, restore_backup
from backend.domain.planning import create_placement, list_placements
from backend.domain.study import StudyConflict, StudyService
from backend.domain.tasks import get_task
from backend.domain.timer import TimerService
from backend.storage.db import open_database
from tests.test_forest import all_rows
from tests.test_study import Clock
from tests.test_timer_recovery import RecoveryClock, _review_after_restart


def test_restore_preserves_plan_interruption_and_rating_retries(db, tmp_path):
    _, clock, task, session, review, _ = _review_after_restart(db)
    placement = create_placement(db, task.id, "2026-10-19")
    study_clock = Clock()
    study = StudyService(db, study_clock)
    card = study.create("Synthetic prompt", "Synthetic answer", str(uuid4()))
    rating_key = str(uuid4())
    receipt = study.review(card.id, card.revision, rating_key, "good")
    # A retry must replay its receipt without reverting a subsequent edit.
    edited = study.edit(card.id, receipt.card.revision, str(uuid4()),
                        fields={"back": "Revised synthetic answer"})
    expected = all_rows(db)
    backup = tmp_path / "snapshot.sqlite3"
    create_backup(db.path, backup)
    result = restore_backup(backup, tmp_path / "restored")
    restored = open_database(Path(result["path"]))
    assert all_rows(restored) == expected

    # Reconstruct services twice with clock origins reset and days absent.
    # Existing unresolved review must remain stable, not earn or duplicate credit.
    for days in (2, 4):
        restored = open_database(restored.path)
        later = RecoveryClock(clock.wall + timedelta(days=days))
        timer = TimerService(restored, later)
        assert timer.get().active_session == review
        later.advance(300)
        assert timer.get().active_session == review
        reopened_study = StudyService(restored, study_clock)
        assert reopened_study.review(card.id, card.revision, rating_key, "good") == receipt
        assert reopened_study.cards().cards == [edited]
        with pytest.raises(StudyConflict, match="different study change"):
            reopened_study.review(card.id, card.revision, rating_key, "hard")
        assert get_task(restored, task.id) == task
        assert list_placements(restored) == [placement]
        assert all_rows(restored) == expected

    recovery_key = str(uuid4())
    saved = timer.recover(session.id, "finish", expected_revision=review.revision,
                          operation_id=recovery_key, discard_uncertain=True).last_session
    assert saved is not None and saved.id == session.id
    assert saved.outcome == "interrupted" and saved.active_seconds == 7.25
    assert saved.tree.id == session.tree.id
    after_finish = all_rows(restored)
    restarted_timer = TimerService(open_database(restored.path), later)
    replay = restarted_timer.recover(
        session.id, "finish", expected_revision=review.revision,
        operation_id=recovery_key, discard_uncertain=True,
    )
    assert replay.active_session is None and replay.last_session == saved
    assert all_rows(restored) == after_finish
    assert get_task(restored, task.id) == task
    assert list_placements(restored) == [placement]
    assert after_finish["study_reviews"] == expected["study_reviews"]
    assert after_finish["study_operations"] == expected["study_operations"]
    assert len(after_finish["coin_ledger"]) == 1  # One captured-rate zero award.
    assert len(after_finish["timer_interruptions"]) == 1
    assert all_rows(db) == expected  # Restored writes cannot alter the source.
