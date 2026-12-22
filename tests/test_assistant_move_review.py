"""Findings from the 2026-12-22 independent review of moving a planned day by chat."""
import uuid

import pytest

from backend.domain.assistant_actions import ActionConflict, apply_action, propose_action
from backend.domain.errors import InvalidInput
from backend.domain.planning import create_placement, move_placement, remove_placement
from backend.domain.tasks import create_task, set_task_completion


def key():
    return str(uuid.uuid4())


@pytest.fixture
def planned(db):
    task = create_task(db, "Lab report", notes="old")
    return task, create_placement(db, task.id, "2099-01-07")


def days(db):
    with db.read() as conn:
        return [tuple(row) for row in conn.execute("SELECT id, planned_date, revision FROM planned_items ORDER BY id")]


def test_completed_task_is_not_planned_or_moved(db, planned):
    task, day = planned
    set_task_completion(db, task.id, True)
    for extra in ({}, {"placement_id": day.id}):
        with pytest.raises(InvalidInput, match="complete"):
            propose_action(db, None, "assign_task_date", {"task_id": task.id, "date": "2099-01-09", **extra})


@pytest.mark.parametrize("change", ["move", "remove", "add"])
def test_added_day_is_refused_when_the_other_days_on_the_card_changed(db, planned, change):
    task, day = planned
    card = propose_action(db, None, "assign_task_date", {"task_id": task.id, "date": "2099-01-09"})
    assert "stays planned on Wed 2099-01-07" in card["summary"]
    if change == "move":
        move_placement(db, day.id, "2099-01-08")
    elif change == "remove":
        remove_placement(db, day.id)
    else:
        create_placement(db, task.id, "2099-01-06")
    before = days(db)
    with pytest.raises(ActionConflict):
        apply_action(db, None, card, key())
    assert days(db) == before


@pytest.mark.parametrize("tasks", [{}, {"other": 1}])
def test_card_without_its_reviewed_task_is_refused(db, planned, tasks):
    task, day = planned
    for kind, args in [("assign_task_date", {"task_id": task.id, "date": "2099-01-09", "placement_id": day.id}),
                       ("update_task", {"task_id": task.id, "title": "New"}), ("complete_task", {"task_id": task.id})]:
        card = propose_action(db, None, kind, args)
        card["expected"]["tasks"] = tasks
        with pytest.raises(InvalidInput):
            apply_action(db, None, card, key())
    assert days(db) == [(day.id, "2099-01-07", day.revision)]


def test_unencodable_text_is_a_plain_refusal(db, planned):
    task, _ = planned
    card = propose_action(db, None, "assign_task_date", {"task_id": task.id, "date": "2099-01-09"})
    card["expected"]["placements"] = {"\ud800": 1}
    with pytest.raises(InvalidInput):
        apply_action(db, None, card, key())


@pytest.mark.parametrize("notes, words", [
    ("   ", "notes → cleared"), ("old\n", "notes stay the same"),
    ("old\r\nnew", "add to notes: new (existing notes are kept)"),
    ("other", "notes → other (replaces the existing notes)")])
def test_note_wording_matches_what_is_saved(db, planned, notes, words):
    task, _ = planned
    card = propose_action(db, None, "update_task", {"task_id": task.id, "notes": notes})
    assert words in card["summary"]


def test_move_card_still_applies(db, planned):
    task, day = planned
    card = propose_action(db, None, "assign_task_date", {"task_id": task.id, "date": "2099-01-09", "placement_id": day.id})
    apply_action(db, None, card, key())
    assert days(db)[0][1] == "2099-01-09"
