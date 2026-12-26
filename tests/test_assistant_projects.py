"""Finishing, reopening and creating a project from chat, and answers about projects. Saved only on Apply."""
import asyncio
import hashlib
import json
import re
import time
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest

from backend.app import create_app
from backend.domain import assistant_projects
from backend.domain.ai_proposals import ProposalConflict, undo as undo_list
from backend.domain.assistant import AssistantService
from backend.domain.assistant_actions import ActionConflict, apply_action, propose_action, propose_list, undo_action
from backend.domain.assistant_projects import project_reply
from backend.domain.assistant_tools import read_tool
from backend.domain.calendar import application_today
from backend.domain.errors import InvalidInput
from backend.domain.ideas import create_idea, delete_idea, list_ideas
from backend.domain.inbox import create_item
from backend.domain.projects import create_project, default_project_id, list_projects, rename_project
from backend.domain.tasks import create_task, get_task, list_tasks, set_task_completion
from backend.domain.timer import TimerConflict, TimerService
from tests import test_ai_proposals as ai
from tests.test_assistant import FakeProvider, rows
from tests.test_assistant_track import NoModel
from tests.test_timer import FakeClock, observed


@pytest.fixture
def clock():
    return FakeClock()


@pytest.fixture
def timer(db, clock):
    return TimerService(db, clock)


@pytest.fixture
def essay(db):
    """Two of three tasks are open."""
    project = create_project(db, "Essay")
    for title in ("Outline", "Research", "Proofread"):
        create_task(db, title, project_id=project.id)
    set_task_completion(db, task(db, "Outline").id, True)
    return project


@pytest.fixture
def finished(db, timer, essay):
    save(db, timer, propose_action(db, timer, "finish_project", {"project_id": essay.id}))
    return project(db, "Essay")


def key():
    return str(uuid4())


def task(db, title):
    return next(item for item in list_tasks(db) if item.title == title)


def project(db, name):
    return next(item for item in list_projects(db) if item.name == name)


def ask(db, timer, message, *, route=None, **extra):
    """One chat turn without a model unless a route is given. Whatever the reply is, no table may change."""
    provider = FakeProvider(routes=[route]) if route else NoModel()
    before = rows(db)
    reply = asyncio.run(AssistantService(db, provider, timer).ask("fixture:local", message, **extra))
    assert rows(db) == before, "asking must not change anything"
    return reply


def card(reply, kind):
    assert reply["kind"] == "proposal" and [item["kind"] for item in reply["proposals"]] == [kind], reply["answer"]
    return reply["proposals"][0]


def save(db, timer, proposal, operation_id=None):
    return apply_action(db, timer, proposal, operation_id or key())


def prompts(reply):
    return [item["prompt"] for item in reply["suggestions"]]


# ------------------------------------------------------------------ reading the words


@pytest.mark.parametrize("message", [
    "finish project Essay", "finish the Essay project", "mark the whole Essay project as done", "mark project Essay complete",
    "I'm done with the Essay project", "I’m done with the Essay project", "close the Essay project", "Can you finish the essay project please?",
    "the Essay project is done", "I just finished the Essay project!", "finish Essay"])
def test_finishing_words_prepare_one_card(db, timer, essay, message):
    reply = ask(db, timer, message)
    proposal = card(reply, "finish_project")
    assert proposal["summary"] == 'Finish project "Essay" and mark its 2 open tasks done' and proposal["undoable"]
    assert proposal["arguments"] == {"project_id": essay.id} and proposal["expected"]["projects"] == {essay.id: essay.revision}
    assert len(proposal["expected"]["preview_token"]) == 64
    assert [item["title"] for item in proposal["preview"]["items"]] == ["Research", "Proofread"]
    assert (proposal["preview"]["completed"], proposal["preview"]["total"], proposal["preview"]["countdown"]) == (1, 3, None)
    assert "Nothing has changed yet" in reply["answer"] and reply["suggestions"] == [] and reply["recent"] == []


@pytest.mark.parametrize("message", ["reopen the Essay project", "unfinish project Essay"])
def test_reopening_words_prepare_one_card(db, timer, finished, message):
    proposal = card(ask(db, timer, message), "reopen_project")
    assert proposal["arguments"] == {"project_id": finished.id} and proposal["expected"]["projects"] == {finished.id: finished.revision}
    assert proposal["summary"] == 'Reopen project "Essay" and the 2 tasks that finishing it marked done' and not proposal["undoable"]


@pytest.mark.parametrize("message", ["create a project called Biology", "start a new project: Biology", "new project Biology",
                                     "I want to create a project called “Biology”.", "add a project called Biology"])
def test_creating_words_prepare_one_card(db, timer, message):
    proposal = card(ask(db, timer, message), "create_project")
    assert proposal["arguments"] == {"name": "Biology"} and proposal["summary"] == 'Create project "Biology"' and proposal["undoable"]


def test_a_name_keeps_its_own_words_and_apostrophe(db, timer):
    for name in ("Research and writing", "Ana’s notes", "Art"):
        assert card(ask(db, timer, f"Let's start a new project called {name}"), "create_project")["arguments"] == {"name": name}
    create_project(db, "Research and writing")
    assert '"Research and writing"' in card(ask(db, timer, "finish the research and writing project"), "finish_project")["summary"]


def test_creating_without_a_name_or_with_a_used_one(db, timer, essay):
    assert "What should the project be called?" in ask(db, timer, "create a project")["answer"]
    again = ask(db, timer, "create a project called essay")
    assert card(again, "create_project") and "already have a project called “Essay”" in again["answer"]
    long = ask(db, timer, f"create a project called {'x' * 101}")
    assert long["kind"] == "blocked" and "100 characters" in long["answer"]


def test_this_project_uses_only_the_selected_one(db, timer, essay):
    chosen = ask(db, timer, "finish this project", context={"project_id": essay.id, "date": None})
    assert card(chosen, "finish_project")["arguments"] == {"project_id": essay.id}
    for context in ({}, {"project_id": "gone"}):
        asked = ask(db, timer, "mark the whole project as done", context=context)
        assert not asked["proposals"] and "Which project" in asked["answer"] and prompts(asked) == ["Finish the Essay project"]


def test_a_task_title_with_the_word_project_is_about_the_task(db, timer, essay):
    report = create_task(db, "Project report")
    reply = ask(db, timer, "Finish project report", route={"intent": "complete_task", "task": "project report", "complete": True})
    assert card(reply, "complete_task")["arguments"]["task_id"] == report.id


def test_finish_without_the_word_project_prefers_a_task(db, timer, essay):
    draft = create_task(db, "Essay draft")
    reply = ask(db, timer, "finish Essay", route={"intent": "complete_task", "task": "Essay", "complete": True})
    assert card(reply, "complete_task")["arguments"]["task_id"] == draft.id


@pytest.mark.parametrize("message", ["finish everything in the Essay project", "I want to finish the Essay project", "finish the Essay project by Friday",
                                     "create a project plan", "add project report"])
def test_other_words_do_not_prepare_a_project_card(db, timer, essay, message):
    assert not any(item["kind"].endswith("_project") for item in ask(db, timer, message, route={"intent": "other"})["proposals"])


@pytest.mark.parametrize("message", ["did I finish the Essay project?", "should I finish project Essay?", "is the Essay project done", "finish the Essay project?"])
def test_questions_never_prepare_a_card(db, timer, essay, message):
    route = {"intent": "other"} if message.startswith("finish") else None
    assert ask(db, timer, message, route=route)["proposals"] == []


@pytest.mark.parametrize("message", ["don't finish the Essay project", "I'm not done with the Essay project", "I haven't finished the Essay project"])
def test_negations_change_nothing(db, timer, essay, message):
    reply = ask(db, timer, message)
    assert reply["proposals"] == [] and reply["answer"] == "OK, nothing was changed."


@pytest.fixture
def bio(db):
    return create_project(db, "Bio 102")


def read(db, timer, message):
    """What the project reader alone says; None leaves the message to the timer and task paths."""
    return project_reply(db, timer, message, list_tasks(db))


@pytest.mark.parametrize("message", ["finish Essay and start a new project", "I'm done with Essay, let's start a new project",
                                     "mark Essay as done and start a new project", "finish the Essay project and start a new project"])
def test_starting_a_new_project_makes_the_first_half_about_a_project(db, timer, essay, bio, message):
    reply = ask(db, timer, message)
    assert card(reply, "finish_project")["arguments"] == {"project_id": essay.id}
    assert "Create a project called NAME" in reply["answer"]


def test_a_named_new_project_is_offered_after_a_finish_without_the_word(db, timer, essay, bio):
    reply = ask(db, timer, "finish Essay and create a project called Art")
    assert card(reply, "finish_project")["arguments"] == {"project_id": essay.id} and prompts(reply) == ["Create a project called Art"]


def test_a_task_with_the_project_name_is_asked_about(db, timer, essay):
    create_task(db, "Essay")
    reply = ask(db, timer, "finish Essay and start a new project")
    assert not reply["proposals"] and "the project “Essay” or the task “Essay”" in reply["answer"]
    assert prompts(reply) == ["Finish the Essay project", "Mark the Essay task as done"]
    card(ask(db, timer, prompts(reply)[0]), "finish_project")


@pytest.mark.parametrize("message", [
    "start my project for 30 minutes", "add the project for Friday", "finish the project countdown", "end the project timer",
    "I finished the project meeting", "mark the project proposal as done", "restore the project notes",
    "create project plan", "add a new project proposal", "new project idea", "finish laundry and start a new project"])
def test_words_that_name_no_project_are_left_to_the_other_paths(db, timer, essay, bio, message):
    assert read(db, timer, message) is None


@pytest.mark.parametrize("message", ["finish the Foo project", "finish the project called Foo", "finish project “Foo”"])
def test_a_name_that_no_project_has_is_said(db, timer, essay, message):
    assert "There is no project called “Foo”" in ask(db, timer, message)["answer"]


@pytest.mark.parametrize("message, name", [
    ("new project Biology", "Biology"), ("create project Biology", "Biology"), ("create project “field work”", "field work"),
    ("Create a project called Research and Plan trips", "Research and Plan trips"), ("create a project called Art and add art supplies", "Art"),
    ("create a project called Biology and plan it for Friday", "Biology"), ("create  a project\n called  Ana’s   Notes", "Ana’s Notes")])
def test_the_whole_typed_name_is_kept(db, timer, message, name):
    assert card(ask(db, timer, message), "create_project")["arguments"] == {"name": name}


def test_only_projects_that_can_change_are_offered(db, timer, bio):
    past = create_project(db, "Bio 101")
    save(db, timer, propose_action(db, timer, "finish_project", {"project_id": past.id}))
    assert card(ask(db, timer, "finish the bio project"), "finish_project")["arguments"] == {"project_id": bio.id}
    assert card(ask(db, timer, "reopen the bio project"), "reopen_project")["arguments"] == {"project_id": past.id}
    save(db, timer, propose_action(db, timer, "finish_project", {"project_id": bio.id}))
    none_left = ask(db, timer, "finish the bio project")
    assert none_left["kind"] == "blocked" and "already finished" in none_left["answer"] and not none_left["proposals"]


FILLERS = (" ", "\n", "mark ", "finish ", "is ", "and ", "then ", "now ", "as ", "the ", "project ", "new ", "ok ", "all ", "please ", "already ", ", ")
HOSTILE = [f"{start} {filler * 2000}"[:1999] + "x" for filler in FILLERS
           for start in ("mark", "finish", "is", "Essay is", "don't", "create a project called", "finish project")]


def seconds(work):
    began = time.perf_counter()
    work()
    return time.perf_counter() - began


def test_no_message_can_freeze_the_reader(db, timer, essay):
    patterns = [item for value in vars(assistant_projects).values() for item in (value if isinstance(value, tuple) else (value,))
                if isinstance(item, re.Pattern)]
    assert len(patterns) > 25
    tasks = list_tasks(db)
    for message in HOSTILE:
        assert len(message) == 2000
        assert seconds(lambda: project_reply(db, timer, message, tasks)) < 0.5, message[:40]
        for pattern in patterns:
            for match in (pattern.fullmatch, pattern.search):
                assert seconds(lambda: match(message)) < 0.5, (pattern.pattern, message[:40])


# ------------------------------------------------------------------ plain explanations


def test_unknown_and_ambiguous_names_list_the_projects(db, timer, essay):
    unknown = ask(db, timer, "finish the Zebra project")
    assert "no project called “Zebra”" in unknown["answer"] and "“Essay”" in unknown["answer"] and not unknown["proposals"]
    close = ask(db, timer, "finish the Esay project")
    assert "Did you mean “Essay”?" in close["answer"] and not close["proposals"]
    for name in ("Biology lab", "Biology notes"):
        create_project(db, name)
    several = ask(db, timer, "finish the Biology project")
    assert "“Biology lab”, “Biology notes”" in several["answer"] and not several["proposals"]
    assert prompts(several) == ["Finish the Biology lab project", "Finish the Biology notes project"]


def test_two_open_projects_with_one_name_are_not_guessed(db, timer, essay):
    create_project(db, "Essay")
    reply = ask(db, timer, "finish the Essay project")
    assert not reply["proposals"] and "2 projects are called “Essay”" in reply["answer"]


def test_a_finished_project_does_not_hide_an_open_one_with_its_name(db, timer, finished):
    second = create_project(db, "Essay")
    assert card(ask(db, timer, "finish the Essay project"), "finish_project")["arguments"] == {"project_id": second.id}


def test_changes_that_need_nothing_are_explained(db, timer, finished):
    create_project(db, "Biology")
    done = ask(db, timer, "finish the Essay project")
    assert done["kind"] == "blocked" and "already finished" in done["answer"] and prompts(done) == ["Reopen the Essay project"]
    assert "already open" in ask(db, timer, "reopen the Biology project")["answer"]
    with db.read() as conn:
        default = default_project_id(conn)
    name = next(item.name for item in list_projects(db) if item.id == default)
    kept = ask(db, timer, f"finish the {name} project")
    assert kept["kind"] == "blocked" and "cannot be finished" in kept["answer"] and not kept["proposals"]


def test_a_countdown_that_needs_review_is_explained(db, timer, clock, essay):
    timer.start(task(db, "Research").id, 25, key())
    clock.advance(300)
    assert timer.get().active_session.state == "needs_review"
    reply = ask(db, timer, "finish the Essay project")
    assert reply["kind"] == "blocked" and "Review the interrupted countdown" in reply["answer"]


@pytest.mark.parametrize("titles, message", [
    (["Interview"], "“Essay” still has 1 idea that needs details. Finish or delete it in the project's Mindmap first, then finish the project."),
    (["Interview", "Poster"], "“Essay” still has 2 ideas that need details. Finish or delete them in the project's Mindmap first, then finish the project."),
])
def test_a_project_with_ideas_is_explained_instead_of_offered(db, timer, essay, titles, message):
    for title in titles:
        create_idea(db, essay.id, title)
    reply = ask(db, timer, "finish the Essay project")
    assert reply["kind"] == "blocked" and message in reply["answer"] and not reply["proposals"]
    assert "Reopen the Essay project" not in prompts(reply)


def test_ideas_block_only_their_own_project_and_only_while_they_exist(db, timer, essay):
    create_idea(db, create_project(db, "Biology").id, "Field trip")
    unchanged = card(ask(db, timer, "finish the Essay project"), "finish_project")
    assert unchanged["summary"] == 'Finish project "Essay" and mark its 2 open tasks done'
    idea = create_idea(db, essay.id, "Interview")
    assert ask(db, timer, "finish the Essay project")["kind"] == "blocked"
    delete_idea(db, idea.id)
    assert card(ask(db, timer, "finish the Essay project"), "finish_project") == unchanged


# ------------------------------------------------------------------ two changes in one message


@pytest.mark.parametrize("message", ["Finish the Essay project and start a new one called Biology",
                                     "finish project Essay and move on to creating another project called Biology"])
def test_finish_then_create_offers_the_second_with_one_press(db, timer, essay, message):
    reply = ask(db, timer, message)
    card(reply, "finish_project")
    assert prompts(reply) == ["Create a project called Biology"]
    assert card(ask(db, timer, prompts(reply)[0]), "create_project")["arguments"] == {"name": "Biology"}


def test_other_second_changes_are_named_and_never_dropped(db, timer, essay):
    added = ask(db, timer, "finish the Essay project and add buy milk")
    assert card(added, "finish_project") and "Not included: “add buy milk”" in added["answer"] and prompts(added) == ["Add buy milk"]
    limited = ask(db, timer, "finish the Essay project, but keep research open")
    assert not limited["proposals"] and "as a whole" in limited["answer"]


def test_project_kinds_are_never_rows_of_a_list(db, timer, essay):
    proposal = propose_action(db, timer, "finish_project", {"project_id": essay.id})
    with pytest.raises(InvalidInput, match="own card"):
        propose_list(db, [proposal])


# ------------------------------------------------------------------ apply, replay and conflicts


def test_finish_saves_the_countdown_and_replays(db, timer, clock, essay):
    timer.start(task(db, "Research").id, 25, key())
    observed(timer, clock, 8)
    proposal = card(ask(db, timer, "finish the Essay project"), "finish_project")
    assert proposal["summary"].endswith("; stop and save its countdown")
    assert proposal["preview"]["countdown"] == {"task_id": task(db, "Research").id, "task_title": "Research"}
    op = key()
    result = save(db, timer, proposal, op)
    assert result["completed_tasks"] == 2 and result["project"]["completed_at"] and result["undoable"] and not result["replayed"]
    assert result["summary"] == proposal["summary"]
    assert all(item.completed for item in list_tasks(db, essay.id))
    view = timer.get()
    assert view.active_session is None and view.last_session.outcome == "finished_early"
    after = rows(db)
    assert save(db, timer, proposal, op) == {**result, "replayed": True} and rows(db) == after


def test_a_countdown_started_after_the_card_refuses_the_finish(db, timer, essay):
    proposal = propose_action(db, timer, "finish_project", {"project_id": essay.id})
    timer.start(task(db, "Research").id, 25, key())
    before = rows(db)
    with pytest.raises(ActionConflict, match="nothing was changed"):
        save(db, timer, proposal)
    assert rows(db) == before


def test_an_idea_added_after_the_card_refuses_the_finish(db, timer, essay):
    proposal = card(ask(db, timer, "finish the Essay project"), "finish_project")
    idea = create_idea(db, essay.id, "Interview")
    before = rows(db)
    with pytest.raises(ActionConflict) as refused:
        save(db, timer, proposal)
    assert refused.value.message == "This project still has 1 idea that needs details. Finish or delete it first."
    assert rows(db) == before and list_ideas(db, essay.id) == [idea]
    assert project(db, "Essay").completed_at is None and not task(db, "Research").completed


def test_undo_says_the_countdown_was_not_restarted(db, timer, essay):
    timer.start(task(db, "Research").id, 25, key())
    op, undo_op = key(), key()
    save(db, timer, propose_action(db, timer, "finish_project", {"project_id": essay.id}), op)
    undone = undo_action(db, op, undo_op)
    assert undone["summary"] == 'Undid: Finish project "Essay" and mark its 2 open tasks done. Its countdown stays stopped and saved'
    assert timer.get().active_session is None and not task(db, "Research").completed
    assert undo_action(db, op, undo_op) == {**undone, "replayed": True}


def test_create_and_reopen_apply(db, timer, finished):
    created = save(db, timer, card(ask(db, timer, "new project Biology"), "create_project"))
    assert created["project"]["name"] == "Biology" and created["project"]["completed_at"] is None and created["undoable"]
    op = key()
    reopened = save(db, timer, card(ask(db, timer, "reopen the Essay project"), "reopen_project"), op)
    assert reopened["reopened_tasks"] == 2 and reopened["project"]["completed_at"] is None and not reopened["undoable"]
    assert {item.title for item in list_tasks(db, finished.id) if item.completed} == {"Outline"}
    with pytest.raises(ActionConflict, match="Finish the project again"):
        undo_action(db, op, key())


def test_a_used_operation_id_cannot_save_something_else(db, timer, essay):
    op = key()
    save(db, timer, propose_action(db, timer, "create_project", {"name": "Biology"}), op)
    before = rows(db)
    for other in (propose_action(db, timer, "create_project", {"name": "Art"}), propose_action(db, timer, "finish_project", {"project_id": essay.id})):
        with pytest.raises(ActionConflict, match="already used"):
            save(db, timer, other, op)
    assert rows(db) == before


@pytest.mark.parametrize("change", [
    lambda db, essay: create_task(db, "Added elsewhere", project_id=essay.id),
    lambda db, essay: set_task_completion(db, task(db, "Research").id, True),
    lambda db, essay: rename_project(db, essay.id, "Renamed"),
])
def test_a_stale_finish_changes_nothing(db, timer, essay, change):
    proposal = propose_action(db, timer, "finish_project", {"project_id": essay.id})
    change(db, essay)
    before = rows(db)
    with pytest.raises(ActionConflict, match="nothing was changed"):
        save(db, timer, proposal)
    assert rows(db) == before


def test_a_stale_reopen_and_missing_reviews_change_nothing(db, timer, finished):
    proposal = propose_action(db, timer, "reopen_project", {"project_id": finished.id})
    with pytest.raises(InvalidInput, match="reviewed project"):
        save(db, timer, {**proposal, "expected": {"tasks": {}}})
    rename_project(db, finished.id, "Renamed")
    before = rows(db)
    with pytest.raises(ActionConflict):
        save(db, timer, proposal)
    assert rows(db) == before


def test_a_countdown_that_needs_review_after_the_card_refuses_the_finish(db, timer, clock, essay):
    timer.start(task(db, "Research").id, 25, key())
    proposal = propose_action(db, timer, "finish_project", {"project_id": essay.id})
    clock.advance(300)
    assert timer.get().active_session.state == "needs_review"
    before = rows(db)
    with pytest.raises(TimerConflict, match="Review"):
        save(db, timer, proposal)
    assert rows(db) == before


# ------------------------------------------------------------------ Undo


def test_undo_of_a_finish_reopens_what_it_ticked(db, timer, essay):
    op, undo_op = key(), key()
    save(db, timer, propose_action(db, timer, "finish_project", {"project_id": essay.id}), op)
    undone = undo_action(db, op, undo_op)
    assert undone["project"]["id"] == essay.id and undone["project"]["completed_at"] is None
    assert {item.title for item in list_tasks(db, essay.id) if item.completed} == {"Outline"}
    assert undo_action(db, op, undo_op) == {**undone, "replayed": True}


def test_undo_of_a_finish_is_refused_after_a_change(db, timer, essay):
    op = key()
    save(db, timer, propose_action(db, timer, "finish_project", {"project_id": essay.id}), op)
    rename_project(db, essay.id, "Renamed")
    before = rows(db)
    with pytest.raises(ActionConflict, match="changed after"):
        undo_action(db, op, key())
    assert rows(db) == before


def test_undo_of_a_new_project_removes_it_only_while_unused(db, timer):
    op = key()
    save(db, timer, propose_action(db, timer, "create_project", {"name": "Biology"}), op)
    undone = undo_action(db, op, key())
    assert undone["project"] is None and "Biology" not in [item.name for item in list_projects(db)]

    def linked(saved):
        with db.write() as conn:
            conn.execute("INSERT INTO source_courses (course_id, name, project_id, fetched_at) VALUES ('1', 'Biology', ?, 'now')", (saved["id"],))

    def being_sent(saved):
        with db.write() as conn:
            conn.execute("INSERT INTO google_create_intents VALUES (?, ?, 'task_list', ?, '', 'now')", (key(), "a" * 32, saved["id"]))

    for use, words in ((lambda saved: create_task(db, "Reading", project_id=saved["id"]), "already in use"), (linked, "already in use"),
                       (being_sent, "Google has not confirmed"), (lambda saved: rename_project(db, saved["id"], "Bio"), "changed after")):
        op = key()
        use(save(db, timer, propose_action(db, timer, "create_project", {"name": "Biology"}), op)["project"])
        before = rows(db)
        with pytest.raises(ActionConflict, match=words):
            undo_action(db, op, key())
        assert rows(db) == before


def move_timed_task_away(db, timer, project_id):
    """Leave only a saved countdown behind in the project."""
    timed = create_task(db, "Timed", project_id=project_id)
    timer.start(timed.id, 25, key())
    timer.complete_task(timed.id, True)
    with db.write() as conn:
        conn.execute("UPDATE tasks SET project_id = ? WHERE id = ?", (default_project_id(conn), timed.id))


def test_undo_of_a_new_project_keeps_one_with_saved_time(db, timer):
    op = key()
    saved = save(db, timer, propose_action(db, timer, "create_project", {"name": "Biology"}), op)["project"]
    move_timed_task_away(db, timer, saved["id"])
    before = rows(db)
    with pytest.raises(ActionConflict, match="already in use"):
        undo_action(db, op, key())
    assert rows(db) == before


def test_undo_of_an_ai_list_keeps_a_project_with_saved_time(db, timer):
    proposal = ai.send(db)
    added = ai.press_add(db, proposal)
    move_timed_task_away(db, timer, added.project.id)
    before = rows(db)
    with pytest.raises(ProposalConflict, match="already in use"):
        undo_list(db, proposal.id, key())
    assert rows(db) == before


# ------------------------------------------------------------------ answers


def test_open_and_finished_projects_are_listed_from_records(db, timer, finished):
    create_project(db, "Biology")
    today = application_today()[0].isoformat()
    left = ask(db, timer, "what projects do I have")
    assert "Biology — no tasks yet" in left["answer"] and "Essay" not in left["answer"] and "1 more is finished" in left["answer"]
    for message in ("which projects have I finished", "show my finished projects"):
        reply = ask(db, timer, message)
        assert "Essay — finished" in reply["answer"] and "3 of 3 tasks done" in reply["answer"] and "Biology" not in reply["answer"]
        assert reply["sources"][0]["tool"] == "list_projects" and [line["id"] for line in reply["sources"][0]["data"]["lines"]] == [finished.id]
    status = ask(db, timer, "is the Essay project done?")
    assert "“Essay” was finished on" in status["answer"] and "3 of 3 tasks done" in status["answer"]
    assert today[:4] in status["answer"]
    assert "“Biology” is still open" in ask(db, timer, "is the Biology project done?")["answer"]


def test_no_finished_projects(db, timer, essay):
    assert "haven't finished a project" in ask(db, timer, "show my finished projects")["answer"]
    assert "1 of 3 tasks done" in ask(db, timer, "did I finish the Essay project?")["answer"]


def test_a_new_task_in_a_finished_project_is_refused_with_a_way_back(db, timer, finished):
    route = {"intent": "create_task", "title": "Cite sources", "project": "Essay"}
    reply = ask(db, timer, "Add Cite sources in Essay", route=route)
    assert reply["kind"] == "blocked" and "is finished" in reply["answer"] and not reply["proposals"]
    assert prompts(reply) == ["Reopen the Essay project"]
    card(ask(db, timer, prompts(reply)[0]), "reopen_project")


def test_a_new_task_prefers_the_open_project_with_the_same_name(db, timer, finished):
    second = create_project(db, "Essay")
    route = {"intent": "create_task", "title": "Cite sources", "project": "Essay"}
    assert card(ask(db, timer, "Add Cite sources in Essay", route=route), "create_task")["arguments"]["project_id"] == second.id


def test_a_shared_name_means_the_open_project(db, timer, finished):
    second = create_project(db, "Essay")
    draft = create_task(db, "Draft", project_id=second.id)
    route = {"intent": "complete_task", "task": "Draft", "project": "Essay", "complete": True}
    assert card(ask(db, timer, "mark Draft in Essay complete", route=route), "complete_task")["arguments"]["task_id"] == draft.id
    note = create_item(db, key(), "Lab note", today=application_today()[0])
    made = ask(db, timer, "make it a task called Goggles in Essay", focus={"area": "inbox", "ids": [note.id]})
    assert card(made, "inbox_task")["arguments"]["project_id"] == second.id
    assert [item["title"] for item in read_tool(db, "list_tasks", {"project": "Essay"})["tasks"]] == ["Draft"]


def test_a_name_only_a_finished_project_has_still_finds_it(db, timer, finished):
    assert len(read_tool(db, "list_tasks", {"project": "Essay", "status": "complete"})["tasks"]) == 3


def test_tasks_in_finished_projects_are_still_found(db, timer, finished):
    reply = ask(db, timer, "Which tasks are done in Essay?", route={"intent": "question", "topic": "tasks", "project": "Essay"})
    assert "Research" in reply["answer"]


def test_help_names_the_project_changes(db, timer):
    answer = ask(db, timer, "help")["answer"]
    assert "Create a project called NAME" in answer and "Finish the NAME project" in answer


# ------------------------------------------------------------------ API and earlier receipts


def test_api_shapes(db, essay):
    client = TestClient(create_app(db, timer_clock=FakeClock(), assistant_provider=NoModel()), base_url="http://127.0.0.1:8765")

    def post(path, body):
        return client.post(f"/api/assistant/{path}", json=body)

    chat = post("chat", {"model": "fixture:local", "prompt": "finish this project", "context": {"project_id": essay.id}})
    proposal = chat.json()["proposals"][0]
    assert chat.status_code == 200 and proposal["kind"] == "finish_project"
    idea = create_idea(db, essay.id, "Interview")
    refused = post("actions/apply", {"proposal": proposal, "operation_id": key()})
    assert refused.status_code == 409 and refused.json()["error"]["code"] == "assistant_action_conflict"
    assert refused.json()["error"]["message"] == "This project still has 1 idea that needs details. Finish or delete it first."
    delete_idea(db, idea.id)
    op = key()
    applied = post("actions/apply", {"proposal": proposal, "operation_id": op})
    assert applied.status_code == 200 and applied.json()["completed_tasks"] == 2 and applied.json()["project"]["id"] == essay.id
    stale = post("actions/apply", {"proposal": proposal, "operation_id": key()})
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "assistant_action_conflict"
    undone = post(f"actions/{op}/undo", {"undo_operation_id": key()})
    assert undone.status_code == 200 and undone.json()["project"]["completed_at"] is None
    malformed = post("actions/apply", {"proposal": {**proposal, "arguments": {"project_id": essay.id, "name": "x"}}, "operation_id": key()})
    assert malformed.status_code == 422


def digest(body):
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def test_receipts_saved_before_project_actions_keep_their_fingerprint(db, timer):
    """The bodies are written out as they were hashed before Expected had a projects field."""
    note = create_task(db, "Note")
    reviewed = {"tasks": {note.id: note.revision}, "session_id": None, "session_revision": None, "preview_token": None}
    single = propose_action(db, timer, "update_task", {"task_id": note.id, "title": "Notes"})
    op, listed_op = key(), key()
    save(db, timer, single, op)
    milk = propose_action(db, timer, "create_task", {"title": "Milk"})
    del milk["arguments"]["project_id"]  # Cards did not name the default project then.
    save(db, timer, propose_list(db, [milk]), listed_op)
    empty = {"tasks": {}, "session_id": None, "session_revision": None, "preview_token": None}
    expected = {
        op: digest({"kind": "update_task", "arguments": {"task_id": note.id, "title": "Notes"}, "expected": reviewed}),
        listed_op: digest({"kind": "change_list", "expected": empty, "arguments": {"changes": [
            {"kind": "create_task", "arguments": {"title": "Milk"}, "expected": {**empty, "placements": {}}}]}}),
    }
    with db.read() as conn:
        assert {row["operation_id"]: row["fingerprint"] for row in conn.execute("SELECT operation_id, fingerprint FROM assistant_actions")} == expected
    assert get_task(db, note.id).title == "Notes"
