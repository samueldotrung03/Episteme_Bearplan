"""Messages the user really sent that the Assistant once got wrong. Each stays here as a permanent check.

To add one: copy the words exactly, set up the tasks and countdown it was about, give the route the
local model returned (or the worst one it could return), and say which card should appear.
"""
from __future__ import annotations

import pytest

from backend.domain.tasks import create_task
from tests.test_assistant_actions import key
from tests.test_assistant_changes import say
from tests.test_assistant_memory import timer, today  # noqa: F401

EXAM = "Prepare for Final Exam, Cells, Genes, and Evolution"
PART_2 = "Thanksgiving Week Assignment: Part 2"
WORST = [{"intent": "other"}] * 3


def shown(reply):
    """The card's kind and its second choice, or the kind of reply when there is no card."""
    return [(item["kind"], item.get("alternative", {}).get("kind")) for item in reply["proposals"]] or reply["kind"]


def test_dec_23_a_misspelled_start_finds_the_task(db):
    task = create_task(db, PART_2)
    reply = say(db, "start Thanks giving week siggnment part 2", [{"intent": "start_timer", "task_number": 1}])
    assert reply["kind"] == "clarify" and reply["clarification"]["pending"]["slots"]["task_id"] == task.id  # Only the minutes are missing.


def test_dec_23_whats_due_leads_with_what_is_due(db):
    assert say(db, "What's due this week?", [{"intent": "question", "topic": "tasks"}])["answer"].startswith("Nothing left due this week")


@pytest.mark.parametrize("route", ["finish_timer", "other"])
def test_dec_23_i_just_finish_end_it(db, timer, route):  # noqa: F811
    timer.start(create_task(db, EXAM).id, 30, key())
    assert shown(say(db, "I just finish, end it", [{"intent": route}], timer=timer)) == [("finish_timer", "complete_task")]


# ------------------------------------------- a loose name for the task being timed

@pytest.mark.parametrize("message", [
    "I'm done with my final exam prep, end it", "ok finished studying for the final", "I finished the exam prep", "done with cells and evolution, stop it please",
    "just finished working on the final exam", "finished my finale exam prep", "I'm done with the final exam prep for today"])
def test_loose_words_find_the_task_being_timed(db, timer, message):  # noqa: F811
    task = create_task(db, EXAM)
    create_task(db, "Essay")
    timer.start(task.id, 30, key())
    reply = say(db, message, WORST, timer=timer)
    assert shown(reply) == [("finish_timer", "complete_task")] and EXAM in reply["answer"]
    assert reply["proposals"][0]["alternative"]["arguments"]["task_id"] == task.id


def test_marking_it_done_by_a_loose_name_needs_no_second_choice(db, timer):  # noqa: F811
    task = create_task(db, EXAM)
    timer.start(task.id, 30, key())
    reply = say(db, "mark the final exam prep done", WORST, timer=timer)
    assert shown(reply) == [("complete_task", None)] and reply["proposals"][0]["arguments"] == {"task_id": task.id, "complete": True}


@pytest.mark.parametrize("message", [
    "I'm done with half of the final exam prep", "finish the final exam prep tomorrow", "I'm not done with the final exam prep", "am I done with the final exam prep?",
    "I'm done with chemistry, end it", "done with everything except the final exam", "I'm almost done with the final exam prep", "finished the final essay",
    "I'll finish the final exam prep later", "done with the intro of the final exam prep", "mark the final exam prep not done"])
def test_other_words_never_pass_for_the_task_being_timed(db, timer, message):  # noqa: F811
    task = create_task(db, EXAM)
    timer.start(task.id, 30, key())
    for item in say(db, message, WORST, timer=timer)["proposals"]:
        assert "alternative" not in item and item["kind"] != "complete_task"


def test_words_that_fit_another_open_task_too_are_not_guessed(db, timer):  # noqa: F811
    timer.start(create_task(db, EXAM).id, 30, key())
    create_task(db, "Final exam prep for Math")
    assert shown(say(db, "I'm done with my final exam prep, end it", WORST, timer=timer)) != [("finish_timer", "complete_task")]


def test_an_exact_name_still_goes_straight_to_its_own_task(db, timer):  # noqa: F811
    timer.start(create_task(db, EXAM).id, 30, key())
    essay = create_task(db, "Essay")
    reply = say(db, "finished essay", [{"intent": "complete_task", "task": "essay", "complete": True}], timer=timer)
    assert shown(reply) == [("complete_task", None)] and reply["proposals"][0]["arguments"]["task_id"] == essay.id


# ------------------------------------------- found by the independent review, Dec 23

@pytest.mark.parametrize("title, message", [
    # Part of the work, although "part" and "intro" are words of the title.
    (PART_2, "finished part of the assignment"), (PART_2, "finished a part of the assignment"), (PART_2, "done with part of the thanksgiving assignment"),
    (PART_2, "mark part of the assignment done"), ("Essay intro and body", "done with the intro of the essay"),
    # Another subject that is spelled almost alike.
    ("Microeconomics notes", "finished macroeconomics"), ("Microeconomics notes", "mark macroeconomics notes done"),
    ("Organic chemistry", "finished inorganic chemistry"), ("Organic chemistry", "mark inorganic chemistry done"),
    # Plans for today.
    ("Essay", "finish essay today"), ("Essay", "finish my essay today"), (EXAM, "just finish exam prep today"), (EXAM, "finish exam prep for today"),
    # Questions behind a filler word and without a question mark.
    (EXAM, "so am I done with exam prep"), (EXAM, "ok am I done with exam prep"), (EXAM, "ok have I finished the final exam prep"), (EXAM, "so am I done")])
def test_reviewed_wordings_never_offer_to_finish_the_timed_task(db, timer, title, message):  # noqa: F811
    timer.start(create_task(db, title).id, 30, key())
    for item in say(db, message, WORST, timer=timer)["proposals"]:
        assert "alternative" not in item and item["kind"] != "complete_task"


@pytest.mark.parametrize("title, message", [
    ("Mom's birthday plan", "finished mom's birthday plan, end it"), ("History of art", "done with the history of art, stop it"), ("Microeconomics notes", "finished micro notes, end it")])
def test_reviewed_names_that_do_fit_offer_both(db, timer, title, message):  # noqa: F811
    task = create_task(db, title)
    session = timer.start(task.id, 30, key()).active_session
    assert session is not None
    assert shown(say(db, message, WORST, timer=timer)) == [("finish_timer", "complete_task")]
    timer.control(session.id, "pause", expected_revision=session.revision, operation_id=key())
    assert shown(say(db, message, WORST, timer=timer)) == [("finish_timer", "complete_task")]  # A paused countdown is still the one meant.


@pytest.mark.parametrize("message", ["finished part of the assignment", "mark part of the assignment done", "I finished a part of my thanksgiving assignment"])
@pytest.mark.parametrize("running", [True, False])
def test_part_of_a_task_is_unfinished_even_when_the_model_says_complete(db, timer, message, running):  # noqa: F811
    task = create_task(db, PART_2)
    if running:
        timer.start(task.id, 30, key())
    named = message.split("finished ")[-1].removeprefix("mark ").removesuffix(" done")
    reply = say(db, message, [{"intent": "complete_task", "task": named, "complete": True}] * 3, timer=timer)
    assert not reply["proposals"] and "unfinished" in reply["answer"]


def test_a_title_that_says_part_of_can_still_be_completed(db):
    task = create_task(db, "Part of the assignment")
    reply = say(db, "finished part of the assignment", [{"intent": "complete_task", "task": "part of the assignment", "complete": True}])
    assert reply["proposals"][0]["arguments"]["task_id"] == task.id
