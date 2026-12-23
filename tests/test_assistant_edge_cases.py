"""Realistic wording with the wrong routes qwen3:8b returned on 2026-12-22: no wrong card, nothing saved before Apply."""
import asyncio
from datetime import date
import hashlib
import json

import pytest

from backend.domain.action_library import CANNOT, separate_items
from backend.domain.assistant import AssistantError, AssistantService
from backend.domain.assistant_actions import ActionConflict, apply_action, propose_action, undo_action
from backend.domain.errors import InvalidInput
from backend.domain.planning import create_placement, list_placements, move_placement, set_placement_time
from backend.domain.projects import create_project
from backend.domain.tasks import create_task, get_task, set_task_completion, update_task
from backend.domain.timer import TimerService
from backend.domain.weeks import close_week, preview_close
from tests.test_assistant import FakeProvider, rows
from tests.test_assistant_actions import key
from tests.test_timer import FakeClock

TODAY = date(2026, 12, 22)  # Tuesday
MON, WED, FRI = "2026-12-21", "2026-12-23", "2026-12-25"


@pytest.fixture(autouse=True)
def today(monkeypatch):
    import backend.domain.calendar as calendar
    monkeypatch.setattr(calendar, "application_today", lambda now=None: (TODAY, "America/Los_Angeles"))


@pytest.fixture
def timer(db):
    return TimerService(db, FakeClock())


@pytest.fixture
def lab(db):
    return create_task(db, "Lab report", project_id=create_project(db, "Biology").id)


def say(db, message, route=None, *, pending=None, timer=None):
    """One chat turn. Whatever the reply is, no table may change."""
    provider = FakeProvider(routes=[route] if route else [])
    before = rows(db)
    reply = asyncio.run(AssistantService(db, provider, timer).ask("fixture:local", message, pending=pending))
    assert rows(db) == before
    reply["model_calls"] = len(provider.route_messages) + len(provider.messages)
    return reply


def card(reply, kind):
    assert reply["kind"] == "proposal", reply["answer"]
    assert reply["proposals"][0]["kind"] == kind
    return reply["proposals"][0]


def pending_of(reply):
    assert reply["kind"] == "clarify" and not reply["proposals"], reply["answer"]
    return reply["clarification"]["pending"]


def close(db, week):
    close_week(db, week, preview_close(db, week).preview_token)


# 1
@pytest.mark.parametrize("message", ["take draft intro off today", "remove draft intro from friday", "unplan draft intro",
                                     "I didn't finish draft intro", "draft intro looks good"])
def test_completion_needs_completion_words(db, message):
    create_task(db, "Draft intro")
    reply = say(db, message, {"intent": "complete_task", "task": "draft intro", "complete": True})
    assert reply["kind"] == "unsupported" and not reply["proposals"]
    if "today" in message or "friday" in message:
        assert reply["answer"] == CANNOT["take_off"] and "Plan" in reply["answer"]


@pytest.mark.parametrize("message", ["mark draft intro done", "check off draft intro", "I submitted draft intro", "finished draft intro"])
def test_completion_words_still_complete(db, message):
    task = create_task(db, "Draft intro")
    proposal = card(say(db, message, {"intent": "complete_task", "task": "draft intro"}), "complete_task")
    assert proposal["arguments"] == {"task_id": task.id, "complete": True}


def test_other_intents_need_matching_words(db, timer, lab):
    for message, route in (("delete lab report", {"intent": "update_task", "task": "lab report"}),
                           ("lab report looks long", {"intent": "start_timer", "task": "lab report"}),
                           ("create a new project called Chemistry", {"intent": "create_task", "title": "Chemistry"}),
                           ("move lab report to biology", {"intent": "assign_task_date", "task": "lab report"})):
        reply = say(db, message, route, timer=timer)
        assert reply["kind"] == "unsupported" and not reply["proposals"], message


# 2
def test_pronouns_and_close_spellings_never_become_a_card(db, lab):
    create_task(db, "Citations")
    it = say(db, "move it to friday", {"intent": "assign_task_date", "task": "it", "date": "friday"})
    assert "which task" in it["answer"] and pending_of(it)["slots"]["task"] is None
    typo = say(db, "move lab reprot to friday", {"intent": "assign_task_date", "task": "lab reprot", "date": "friday"})
    assert "I couldn't find “lab reprot”. Did you mean one of these?" in typo["answer"]
    assert [c["value"] for c in typo["clarification"]["choices"]["task_id"]] == [lab.id]
    assert card(say(db, "yes", pending=pending_of(typo)), "assign_task_date")["arguments"]["task_id"] == lab.id


# 3
MOVE = {"intent": "assign_task_date", "task": "lab report", "date": "friday"}


@pytest.mark.parametrize("route", [MOVE, {"intent": "update_task", "task": "lab report", "deadline": "friday"}])
def test_move_changes_the_planned_day_and_undo_moves_it_back(db, lab, route):
    placed = create_placement(db, lab.id, MON)
    set_placement_time(db, placed.id, "18:00")
    proposal = card(say(db, "move lab report to friday", route), "assign_task_date")
    assert proposal["summary"] == 'Move "Lab report" (Biology) from Mon 2026-12-21 to Fri 2026-12-25'
    assert proposal["arguments"] == {"task_id": lab.id, "date": FRI, "placement_id": placed.id}
    assert proposal["expected"]["placements"] == {placed.id: 2}
    op, undo = key(), key()
    applied = apply_action(db, None, proposal, op)
    assert applied["summary"] == proposal["summary"]
    assert [(p.id, str(p.planned_date), p.start_time) for p in list_placements(db)] == [(placed.id, FRI, "18:00")]
    before = rows(db)
    assert apply_action(db, None, proposal, op) == {**applied, "replayed": True} and rows(db) == before
    undo_action(db, op, undo)
    assert [(p.id, str(p.planned_date), p.start_time) for p in list_placements(db)] == [(placed.id, MON, "18:00")]
    assert undo_action(db, op, undo)["replayed"]


def test_stale_or_incomplete_move_changes_nothing(db, lab):
    placed = create_placement(db, lab.id, MON)
    proposal = propose_action(db, None, "assign_task_date", {"task_id": lab.id, "date": FRI, "placement_id": placed.id})
    move_placement(db, placed.id, WED)
    other = create_task(db, "Other")
    before = rows(db)
    with pytest.raises(ActionConflict, match="planned day changed"):
        apply_action(db, None, proposal, key())
    with pytest.raises(InvalidInput, match="reviewed planned day"):
        apply_action(db, None, {**proposal, "expected": {**proposal["expected"], "placements": {}}}, key())
    with pytest.raises(InvalidInput, match="different task"):
        propose_action(db, None, "assign_task_date", {"task_id": other.id, "date": FRI, "placement_id": placed.id})
    assert rows(db) == before


def test_undo_of_a_move_respects_later_changes_and_closed_weeks(db, lab):
    first = create_placement(db, lab.id, MON)
    op = key()
    apply_action(db, None, propose_action(db, None, "assign_task_date", {"task_id": lab.id, "date": FRI, "placement_id": first.id}), op)
    move_placement(db, first.id, WED)
    before = rows(db)
    with pytest.raises(ActionConflict, match="changed after this action"):
        undo_action(db, op, key())
    assert rows(db) == before

    essay = create_task(db, "Essay")
    old = create_placement(db, essay.id, "2026-12-15")
    moved = key()
    apply_action(db, None, propose_action(db, None, "assign_task_date", {"task_id": essay.id, "date": FRI, "placement_id": old.id}), moved)
    close(db, "2026-12-14")
    before = rows(db)
    with pytest.raises(InvalidInput, match="closed"):
        undo_action(db, moved, key())
    assert rows(db) == before
    with pytest.raises(InvalidInput, match="closed"):
        propose_action(db, None, "assign_task_date", {"task_id": essay.id, "date": "2026-12-16", "placement_id": old.id})


def test_move_with_several_none_or_the_same_day(db, lab):
    route = dict(MOVE)
    none = card(say(db, "move lab report to friday", route), "assign_task_date")
    assert none["summary"].startswith("Plan ") and "placement_id" not in none["arguments"]
    monday = create_placement(db, lab.id, MON)
    wednesday = create_placement(db, lab.id, WED)
    asked = say(db, "move lab report to friday", route)
    assert "Which day should move to Fri 2026-12-25?" in asked["answer"] and asked["clarification"]["choices"] is None
    pending = pending_of(asked)
    for answer, placement in (("monday", monday), ("the second one", wednesday)):
        assert card(say(db, answer, pending=pending), "assign_task_date")["arguments"]["placement_id"] == placement.id
    assert "isn't planned on" in say(db, "sunday", pending=pending)["answer"]
    stated = say(db, "move lab report from wednesday to friday", {**route, "date": "wednesday"})
    assert card(stated, "assign_task_date")["arguments"] == {"task_id": lab.id, "date": FRI, "placement_id": wednesday.id}
    same = say(db, "move lab report to wednesday", {**route, "date": "wednesday"})
    assert same["kind"] == "blocked" and "already planned" in same["answer"]


def test_plan_wording_adds_a_day_and_says_the_other_stays(db, lab):
    create_placement(db, lab.id, MON)
    proposal = card(say(db, "plan lab report on friday", MOVE), "assign_task_date")
    assert proposal["summary"].endswith("on Fri 2026-12-25; it also stays planned on Mon 2026-12-21")
    apply_action(db, None, proposal, key())
    assert [str(p.planned_date) for p in list_placements(db)] == [MON, FRI]


def test_fingerprint_of_existing_requests_is_unchanged(db, lab):
    proposal = propose_action(db, None, "assign_task_date", {"task_id": lab.id, "date": FRI})
    assert proposal["arguments"] == {"task_id": lab.id, "date": FRI} and "placements" not in proposal["expected"]
    op = key()
    apply_action(db, None, proposal, op)
    # The exact body hashed before moves existed.
    body = {"kind": "assign_task_date", "arguments": {"task_id": lab.id, "date": FRI},
            "expected": {"tasks": {lab.id: lab.revision}, "session_id": None, "session_revision": None, "preview_token": None}}
    old = hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    with db.read() as conn:
        assert conn.execute("SELECT fingerprint FROM assistant_actions WHERE operation_id = ?", (op,)).fetchone()[0] == old


# 4
def test_one_task_never_becomes_a_week_carryover(db):
    task = create_task(db, "Groceries")
    for message in ("push groceries to next week", "carry over groceries to next week"):
        reply = say(db, message, {"intent": "carry_over_week"})
        assert "Which day next week" in reply["answer"]
        assert reply["route"]["intent"] == "assign_task_date" and pending_of(reply)["slots"]["task_id"] == task.id
    vague = say(db, "push stuff to next week", {"intent": "carry_over_week"})
    assert vague["route"]["intent"] == "assign_task_date" and vague["kind"] == "clarify"
    week = say(db, "carry over this week's unfinished work", {"intent": "carry_over_week"})
    assert week["route"]["intent"] == "carry_over_week" and "still open" in week["answer"]


# 5
def test_imperative_planning_is_not_a_question(db):
    task = create_task(db, "Groceries")
    route = {"intent": "question", "topic": "plan"}
    bare = say(db, "plan groceries", route)
    assert "Which date" in bare["answer"] and pending_of(bare)["slots"]["task_id"] == task.id
    assert card(say(db, "plan groceries in 3 days", route), "assign_task_date")["arguments"] == {"task_id": task.id, "date": FRI}
    for question in ("plan for friday?", "what's my plan"):
        assert say(db, question, route)["kind"] == "answer"


# 6
def test_clearing_fields(db, lab):
    update_task(db, lab.id, deadline="2026-12-30", notes="old", estimate_minutes=30)
    for message, field in (("remove the deadline from lab report", "deadline"), ("clear the notes on lab report", "notes"),
                           ("remove lab report's estimate", "estimate_minutes")):
        proposal = card(say(db, message, {"intent": "unsupported"}), "update_task")
        assert proposal["arguments"] == {"task_id": lab.id, field: None} and "cleared" in proposal["summary"]
    op = key()
    apply_action(db, None, proposal, op)
    assert get_task(db, lab.id).estimate_minutes is None
    undo_action(db, op, key())
    assert get_task(db, lab.id).estimate_minutes == 30
    update_task(db, lab.id, deadline=None)
    assert "has no deadline" in say(db, "remove the deadline from lab report", {"intent": "unsupported"})["answer"]


def test_notes_are_added_or_replaced_as_asked(db):
    task = create_task(db, "Groceries", notes="bread")
    added = card(say(db, "add a note to groceries: oat milk and eggs", {"intent": "create_task", "title": "oat milk and eggs"}), "update_task")
    assert added["arguments"]["notes"] == "bread\noat milk and eggs" and "existing notes are kept" in added["summary"]
    applied = apply_action(db, None, added, key())
    assert applied["summary"] == added["summary"]
    replaced = card(say(db, "change the notes on groceries to oat milk", {"intent": "update_task", "task": "groceries", "notes": "oat milk"}), "update_task")
    assert replaced["arguments"]["notes"] == "oat milk" and "replaces the existing notes" in replaced["summary"]
    update_task(db, task.id, notes="n" * 1995)
    full = say(db, "add a note to groceries: oat milk", {"intent": "update_task", "task": "groceries", "notes": "oat milk"})
    assert full["kind"] == "blocked" and "2,000" in full["answer"]


def test_an_edit_continues_across_short_answers(db, lab):
    first = pending_of(say(db, "change lab report", {"intent": "update_task", "task": "lab report"}))
    done = card(say(db, "deadline to friday", {"intent": "assign_task_date", "date": "friday"}, pending=first), "update_task")
    assert done["arguments"] == {"task_id": lab.id, "deadline": FRI}
    named = say(db, "deadline", {"intent": "other"}, pending=first)
    assert "new deadline" in named["answer"]
    assert card(say(db, "friday", {"intent": "question"}, pending=pending_of(named)), "update_task")["arguments"]["deadline"] == FRI


# 7
@pytest.mark.parametrize("words,minutes", [("for 45m", 45), ("for half an hour", 30), ("for 1h 30m", 90), ("for 30'", 30), ("pomodoro", 25)])
def test_stated_duration_wins(db, timer, words, minutes):
    task = create_task(db, "Math 55")
    for wrong in ({}, {"duration_minutes": 55}):
        reply = say(db, f"start math 55 {words}", {"intent": "start_timer", "task": "math 55", **wrong}, timer=timer)
        assert card(reply, "start_timer")["arguments"] == {"task_id": task.id, "duration_minutes": minutes}


def test_a_number_in_the_title_is_not_a_duration(db, timer):
    create_task(db, "Math 55")
    reply = say(db, "start math 55", {"intent": "start_timer", "task": "math 55", "duration_minutes": 55}, timer=timer)
    assert reply["kind"] == "clarify" and "How many minutes" in reply["answer"]


def test_duration_over_the_limit_says_so(db, timer):
    create_task(db, "Math")
    reply = say(db, "start math for 4 hours", {"intent": "start_timer", "task": "math"}, timer=timer)
    assert reply["kind"] == "clarify" and "180 minutes at most" in reply["answer"]


# 8
def test_days_come_from_the_users_words(db):
    create_task(db, "Groceries")
    route = {"intent": "assign_task_date", "task": "groceries"}
    for message, copied, expected in (("plan groceries next friday", "friday", "2027-01-01"), ("plan groceries tomorrow", None, WED)):
        assert card(say(db, message, {**route, "date": copied}), "assign_task_date")["arguments"]["date"] == expected
    assert "Saturday, December 26, or Sunday" in say(db, "plan groceries this weekend", {**route, "date": "this weekend"})["answer"]
    assert "January 5" in say(db, "plan groceries on 1/5", {**route, "date": "1/5"})["answer"]
    for past in ("yesterday", MON):
        reply = say(db, f"plan groceries {past}", {**route, "date": past})
        assert reply["kind"] == "clarify" and "already passed" in reply["answer"]
    due = card(say(db, "add essay by friday", {"intent": "create_task", "title": "essay", "date": "friday"}), "create_task")
    assert due["arguments"] == {"title": "essay", "deadline": FRI}


# 9
def test_a_dropped_clock_time_is_mentioned(db):
    reply = say(db, "add gym at 6pm today", {"intent": "create_task", "title": "gym", "date": "today"})
    assert card(reply, "create_task")["arguments"] == {"title": "gym", "planned_date": "2026-12-22"}
    assert "Chat saves the day but not 6pm; set the time in Plan." in reply["answer"]


# 10
def test_several_things_to_add_are_listed_not_guessed(db):
    reply = say(db, "add buy milk, call dentist and pay rent", {"intent": "create_task", "title": "buy milk", "project": "pay rent"})
    assert reply["kind"] == "unsupported" and "one task at a time" in reply["answer"]
    assert "“Add buy milk”, “Add call dentist”, “Add pay rent”" in reply["answer"]
    for single in ("add Read chapters 3, 4 and 5", "add Mac and cheese", 'add "buy milk and call mom"',
                   "Create Outline and plan it on Friday", "Add Lab report on Monday, Nov 16 due Nov 20 in Biology"):
        assert separate_items(single) == [], single


# 11
def test_duplicate_title_is_mentioned(db, lab):
    reply = say(db, "add lab report", {"intent": "create_task", "title": "lab report"})
    assert card(reply, "create_task") and "You already have “Lab report” in Biology." in reply["answer"]


# 12
@pytest.fixture
def reading(db):
    create_task(db, "Reading")
    history = create_task(db, "Reading", project_id=create_project(db, "History").id)
    reply = say(db, "complete Reading", {"intent": "complete_task", "task": "Reading"})
    order = [c["value"] for c in reply["clarification"]["choices"]["task_id"]]
    return history, order, pending_of(reply)


def test_choices_are_answered_in_words_without_the_model(db, reading):
    history, order, pending = reading
    for answer, expected in (("the history one", history.id), ("2", order[1]), ("the first one", order[0])):
        reply = say(db, answer, pending=pending)
        assert reply["model_calls"] == 0 and card(reply, "complete_task")["arguments"]["task_id"] == expected
    both = say(db, "both", pending=pending)
    assert "one at a time" in both["answer"] and len(both["clarification"]["choices"]["task_id"]) == 2


def test_cancel_and_a_new_request(db, timer, reading):
    _, _, pending = reading
    math = create_task(db, "Math")
    cancelled = say(db, "never mind", pending=pending)
    assert cancelled["kind"] == "answer" and cancelled["answer"] == "OK, cancelled. Nothing was changed."
    assert cancelled["clarification"] is None and cancelled["model_calls"] == 0
    assert say(db, "never mind")["answer"] == "Nothing is waiting."
    fresh = say(db, "start math for 45 minutes", {"intent": "start_timer", "task": "math", "duration_minutes": 45}, pending=pending, timer=timer)
    assert card(fresh, "start_timer")["arguments"]["task_id"] == math.id


def test_tampered_pending_details_are_revalidated(db, lab):
    create_placement(db, lab.id, MON)
    create_placement(db, lab.id, WED)
    base = {"task_id": lab.id, "date": FRI, "moving": True}
    for source in ("not a day", "2026-12-24"):
        reply = say(db, "x", {"intent": "other"}, pending={"intent": "assign_task_date", "slots": {**base, "from_date": source}})
        assert reply["kind"] in ("clarify", "answer") and not reply["proposals"]
    for bad in ({"placement_id": "x"}, {"clear": ["project_id"]}, {"field": "completed_at"}):
        with pytest.raises(AssistantError) as raised:
            say(db, "friday", pending={"intent": "update_task", "slots": bad})
        assert raised.value.code == "assistant_pending"
    title = say(db, "x", {"intent": "update_task"}, pending={"intent": "update_task", "slots": {"task_id": lab.id, "clear": ["title"]}})
    assert not title["proposals"]


# 13
def test_short_messages_and_unsupported_changes_name_where_to_go(db, lab):
    for message, words in (("undo that", "Undo on its card"), ("thanks!", "You're welcome."), ("what can you do", "Every change waits")):
        reply = say(db, message)
        assert reply["kind"] == "answer" and words in reply["answer"] and reply["model_calls"] == 0
    for message, screen in (("delete lab report", "Projects"), ("take lab report off friday", "Plan"), ("fix my streak", "Stats"),
                            ("create a new project called Art", "Projects"), ("put this in my inbox", "What should I save?"), ("forward my inbox to Ana", "open Inbox"),
                            ("email my teacher", "Settings"), ("buy a tree", "help")):
        reply = say(db, message, {"intent": "unsupported"})
        assert reply["kind"] == "unsupported" and screen in reply["answer"] and len(reply["answer"]) < 160, message


# 14
def test_questions_receive_the_timer(db, timer, monkeypatch):
    from backend.domain import assistant
    seen = {}

    def answer(*args, **kwargs):
        seen.update(kwargs)
        return assistant.study_answer(db, include_plan=False, now=kwargs["now"])
    monkeypatch.setattr(assistant, "direct_answer", answer)
    say(db, "how much time is left?", {"intent": "question"}, timer=timer)
    assert seen["timer"] is timer


# 15. Repairs after the second real-model run.
@pytest.fixture
def title_asked(db):
    return pending_of(say(db, "add a task", {"intent": "create_task"}))


def test_a_reply_to_the_title_question_is_the_title(db, title_asked):
    biology = create_project(db, "Biology")
    for message, expected in (
            ("Physics worksheet", {"title": "Physics worksheet"}),
            ("Physics worksheet due friday", {"title": "Physics worksheet", "deadline": FRI}),
            ("Physics worksheet friday in Biology", {"title": "Physics worksheet", "project_id": biology.id, "planned_date": FRI}),
            ("Read under pressure", {"title": "Read under pressure"}),
            ("Finish lab writeup", {"title": "Finish lab writeup"})):
        reply = say(db, message, pending=title_asked)
        assert reply["model_calls"] == 0 and card(reply, "create_task")["arguments"] == expected


def test_a_question_or_cancel_is_never_the_title(db, title_asked):
    question = say(db, "what's due today?", {"intent": "question", "topic": "tasks"}, pending=title_asked)
    assert question["kind"] == "answer" and question["clarification"]["pending"] == title_asked
    assert say(db, "cancel", pending=title_asked)["answer"] == "OK, cancelled. Nothing was changed."
    assert not say(db, "yes", {"intent": "other"}, pending=title_asked)["proposals"]


def test_a_title_reply_that_starts_with_a_command_is_read_as_a_new_request(db, title_asked, timer):
    """"Start Biology outline" could be a title or a countdown. It is read as a request: that leads to a
    question here, while taking it as a title would offer a task nobody asked for."""
    reply = say(db, "Start Biology outline", {"intent": "start_timer", "task": "Biology outline"}, pending=title_asked, timer=timer)
    assert reply["kind"] == "clarify" and not reply["proposals"] and "couldn't find a task" in reply["answer"]


def test_a_reply_naming_the_task_continues_the_request(db, lab, timer):
    groceries = create_task(db, "Groceries")
    moving = pending_of(say(db, "move it to friday", {"intent": "assign_task_date", "task": "it", "date": "friday"}))
    for message in ("lab report", "for the lab report"):
        reply = say(db, message, pending=moving)
        assert reply["model_calls"] == 0 and card(reply, "assign_task_date")["arguments"] == {"task_id": lab.id, "date": FRI}
    close_spelling = say(db, "lab reprot", pending=moving)
    assert pending_of(close_spelling) and len(close_spelling["clarification"]["choices"]["task_id"]) == 1
    unknown = say(db, "chemistry", pending=moving)
    assert unknown["route"]["intent"] == "assign_task_date" and "couldn't find" in unknown["answer"]
    create_task(db, "Lab report")
    assert len(say(db, "lab report", pending=moving)["clarification"]["choices"]["task_id"]) == 2

    starting = pending_of(say(db, "start timer", {"intent": "start_timer"}, timer=timer))
    assert "How many minutes" in say(db, "groceries", pending=starting, timer=timer)["answer"]
    timed = card(say(db, "groceries for 25 minutes", pending=starting, timer=timer), "start_timer")
    assert timed["arguments"] == {"task_id": groceries.id, "duration_minutes": 25}
    fresh = say(db, "plan groceries tomorrow", {"intent": "assign_task_date", "task": "groceries", "date": "tomorrow"}, pending=starting)
    assert card(fresh, "assign_task_date")["arguments"] == {"task_id": groceries.id, "date": WED}


def test_turning_down_every_choice_cancels(db, reading):
    for message in ("neither", "none", "none of them", "none of these"):
        reply = say(db, message, pending=reading[2])
        assert reply["clarification"] is None and reply["answer"].startswith("OK, cancelled") and reply["model_calls"] == 0


def test_finishing_a_task_is_not_finishing_the_countdown(db, lab, timer):
    cards = create_task(db, "Flashcards")
    set_task_completion(db, cards.id, True)
    done = say(db, "just finished flashcards", {"intent": "finish_timer", "task": "flashcards"}, timer=timer)
    assert done["kind"] == "blocked" and "already complete" in done["answer"]
    typo = say(db, "finish lab reprot", {"intent": "finish_timer"}, timer=timer)
    assert [c["value"] for c in typo["clarification"]["choices"]["task_id"]] == [lab.id]
    timer.start(lab.id, 30, key())
    proposal = card(say(db, "done with lab report", {"intent": "finish_timer", "task": "lab report"}, timer=timer), "complete_task")
    assert proposal["arguments"]["task_id"] == lab.id and "timer" in proposal["summary"]
    for message, intent in (("finish the timer", "finish_timer"), ("stop the countdown", "finish_timer"), ("finish the session", "complete_task")):
        card(say(db, message, {"intent": intent}, timer=timer), "finish_timer")


def test_existing_work_is_changed_not_created_again(db):
    groceries, read = create_task(db, "Groceries"), create_task(db, "Reading")
    tonight = {"intent": "create_task", "title": "groceries", "date": "tonight"}
    assert card(say(db, "do groceries tonight", tonight), "assign_task_date")["arguments"] == {"task_id": groceries.id, "date": "2026-12-22"}
    due = say(db, "make reading due friday", {"intent": "create_task", "title": "make reading", "deadline": "friday"})
    assert card(due, "update_task")["arguments"] == {"task_id": read.id, "deadline": FRI}
    card(say(db, "add groceries tonight", tonight), "create_task")
    card(say(db, "do laundry tonight", {**tonight, "title": "laundry"}), "create_task")
    set_task_completion(db, groceries.id, True)
    card(say(db, "do groceries tonight", tonight), "create_task")


def test_bump_moves_and_a_past_day_is_refused(db, lab):
    placed = create_placement(db, lab.id, MON)
    for message in ("bump lab report to friday", "push back lab report to friday"):
        assert card(say(db, message, {"intent": "unsupported"}), "assign_task_date")["arguments"]["placement_id"] == placed.id
    for message in ("plan lab report yesterday", "plan chemistry yesterday"):
        reply = say(db, message, {"intent": "question", "topic": "plan"})
        assert reply["kind"] == "clarify" and "past days can't be planned" in reply["answer"] and "Which date" in reply["answer"]
    assert say(db, "plan for yesterday", {"intent": "question", "topic": "plan"})["kind"] == "answer"


def test_skipping_and_many_tasks_are_explained(db, lab):
    create_project(db, "History")
    for message in ("skip lab report today", "I won't do lab report today"):
        assert say(db, message)["answer"] == CANNOT["take_off"]
    for message in ("mark everything done", "mark all history tasks complete", "complete all my tasks", "reschedule everything today to tomorrow"):
        reply = say(db, message)
        assert reply["kind"] == "unsupported" and reply["answer"] == CANNOT["many"], message
    named = create_task(db, "All tasks review")
    assert card(say(db, "finish all tasks review", {"intent": "complete_task", "task": "all tasks review"}),
                "complete_task")["arguments"]["task_id"] == named.id


def test_a_misfiled_question_is_still_answered_in_code(db, lab):
    for message, words in (("what's my streak", "Stats"), ("when am I free tomorrow", "did not check your calendar"),
                           ("is lab report done", "is not complete")):
        for intent in ("unsupported", "other"):
            reply = say(db, message, {"intent": intent})
            assert reply["kind"] == "answer" and words in reply["answer"] and reply["model_calls"] == 1


def test_deadlines_are_extended_in_code(db, lab):
    update_task(db, lab.id, deadline="2026-12-28")
    for message, route, expected in (
            ("push the lab report deadline by a week", {"intent": "assign_task_date", "task": "lab report", "date": "a week"}, "2027-01-04"),
            ("extend lab report by 3 days", {"intent": "update_task", "task": "lab report", "deadline": "3 days"}, "2026-12-31"),
            ("extend lab report to jan 10", {"intent": "assign_task_date", "task": "lab report", "date": "jan 10"}, "2027-01-10")):
        assert card(say(db, message, route), "update_task")["arguments"] == {"task_id": lab.id, "deadline": expected}
    other = create_task(db, "Lab report", project_id=create_project(db, "History").id, deadline=FRI)
    asked = pending_of(say(db, "extend lab report by 3 days", {"intent": "update_task"}))
    assert card(say(db, "the history one", pending=asked), "update_task")["arguments"] == {"task_id": other.id, "deadline": "2026-12-28"}
    none = create_task(db, "Groceries")
    missing = say(db, "extend groceries by 3 days", {"intent": "update_task", "task": "groceries"})
    assert "no deadline" in missing["answer"]
    assert card(say(db, "friday", {"intent": "other"}, pending=pending_of(missing)), "update_task")["arguments"] == {"task_id": none.id, "deadline": FRI}


def test_advice_uses_the_users_words(db):
    create_task(db, "Draft intro")
    reply = say(db, "draft intro looks good", {"intent": "complete_task", "task": "draft intro"})
    assert "“Mark draft intro complete”" in reply["answer"]
    for message, route in (("help", None), ("undo", None), ("I didn't finish draft intro", {"intent": "complete_task", "task": "draft intro"})):
        assert "Essay" not in say(db, message, route)["answer"]


# 16. Wrong cards. Each row: the message, the router's wrong guess, and the only card allowed (None: no card).
ESSAY_DONE = {"intent": "complete_task", "task": "essay", "complete": True}
ESSAY_FRIDAY = {"intent": "assign_task_date", "task": "essay", "date": "friday"}
EDIT_FRIDAY, EDIT_30 = {"intent": "update_task", "deadline": "friday"}, {"intent": "update_task", "estimate_minutes": 30}
SUNDAY_LAB = ("assign_task_date", {"task_id": "Lab report", "date": "2026-12-27"})
COMPLETED = ("complete_task", {"task_id": "Essay", "complete": True})
PLANNED = ("assign_task_date", {"task_id": "Essay", "date": FRI})
DRAFT_DUE = ("update_task", {"task_id": "Draft intro", "deadline": FRI})
JAN_5 = ("update_task", {"task_id": "Essay", "deadline": "2027-01-05"})


def create(title, **details):
    return {"intent": "create_task", "title": title, **details}


SINGLE = [
    # Negation
    ("don't mark essay complete", ESSAY_DONE, None),
    ("don't move essay to friday", ESSAY_FRIDAY, None),
    ("I don't want to move essay to friday", ESSAY_FRIDAY, None),
    ("don't add groceries", create("groceries"), None),
    ("don't start essay for 20 minutes", {"intent": "start_timer", "task": "essay", "duration_minutes": 20}, None),
    ("I won't start essay for 20 minutes", {"intent": "start_timer", "task": "essay", "duration_minutes": 20}, None),
    ("don't forget to add milk", create("milk"), ("create_task", {"title": "milk"})),
    ("add Don't Panic review", create("Don't Panic review"), ("create_task", {"title": "Don't Panic review"})),
    ("I can't finish essay today, move it to friday", ESSAY_FRIDAY, PLANNED),
    # Not finished
    *((message, ESSAY_DONE, None) for message in (
        "essay is done tomorrow", "mark essay done, never mind", "mark essay done except the intro", "mark essay done after class",
        "I'm almost done with the essay", "half done with essay", "essay is nearly finished", "the essay won't be done by friday",
        "remind me to finish essay", "I should finish the essay today", "mark essay as in progress", "finish essay tomorrow",
        "let's finish the essay", "my partner finished the essay", "mark essay and lab report done")),
    ("I'm almost done with the essay", {"intent": "finish_timer", "task": "essay"}, None),
    *((message, ESSAY_DONE, COMPLETED) for message in (
        "mark essay done", "I finished the essay", "essay is done", "can you mark essay complete?", "complete essay", "handed in the essay",
        "mark essay done monday", "mark essay done on monday", "mark essay done, I finished it monday")),
    # Field and date
    ("set essay deadline to friday", ESSAY_FRIDAY, ("update_task", {"task_id": "Essay", "deadline": FRI})),
    ("change the deadline of essay from monday to friday", {"intent": "update_task", "task": "essay", "deadline": "monday"},
     ("update_task", {"task_id": "Essay", "deadline": FRI})),
    ("essay due jan 5 not friday", {"intent": "update_task", "task": "essay", "deadline": "friday"}, JAN_5),
    ("essay due jan 5 not friday", ESSAY_FRIDAY, JAN_5),
    ("essay due jan 5 not friday", create("essay", deadline="jan 5"), JAN_5),
    ("plan essay anytime except friday", ESSAY_FRIDAY, None),
    ("plan essay friday or saturday", ESSAY_FRIDAY, None),
    ("move essay to friday or saturday", ESSAY_FRIDAY, None),
    ("move essay from friday", ESSAY_FRIDAY, None),
    ("push essay to the 5th or 6th", {**ESSAY_FRIDAY, "date": "5th"}, None),
    ("plan essay for today at 5 and lab report tomorrow", {**ESSAY_FRIDAY, "date": "today"}, None),
    ("add milk friday or saturday", create("milk", date="friday"), None),
    ("add milk before friday", create("milk", date="friday"), None),
    ("add milk monday due friday", create("milk", date="monday"),
     ("create_task", {"title": "milk", "planned_date": "2026-12-28", "deadline": FRI})),
    ("move essay to sunday instead of friday", ESSAY_FRIDAY, ("assign_task_date", {"task_id": "Essay", "date": "2026-12-27"})),
    # A longer name than the matched title
    ("mark psych essay done", ESSAY_DONE, None),
    ("plan psych essay friday", ESSAY_FRIDAY, None),
    *((message, ESSAY_DONE, COMPLETED) for message in ("mark the history essay done", "mark my essay done", "mark essay task done")),
    # Advice, reports and polite requests
    ("should I move essay to friday?", ESSAY_FRIDAY, None),
    ("my prof moved the essay to friday", ESSAY_FRIDAY, None),
    *((message, ESSAY_FRIDAY, PLANNED) for message in (
        "can you move essay to friday?", "could you move essay to friday", "would you move essay to friday")),
    *(("can we do the lab report on sunday instead", route, SUNDAY_LAB) for route in (
        create("lab report", date="sunday"), {"intent": "assign_task_date", "task": "lab report", "date": "sunday"},
        {"intent": "question", "topic": "plan"})),
    # A countdown starts now
    ("start essay in 10 minutes", {"intent": "start_timer", "task": "essay", "duration_minutes": 10}, None),
    ("start essay tomorrow for 30 minutes", {"intent": "start_timer", "task": "essay", "duration_minutes": 30}, None),
    # Projects
    ("add quiz in Bio project due friday", create("quiz", project="chem", deadline="friday"), None),
    ("add quiz in Art project", create("quiz"), None),
    # Questions are not bulk changes
    *((message, {"intent": "question", "topic": "tasks"}, None) for message in (
        "Check the remained tasks", "check my tasks", "bring up my tasks", "I can't get to work on friday, what is planned")),
    # Existing work
    *(("finish the draft intro by friday", route, DRAFT_DUE) for route in (
        create("draft intro", deadline="friday"), {"intent": "complete_task", "task": "draft intro"},
        {"intent": "assign_task_date", "task": "draft intro", "date": "friday"}, {"intent": "update_task", "task": "draft intro", "deadline": "friday"})),
    ("I need to do groceries tomorrow", create("groceries", date="tomorrow"), ("assign_task_date", {"task_id": "Groceries", "date": WED})),
    ("I need to call mom tomorrow", create("call mom", date="tomorrow"), ("create_task", {"title": "call mom", "planned_date": WED})),
    # Clearing
    *((message, {"intent": "update_task", "task": "reading"}, ("update_task", {"task_id": "Reading", "deadline": None})) for message in (
        "no deadline for reading", "remove the deadline from reading", "remove reading deadline")),
]

ASK_DEADLINE = ("change the deadline of essay", {"intent": "update_task", "task": "essay"})
ASK_ESTIMATE = ("change the estimate of essay", {"intent": "update_task", "task": "essay"})
ASK_TITLE, ASK_RENAME = ("add a task", {"intent": "create_task"}), ("rename groceries", {"intent": "unsupported"})
MOVE_IT = ("move it to friday", {"intent": "assign_task_date", "task": "it", "date": "friday"})
OTHER = {"intent": "other"}
# Each row: the turns before the reply, the reply, the router's guess for it, and the only card allowed.
REPLIES = [
    *(row for asked in (ASK_DEADLINE, ASK_ESTIMATE) for row in (
        ([asked], "plan groceries on friday", EDIT_FRIDAY, ("assign_task_date", {"task_id": "Groceries", "date": FRI})),
        ([asked], "add milk friday", EDIT_FRIDAY, None),
        ([asked], "I finished groceries on friday", EDIT_FRIDAY, ("complete_task", {"task_id": "Groceries", "complete": True})),
        ([asked], "start lab report for 30 minutes", EDIT_30, ("start_timer", {"task_id": "Lab report", "duration_minutes": 30})),
        ([asked], "call mom friday", EDIT_FRIDAY, None))),
    ([ASK_DEADLINE], "make it friday", OTHER, ("update_task", {"task_id": "Essay", "deadline": FRI})),
    ([ASK_ESTIMATE], "45 minutes", OTHER, ("update_task", {"task_id": "Essay", "estimate_minutes": 45})),
    ([MOVE_IT], "lab report on monday", None, ("assign_task_date", {"task_id": "Lab report", "date": "2026-12-28"})),
    ([MOVE_IT], "the groceries one", None, ("assign_task_date", {"task_id": "Groceries", "date": FRI})),
    *(([asked], reply, create(reply), None) for asked in (ASK_TITLE, ASK_RENAME) for reply in ("hmm let me think", "no wait", "thanks but no")),
    *(([asked], "I finished the essay", create("I finished the essay"), COMPLETED) for asked in (ASK_TITLE, ASK_RENAME)),
    ([ASK_RENAME], "Weekly shop", create("Weekly shop"), ("update_task", {"task_id": "Groceries", "title": "Weekly shop"})),
    ([("mark psych essay done", ESSAY_DONE)], "yes", None, COMPLETED),
    ([("start essay in 10 minutes", {"intent": "start_timer", "task": "essay", "duration_minutes": 10})], "30", OTHER,
     ("start_timer", {"task_id": "Essay", "duration_minutes": 30})),
    ([("plan lab report", {"intent": "assign_task_date", "task": "lab report"}), ("next weekend", OTHER)], "saturday", OTHER,
     ("assign_task_date", {"task_id": "Lab report", "date": "2027-01-02"})),
    ([("push groceries to next week", {"intent": "assign_task_date", "task": "groceries", "date": "next week"})], "wednesday", OTHER,
     ("assign_task_date", {"task_id": "Groceries", "date": "2026-12-30"})),
    ([("plan essay friday or saturday", ESSAY_FRIDAY)], "saturday", OTHER, ("assign_task_date", {"task_id": "Essay", "date": "2026-12-26"})),
    ([("add milk due friday or saturday", create("milk", deadline="friday"))], "saturday", OTHER,
     ("create_task", {"title": "milk", "deadline": "2026-12-26"})),
    ([ASK_DEADLINE], "no deadline", {"intent": "update_task"}, ("update_task", {"task_id": "Essay", "deadline": None})),
]


def desk_tasks(db):
    """The records the two tables above are written against, by title."""
    history, biology = create_project(db, "History"), create_project(db, "Biology")
    made = [create_task(db, "Essay", project_id=history.id, deadline="2026-12-30"), create_task(db, "Lab report", project_id=biology.id),
            create_task(db, "Groceries"), create_task(db, "Draft intro"), create_task(db, "Reading", deadline="2026-12-30")]
    return {task.id: task.title for task in made}


def shown_card(reply, titles):
    """The proposed change with the task's title instead of its ID; None when nothing is proposed."""
    if not reply["proposals"]:
        return None
    proposal = reply["proposals"][0]
    return proposal["kind"], {name: titles.get(value, value) if name == "task_id" else value for name, value in proposal["arguments"].items()}


@pytest.mark.parametrize("message,route,expected", SINGLE)
def test_only_the_change_the_words_ask_for_becomes_a_card(db, timer, message, route, expected):
    titles = desk_tasks(db)
    reply = say(db, message, route, timer=timer)
    assert shown_card(reply, titles) == expected, reply["answer"]


@pytest.mark.parametrize("turns,message,route,expected", REPLIES)
def test_a_reply_answers_only_the_question_it_fits(db, timer, turns, message, route, expected):
    titles, pending = desk_tasks(db), None
    for asked, guess in turns:
        pending = pending_of(say(db, asked, guess, pending=pending, timer=timer))
    reply = say(db, message, route, pending=pending, timer=timer)
    assert shown_card(reply, titles) == expected, reply["answer"]


def test_refusals_say_what_happened(db, timer):
    desk_tasks(db)
    for message, route, words in (
            ("don't move essay to friday", ESSAY_FRIDAY, "nothing was changed"),
            ("start essay in 10 minutes", {"intent": "start_timer", "task": "essay", "duration_minutes": 10}, "can't start a countdown later"),
            ("plan essay for today at 5 and lab report tomorrow", ESSAY_FRIDAY, "one task at a time"),
            ("add quiz in Bio project due friday", create("quiz", project="chem"), "couldn't find a project named “Bio”"),
            ("rename groceries", {"intent": "unsupported"}, "new title")):
        assert words in say(db, message, route, timer=timer)["answer"], message
    for message in ("Check the remained tasks", "check my tasks", "bring up my tasks", "I can't get to work on friday, what is planned"):
        assert say(db, message, {"intent": "question", "topic": "tasks"})["kind"] == "answer", message


def test_only_an_offered_record_can_be_chosen(db, reading):
    history, order, pending = reading
    essay = create_task(db, "Essay")

    def choose(value, state):
        return asyncio.run(AssistantService(db, FakeProvider()).ask("fixture:local", "", pending=state, choice={"slot": "task_id", "value": value}))
    before = rows(db)
    with pytest.raises(AssistantError) as raised:
        choose(essay.id, pending)
    assert raised.value.code == "assistant_pending"
    assert choose(history.id, pending)["proposals"][0]["arguments"]["task_id"] == history.id
    assert rows(db) == before


def test_a_day_with_a_choice_replaces_the_earlier_day(db, lab):
    other = create_task(db, "Lab report", project_id=create_project(db, "History").id)
    pending = pending_of(say(db, "move lab report to friday", MOVE))
    assert card(say(db, "the history one on monday", pending=pending), "assign_task_date")["arguments"] == {"task_id": other.id, "date": "2026-12-28"}


def test_ambiguous_day_words_are_bounded_in_pending(db, lab):
    pending = pending_of(say(db, "plan lab report next weekend", {**MOVE, "date": "next weekend"}))
    assert pending["slots"]["day_words"] == "next weekend"
    with pytest.raises(AssistantError):
        say(db, "saturday", pending={**pending, "slots": {**pending["slots"], "day_words": "x" * 41}})


def test_two_possible_days_are_asked_about_even_when_routed_as_a_question(db):
    create_task(db, "Groceries")
    reply = say(db, "plan groceries friday or saturday", {"intent": "question", "topic": "plan"})
    assert reply["kind"] == "clarify" and not reply["proposals"]


def test_the_reader_is_told_which_weekday_each_date_is():
    """Measured Dec 22: given only the date, qwen3:8b called Dec 24 a Friday."""
    from backend.domain.assistant import _calendar_words

    words = _calendar_words(date(2026, 12, 22))
    assert words.startswith("Today is Tuesday.") and "Fri 2026-12-25" in words and "Sun 2027-01-03" in words


@pytest.mark.parametrize("message, expected", [
    ("add buy stamps", {"title": "buy stamps"}), ("Add milk", {"title": "milk"}),
    ("please add call mom tomorrow", {"title": "call mom", "planned_date": "2026-12-23"}),
    ("add read chapters 3 and 4 by friday", {"title": "read chapters 3 and 4", "deadline": "2026-12-25"}),
    ("add talk to Sam", {"title": "talk to Sam"}), ("add buy stamps please", {"title": "buy stamps"}), ("add buy stamps, thanks", {"title": "buy stamps"}),
    ("add buy stamps to my list", {"title": "buy stamps"}), ("add essay due jan 5", {"title": "essay", "deadline": "2027-01-05"}),
    ("add mac and cheese", {"title": "mac and cheese"})])
def test_a_plain_addition_is_not_refused(db, message, expected):
    """Measured Dec 22: qwen3:8b called "add buy stamps" unsupported."""
    arguments = card(say(db, message, {"intent": "unsupported"}), "create_task")["arguments"]
    assert {name: arguments.get(name) for name in expected} == expected


@pytest.mark.parametrize("message", [
    "add it", "add it to my list", "add that too", "add milk to it", "add milk to lab report", "add 20 minutes to lab report", "add a reminder", "add a note",
    "add an event to my calendar", "add a project called X", "add friday", "add up my hours", "add me to the list", "add 30 minutes to its estimate",
    "add essay to friday", "add a week to the deadline", "add everything to friday", "add nothing", "add a subtask to essay: outline",
    "add a note to it: ask Ana?", "add a task to essay", "add milk?", "add milk or not", "add another one", "add essay on friday to history"])
@pytest.mark.parametrize("intent", ["unsupported", "other"])
def test_other_additions_do_not_become_tasks(db, lab, message, intent):
    create_task(db, "Essay")
    assert say(db, message, {"intent": intent})["proposals"] == []


@pytest.mark.parametrize("route", [{"intent": "unsupported"}, {"intent": "other"}, create("milk")], ids=str)
def test_adding_and_changing_together_is_refused(db, route):
    create_task(db, "Essay")
    reply = say(db, "add milk and mark essay done", route)
    assert reply["proposals"] == [] and reply["answer"] == CANNOT["together"]


@pytest.mark.parametrize("intent", ["unsupported", "other"])
def test_a_note_may_end_with_a_question_mark(db, intent):
    essay = create_task(db, "Essay")
    assert card(say(db, "add a note to essay: ask Ana?", {"intent": intent}), "update_task")["arguments"] == {"task_id": essay.id, "notes": "ask Ana?"}


def test_a_task_titled_flashcards_is_not_study(db):
    route = {"intent": "complete_task", "task": "flashcards"}
    assert say(db, "mark flashcards done", route)["model_calls"] == 0  # Without such a task it is about Study.
    task = create_task(db, "Flashcards")
    assert card(say(db, "mark flashcards done", route), "complete_task")["arguments"] == {"task_id": task.id, "complete": True}
