"""Taking a task off a day, start times, correcting an open card, and several changes at once."""
from __future__ import annotations

import asyncio
import sqlite3

import pytest

from backend.domain.assistant import AssistantError, AssistantService
from backend.domain.assistant_actions import ActionConflict, apply_action, undo_action
from backend.domain.assistant_changes import split_changes
from backend.domain.errors import InvalidInput
from backend.domain.planning import create_placement, list_placements, remove_placement, reorder_placement, set_placement_time
from backend.domain.request_words import clock_time, stated_time
from backend.domain.tasks import create_task, get_task, list_tasks, set_task_completion, update_task
from tests.test_assistant import FakeProvider, rows
from tests.test_assistant_actions import key
from tests.test_assistant_memory import FRI, WRONG, card, essay, lab, timer, today  # noqa: F401

TUE, WED, SUN = "2026-12-22", "2026-12-23", "2026-12-27"


def say(db, message, routes=(), *, timer=None, model="fixture:local", **state):
    before = rows(db)
    provider = FakeProvider(routes=list(routes) or [{"intent": "other"}] * 8)
    reply = asyncio.run(AssistantService(db, provider, timer).ask(model, message, **{"recent": [], **state}))
    assert rows(db) == before, "a chat turn never saves"
    assert "recalledtask" not in str(reply)
    return reply


def apply(db, reply, timer=None, operation=None):
    return apply_action(db, timer, reply["proposals"][0], operation or key())


def planned(db, task):
    return [(str(item.planned_date), item.start_time) for item in list_placements(db) if item.task_id == task.id]


# ------------------------------------------------------------------ off a day

@pytest.mark.parametrize("message", ["take lab report off today", "remove lab report from today", "unplan lab report", "skip lab report today",
                                     "I won't do lab report today", "take lab report off my plan"])
def test_a_task_comes_off_its_day_and_undo_restores_everything(db, lab, essay, message):
    first, item = create_placement(db, essay.id, TUE), create_placement(db, lab.id, TUE)
    day = [(first.id, first.revision), (item.id, item.revision)]
    reorder_placement(db, item.id, TUE, 0, day, day)  # Not last, so its place matters.
    set_placement_time(db, item.id, "15:30")
    order = [entry.task_id for entry in list_placements(db)]
    receipt = apply(db, reply := say(db, message))
    assert card(reply)[0] == "remove_from_day" and planned(db, lab) == [] and get_task(db, lab.id).title == "Lab report"
    assert planned(db, essay) == [(TUE, None)] and first.id
    undo_action(db, receipt["operation_id"], key())
    assert planned(db, lab) == [(TUE, "15:30")] and [entry.task_id for entry in list_placements(db)] == order


def test_a_task_on_several_days_asks_which_and_offers_only_those(db, lab):
    create_placement(db, lab.id, WED), create_placement(db, lab.id, FRI)
    reply = say(db, "unplan lab report")
    assert reply["kind"] == "clarify" and [item["prompt"] for item in reply["suggestions"]] == [f"Take Lab report off {WED}", f"Take Lab report off {FRI}"]
    apply(db, say(db, "friday", pending=reply["clarification"]["pending"]))
    assert planned(db, lab) == [(WED, None)]
    assert "isn't planned on that day" in say(db, "take lab report off sunday")["answer"] or say(db, "take lab report off sunday")["kind"] == "clarify"


@pytest.mark.parametrize("message", ["take a day off", "delete lab report", "remove lab report from Biology", "should I skip lab report today?",
                                     "remove the deadline from lab report"])
def test_other_removals_never_take_a_task_off_a_day(db, lab, message):
    create_placement(db, lab.id, TUE)
    reply = say(db, message)
    assert all(item["kind"] != "remove_from_day" for item in reply["proposals"])


def test_a_changed_day_or_a_replay_cannot_remove_twice(db, lab):
    item = create_placement(db, lab.id, TUE)
    reply, operation = say(db, "take lab report off today"), key()
    set_placement_time(db, item.id, "09:00")
    with pytest.raises(ActionConflict):
        apply(db, reply)
    fresh = say(db, "take lab report off today")
    assert apply(db, fresh, operation=operation)["replayed"] is False and apply(db, fresh, operation=operation)["replayed"] is True


# ------------------------------------------------------------------ start times

@pytest.mark.parametrize("words,expected", [("3pm", ("15:00", False)), ("3:30 p.m.", ("15:30", False)), ("15:45", ("15:45", False)), ("noon", ("12:00", False)),
                                            ("12am", ("00:00", False)), ("5", ("17:00", True)), ("9", ("09:00", True)), ("12", ("12:00", True)),
                                            ("25:00", None), ("13pm", None), ("soon", None)])
def test_clock_words(words, expected):
    assert clock_time(words) == expected


def test_only_one_plain_time_counts():
    assert stated_time("at 5 today") == "5" and stated_time("from 2 to 4pm") is None and stated_time("at 3pm or 4pm") is None
    assert stated_time("at 5 people") is None


@pytest.mark.parametrize("route", [{"intent": "start_timer", "task": "lab report"}, {"intent": "assign_task_date", "task": "lab report", "date": "3pm"}, *WRONG])
@pytest.mark.parametrize("message", ["start lab report at 3pm", "set lab report to 3pm", "move lab report to 15:00"])
def test_a_time_alone_belongs_to_the_planned_day(db, timer, lab, message, route):
    item = create_placement(db, lab.id, WED)
    set_placement_time(db, item.id, "09:00")
    reply = say(db, message, [route], timer=timer)
    assert card(reply)[0] == "set_start_time" and "3:00 PM" in reply["proposals"][0]["summary"]
    receipt = apply(db, reply, timer)
    assert planned(db, lab) == [(WED, "15:00")] and timer.get().active_session is None
    undo_action(db, receipt["operation_id"], key())
    assert planned(db, lab) == [(WED, "09:00")]


def test_a_day_and_time_are_saved_and_undone_together(db, lab):
    create_placement(db, lab.id, TUE)
    receipt = apply(db, say(db, "move lab report to friday at 5", [{"intent": "assign_task_date", "task": "lab report", "date": "friday"}]))
    assert planned(db, lab) == [(FRI, "17:00")]
    undo_action(db, receipt["operation_id"], key())
    assert planned(db, lab) == [(TUE, None)]


def test_a_deadline_time_is_not_a_start_time(db, lab):
    reply = say(db, "plan lab report friday, due sunday at 5pm", [{"intent": "assign_task_date", "task": "lab report", "date": "friday"}])
    assert not reply["proposals"] or "start_time" not in card(reply)[1]


# ------------------------------------------------------------------ correcting the open card

@pytest.mark.parametrize("message,expected", [
    ("actually sunday", {"date": SUN}), ("no, sunday", {"date": SUN}), ("make it sunday instead", {"date": SUN}), ("sunday", {"date": SUN}),
    ("not friday, sunday", {"date": SUN}), ("how about sunday?", {"date": SUN}), ("make it 3pm", {"start_time": "15:00"}),
    ("sunday at 3pm", {"date": SUN, "start_time": "15:00"}),
])
def test_a_correction_replaces_the_open_card(db, lab, message, expected):
    first = say(db, "plan lab report friday", [{"intent": "assign_task_date", "task": "lab report", "date": "friday"}])
    reply = say(db, message, draft=first["draft"], recent=[lab.id])
    assert reply["replaces"] and card(reply) == ("assign_task_date", {"task_id": lab.id, "date": FRI, **expected})


@pytest.mark.parametrize("message", ["what's due sunday?", "plan essay sunday", "thanks", "mark it done", "is it sunday?", "sunday or monday", "lab report"])
def test_anything_else_leaves_the_open_card_alone(db, lab, essay, message):
    first = say(db, "plan lab report friday", [{"intent": "assign_task_date", "task": "lab report", "date": "friday"}])
    assert not say(db, message, draft=first["draft"], recent=[lab.id])["replaces"]


def test_never_mind_closes_the_card_and_a_bad_draft_is_refused(db, lab):
    first = say(db, "plan lab report friday", [{"intent": "assign_task_date", "task": "lab report", "date": "friday"}])
    reply = say(db, "never mind", draft=first["draft"])
    assert reply["replaces"] and not reply["proposals"] and "Nothing was changed" in reply["answer"]
    for bad in ({"intent": "drop_tables", "slots": {}}, {"intent": "assign_task_date", "slots": {"start_time": "99:99"}}):
        with pytest.raises(AssistantError):
            say(db, "actually sunday", draft=bad)
    gone = {**first["draft"], "slots": {**first["draft"]["slots"], "task_id": "someone-else"}}
    assert not say(db, "actually sunday", draft=gone)["proposals"]


# ------------------------------------------------------------------ several changes

def test_words_are_divided_only_between_changes(db, lab, essay):
    create_task(db, "Read and write")
    tasks = list_tasks(db)
    for message, parts in (
            ("move essay to friday and lab report to sunday", ["move essay to friday", "move lab report to sunday"]),
            ("move essay and lab report to friday", ["move essay to friday", "move lab report to friday"]),
            ("mark essay done, lab report too", ["mark essay done", "mark lab report done"]),
            ("mark read and write done", ["mark read and write done"]),
            ("Mark essay done. Then move lab report to monday.", ["Mark essay done", "move lab report to monday"]),
            ("rename essay to X and set the deadline to friday", ["rename essay to X", "set its deadline to friday"])):
        assert split_changes(message, tasks) == parts, message


@pytest.mark.parametrize("route", WRONG, ids=str)
def test_several_changes_are_saved_and_undone_together(db, timer, lab, essay, route):
    create_placement(db, lab.id, TUE)
    before = [(task.title, task.completed) for task in list_tasks(db)]
    reply = say(db, "finish essay, move lab report to friday and add buy milk", [{"intent": "multiple"}, *[route] * 3], timer=timer)
    kind, arguments = card(reply)
    assert kind == "change_list" and [row["kind"] for row in arguments["changes"]] == ["complete_task", "assign_task_date", "create_task"]
    operation = key()
    receipt = apply(db, reply, timer, operation)
    assert get_task(db, essay.id).completed and planned(db, lab) == [(FRI, None)] and any(task.title == "buy milk" for task in list_tasks(db))
    assert len(receipt["changes"]) == 3 and apply(db, reply, timer, operation)["replayed"]
    undo = key()
    undo_action(db, operation, undo)
    assert planned(db, lab) == [(TUE, None)] and sorted((task.title, task.completed) for task in list_tasks(db)) == sorted(before)
    assert undo_action(db, operation, undo)["replayed"]


def test_unticked_rows_are_left_out_and_one_stale_row_saves_nothing(db, lab, essay):
    reply = say(db, "finish essay and finish lab report", [{"intent": "multiple"}])
    proposal = reply["proposals"][0]
    kept = {**proposal, "arguments": {"changes": proposal["arguments"]["changes"][:1]}}
    apply_action(db, None, kept, key())
    assert get_task(db, essay.id).completed and not get_task(db, lab.id).completed
    before = rows(db)
    with pytest.raises(ActionConflict):
        apply_action(db, None, proposal, key())  # Essay changed since this list was reviewed.
    assert rows(db) == before


def test_undo_of_a_list_is_all_or_nothing(db, lab, essay):
    receipt = apply(db, say(db, "finish essay and move lab report to friday", [{"intent": "multiple"}]))
    remove_placement(db, next(item.id for item in list_placements(db)))
    before = rows(db)
    with pytest.raises((ActionConflict, InvalidInput)):
        undo_action(db, receipt["operation_id"], key())
    assert rows(db) == before


def test_what_was_not_included_is_quoted(db, timer, lab, essay):
    reply = say(db, "finish essay and start lab report for 25 minutes", [{"intent": "multiple"}], timer=timer)
    assert card(reply)[0] == "complete_task" and "Not included: “start lab report for 25 minutes”" in reply["answer"]
    assert reply["suggestions"] == [{"label": "start lab report for 25 minutes", "prompt": "start lab report for 25 minutes"}]
    many = say(db, "add buy a, call b, pay c, email d, write e and read f")
    assert len(card(many)[1]["changes"]) == 5 and "Not included: “Add read f”" in many["answer"]


def test_a_list_cannot_hold_what_a_card_could_not(db, timer, lab, essay):
    reply = say(db, "finish essay and finish lab report", [{"intent": "multiple"}])
    row = reply["proposals"][0]["arguments"]["changes"][0]
    start = {"kind": "start_timer", "arguments": {"task_id": lab.id, "duration_minutes": 25}, "expected": row["expected"]}
    nested = {"kind": "change_list", "arguments": {"changes": [row]}, "expected": row["expected"]}
    for changes in ([], [row] * 2, [row] * 6, [start], [nested], "all", [{**row, "expected": {**row["expected"], "tasks": {}}}]):
        before = rows(db)
        with pytest.raises((InvalidInput, ActionConflict)):
            apply_action(db, timer, {**reply["proposals"][0], "arguments": {"changes": changes}}, key())
        assert rows(db) == before


def test_a_countdown_on_a_listed_task_is_finished_and_a_new_one_is_noticed(db, timer, essay, lab):
    reply = say(db, "finish essay and move lab report to friday", [{"intent": "multiple"}], timer=timer)
    timer.start(essay.id, 25, key())
    with pytest.raises(ActionConflict):
        apply(db, reply, timer)
    apply(db, say(db, "finish essay and move lab report to friday", [{"intent": "multiple"}], timer=timer), timer)
    assert timer.get().active_session is None and get_task(db, essay.id).completed


def test_receipts_accept_only_the_known_kinds(db):
    with pytest.raises(sqlite3.IntegrityError), db.write() as conn:
        conn.execute("INSERT INTO assistant_actions (operation_id, kind, fingerprint, request_json, undo_json, result_json, created_at) "
                     "VALUES (?, 'delete_task', 'x', '{}', NULL, '{}', 'now')", (key(),))


# ------------------------------------------------------------------ the week

def test_due_this_week_leads_with_what_is_left(db, lab, essay):
    done = create_task(db, "Quiz", deadline=FRI)
    create_placement(db, done.id, TUE)
    set_task_completion(db, done.id, True)
    question = [{"intent": "question", "topic": "tasks"}]
    reply = say(db, "What's due this week?", question)
    assert reply["answer"].splitlines() == ["Nothing left due this week.", "1 planned task is already complete."]
    update_task(db, essay.id, deadline=FRI)
    lines = say(db, "What's due this week?", question)["answer"].splitlines()
    assert lines[1] == "Due that week, not yet complete (1):" and lines[2].startswith("• Essay")


def test_a_cut_off_router_reply_still_reads_plain_words(db, lab):
    class CutOff(FakeProvider):
        async def classify(self, *_):
            raise AssistantError("ollama_response", "Ollama returned an incomplete classification.")
    reply = asyncio.run(AssistantService(db, CutOff(), None).ask("fixture:local", "set lab report to 15:30", recent=[]))
    assert card(reply)[1] == {"task_id": lab.id, "date": TUE, "start_time": "15:30"}


# ------------------------------------------------------------------ found by the independent review (2026-12-23)

ANY_ROUTE = [{"intent": "multiple"}, *[{"intent": "other"}] * 5]


@pytest.mark.parametrize("message", [
    "should I finish essay and move lab report to sunday", "if I finish essay, move lab report to sunday", "when I finish essay, move lab report to sunday",
    "once I finish essay, move lab report to sunday", "I would finish essay and move lab report to sunday", "my prof said finish essay and move lab report to sunday",
    "finish essay and move lab report to sunday?", "finish essay and move lab report to sunday if it rains"])
def test_wondering_and_conditions_never_become_a_list(db, lab, essay, message):
    assert say(db, message, ANY_ROUTE)["proposals"] == []


@pytest.mark.parametrize("message", ["can you finish essay and move lab report to sunday", "please finish essay and move lab report to sunday"])
def test_polite_requests_still_become_a_list(db, lab, essay, message):
    assert len(card(say(db, message, ANY_ROUTE))[1]["changes"]) == 2


@pytest.mark.parametrize("message", ["finish essay for biology", "move essay in biology to sunday", "start essay for biology for 25 minutes"])
@pytest.mark.parametrize("intent", ["complete_task", "assign_task_date", "start_timer", "other"])
def test_another_project_beside_the_name_is_never_ignored(db, timer, essay, message, intent):
    from backend.domain.projects import create_project
    history, biology = create_project(db, "Old History"), create_project(db, "Botany")
    create_task(db, "Seminar draft", project_id=history.id)
    said = message.replace("essay", "seminar draft").replace("biology", "botany")
    assert biology.id and say(db, said, [{"intent": intent, "task_number": 1}] * 2, timer=timer)["proposals"] == []


@pytest.mark.parametrize("message", ["plan essay sunday not at 5pm", "do essay sunday, not at 3pm", "plan essay sunday, submit at 5pm", "plan essay sunday, class is at 5pm",
                                     "plan essay sunday, it closes at 5pm", "start essay not at 3pm", "plan essay sunday, by monday at 5pm"])
def test_a_time_about_something_else_is_not_a_start_time(db, timer, essay, message):
    for item in say(db, message, [{"intent": "assign_task_date", "task": "essay", "date": "sunday"}] * 2, timer=timer)["proposals"]:
        assert "start_time" not in item["arguments"], item["summary"]


@pytest.mark.parametrize("message", ["plan essay sunday, at 5pm", "plan essay sunday, start at 5pm", "ok, plan essay sunday at 5pm", "plan essay, sunday at 5pm please"])
def test_a_start_time_after_a_comma_still_counts(db, essay, message):
    assert card(say(db, message, [{"intent": "assign_task_date", "task": "essay", "date": "sunday"}]))[1]["start_time"] == "17:00"


def test_a_shared_deadline_stays_a_deadline(db, lab, essay):
    assert split_changes("set essay deadline to jan 5 and lab report to jan 6", list_tasks(db)) == ["set essay deadline to jan 5", "set lab report deadline to jan 6"]
    assert split_changes("push essay deadline to jan 5 and move lab report to sunday", list_tasks(db)) == ["push essay deadline to jan 5", "move lab report to sunday"]


@pytest.mark.parametrize("title,message", [("Statics homework", "finish statistics homework"), ("Inorganic chemistry lab", "finish organic chemistry lab"),
                                           ("Biochemistry lab", "finish bio lab"), ("Macroeconomics quiz", "finish microeconomics quiz")])
def test_a_word_that_may_be_another_subject_is_offered_not_used(db, title, message):
    create_task(db, title)
    reply = say(db, message, [{"intent": "complete_task", "task_number": 1}])
    assert reply["proposals"] == [] and title in str(reply)


@pytest.mark.parametrize("title,message", [("Thanksgiving Week Assignment: Part 2", "finish Thanks giving week siggnment part 2"), ("Statistics homework", "finish statisitcs hw"),
                                           ("Email Professor Lee", "finish email prof lee"), ("Pset 4", "finish pset 4")])
def test_plain_slips_of_spelling_are_still_understood(db, title, message):
    create_task(db, title)
    assert card(say(db, message, [{"intent": "complete_task", "task_number": 1}]))[0] == "complete_task"


@pytest.mark.parametrize("message", ["add buy milk and finish essay", "add buy milk, call dentist and finish essay"])
def test_adding_beside_a_saved_task_changes_that_task(db, essay, message):
    changes = card(say(db, message))[1]["changes"]  # Code divides an "add" request, so no router reply says "multiple".
    assert changes[-1]["kind"] == "complete_task" and changes[-1]["arguments"]["task_id"] == essay.id


def test_corrections_leave_other_requests_alone(db, lab, essay):
    plan = say(db, "plan lab report friday", [{"intent": "assign_task_date", "task": "lab report", "date": "friday"}])["draft"]
    for message in ("actually due sunday", "due at 5pm sunday", "by sunday"):
        assert not say(db, message, draft=plan, recent=[lab.id])["replaces"], message
    add = say(db, "add buy milk due friday", [{"intent": "create_task", "title": "buy milk", "deadline": "friday"}])["draft"]
    assert not say(db, "rename it to Foo and move it sunday", draft=add)["replaces"]
    assert card(say(db, "by sunday at 5pm", draft=add))[1] == {"title": "buy milk", "deadline": SUN}


def test_a_title_with_quotation_marks_is_never_divided(db, essay):
    create_task(db, "“Quiz” and mark essay done")
    assert split_changes("Start “Quiz” and mark essay done", list_tasks(db)) == ["Start “Quiz” and mark essay done"]


def test_undo_of_a_move_restores_the_order_of_the_day(db, lab, essay):
    create_placement(db, lab.id, WED), create_placement(db, essay.id, WED)
    receipt = apply(db, say(db, "move lab report to friday", [{"intent": "assign_task_date", "task": "lab report", "date": "friday"}]))
    undo_action(db, receipt["operation_id"], key())
    assert [item.task_id for item in list_placements(db)] == [lab.id, essay.id]


def test_rows_describe_the_list_as_it_will_be_saved(db, essay):
    create_placement(db, essay.id, FRI)
    rows_shown = card(say(db, "take essay off friday and plan it sunday", ANY_ROUTE))[1]["changes"]
    assert len(rows_shown) == 2 and "stays planned" not in rows_shown[1]["summary"]


# "I just finish, end it" on Dec 23 offered only to stop the countdown; it may also mean the task is done.
@pytest.mark.parametrize("message", ["I just finish, end it", "I'm done", "finished", "ok I finished, stop it", "done for today"])
def test_saying_i_finished_offers_both_the_task_and_the_countdown(db, timer, message):
    task = create_task(db, "Exam prep")
    timer.start(task.id, 30, key())
    reply = say(db, message, [{"intent": "finish_timer", "task": "it"}], timer=timer)
    stop = reply["proposals"][0]
    assert stop["kind"] == "finish_timer" and stop["summary"] == 'Stop and save the countdown for "Exam prep"'
    done = stop["alternative"]
    assert done["kind"] == "complete_task" and done["arguments"] == {"task_id": task.id, "complete": True}
    assert done["expected"]["session_id"] == stop["expected"]["session_id"]
    assert "Mark complete" in reply["answer"] and "Stop & save" in reply["answer"]


@pytest.mark.parametrize("route", ["complete_task", "other", "finish_timer"])
def test_a_bare_finish_does_not_depend_on_the_model(db, timer, route):
    timer.start(create_task(db, "Exam prep").id, 30, key())
    assert say(db, "I just finished", [{"intent": route}], timer=timer)["proposals"][0]["alternative"]["kind"] == "complete_task"


def test_each_choice_does_only_what_it_says(db, timer):
    for title, pick in (("Keep open", False), ("Close", True)):
        task = create_task(db, title)
        timer.start(task.id, 30, key())
        stop = say(db, "I just finish, end it", [{"intent": "finish_timer"}], timer=timer)["proposals"][0]
        apply_action(db, timer, stop["alternative"] if pick else stop, key())
        assert timer.get().active_session is None and get_task(db, task.id).completed is pick


@pytest.mark.parametrize("message", ["finish the timer", "stop the countdown", "end the session", "end it", "save it"])
def test_words_about_the_countdown_only_stop_it(db, timer, message):
    timer.start(create_task(db, "Exam prep").id, 30, key())
    reply = say(db, message, [{"intent": "finish_timer"}], timer=timer)
    assert reply["proposals"][0]["kind"] == "finish_timer" and "alternative" not in reply["proposals"][0]


@pytest.mark.parametrize("message", ["am I done?", "is it done?", "I'm not done, end it", "I didn't finish"])
def test_a_question_or_unfinished_work_never_offers_to_complete(db, timer, message):
    timer.start(create_task(db, "Exam prep").id, 30, key())
    for intent in ("finish_timer", "other"):
        reply = say(db, message, [{"intent": intent}], timer=timer)
        assert not any("alternative" in item or item["kind"] == "complete_task" for item in reply["proposals"])


def test_the_remembered_task_still_wins_over_the_running_countdown(db, timer):
    timer.start(create_task(db, "Exam prep").id, 30, key())
    essay = create_task(db, "Essay")
    done = say(db, "it's done", [{"intent": "complete_task", "task": "it", "complete": True}], timer=timer, recent=[essay.id])
    assert done["proposals"][0]["kind"] == "complete_task" and done["proposals"][0]["arguments"]["task_id"] == essay.id


def test_a_bare_finish_without_a_countdown_changes_nothing(db, timer):
    create_task(db, "Exam prep")
    assert not say(db, "I just finished", [{"intent": "finish_timer"}], timer=timer)["proposals"]
