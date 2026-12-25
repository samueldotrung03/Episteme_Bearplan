"""Choosing another default project, so the former one can be finished."""
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest

from backend.domain.assistant_actions import ActionConflict, propose_action, undo_action
from backend.domain.assistant_projects import project_reply
from backend.domain.errors import InvalidInput
from backend.domain.projects import create_project, list_projects, set_default_project
from backend.domain.tasks import create_task, finish_preview, get_task
from backend.storage.db import open_database
from tests.test_ai_proposals import press_add, send
from tests.test_assistant_projects import ask, card, save
from tests.test_finish_project import clock, done, essay, finish, timer  # noqa: F401  (fixtures)


def default(db):
    chosen = [project for project in list_projects(db) if project.is_default]
    assert len(chosen) == 1
    return chosen[0]


def test_the_former_default_can_be_finished_and_reopened(db, timer):
    former = default(db)
    kept = create_task(db, "Read notes")
    assert kept.project_id == former.id
    other = create_project(db, "General")
    assert [project.id for project in set_default_project(db, other.id)] == [other.id, former.id]
    assert create_task(db, "Buy milk").project_id == other.id and get_task(db, kept.id).project_id == former.id
    assert finish(timer, former.id).completed_tasks == 1
    assert done(db, former.id) == {"Read notes"} and default(db).id == other.id
    assert timer.reopen_project(former.id).reopened_tasks == 1
    assert default(db).id == other.id


def test_the_new_default_cannot_be_finished_even_with_an_earlier_confirmation(db, timer):
    saved, _ = essay(db)
    token = finish_preview(db, saved.id).preview_token
    proposal = propose_action(db, timer, "finish_project", {"project_id": saved.id})
    set_default_project(db, saved.id)
    with pytest.raises(InvalidInput, match="while it is the default project"):
        timer.finish_project(saved.id, token)
    with pytest.raises(ActionConflict):
        save(db, timer, proposal)
    assert default(db).completed_at is None


def test_choosing_the_same_default_changes_nothing(db):
    before = list_projects(db)
    assert set_default_project(db, default(db).id) == before


@pytest.mark.parametrize("missing", ["nope", ""])
def test_an_unknown_or_finished_project_is_refused(db, timer, missing):
    saved, _ = essay(db)
    finish(timer, saved.id)
    before = list_projects(db)
    with pytest.raises(InvalidInput, match="No project"):
        set_default_project(db, missing)
    with pytest.raises(InvalidInput, match="is finished"):
        set_default_project(db, saved.id)
    assert list_projects(db) == before


def test_two_choices_at_once_leave_one_default(db):
    names = [create_project(db, f"P{number}").id for number in range(6)]
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(lambda project_id: set_default_project(db, project_id), names))
    assert default(db).id in names


def test_finishing_and_becoming_the_default_at_once_never_both_happen(db, timer):
    for number in range(8):
        saved = create_project(db, f"Race {number}")
        token = finish_preview(db, saved.id).preview_token

        def attempt(work):
            try:
                work()
                return True
            except InvalidInput:
                return False

        with ThreadPoolExecutor(2) as pool:
            results = list(pool.map(attempt, [lambda: timer.finish_project(saved.id, token), lambda: set_default_project(db, saved.id)]))
        assert sorted(results) == [False, True] and default(db).completed_at is None


def test_undo_never_removes_a_project_that_became_the_default(db, timer):
    operation = str(uuid4())
    save(db, timer, propose_action(db, timer, "create_project", {"name": "General"}), operation)
    made = next(project for project in list_projects(db) if project.name == "General")
    set_default_project(db, made.id)
    with pytest.raises(ActionConflict):
        undo_action(db, operation, str(uuid4()))
    assert default(db).id == made.id


def test_the_choice_survives_a_restart(tmp_path):
    path = tmp_path / "bearplans.sqlite3"
    first = open_database(path)
    chosen = create_project(first, "General")
    set_default_project(first, chosen.id)
    assert default(open_database(path)).id == chosen.id


@pytest.mark.parametrize("message", [
    "what is the default project?", "which project is my default project?", "whats my default project", "what's my defualt project?", "which project is the default one",
    "is Essay the default project?", "where do tasks without a project go?", "change the default project", "change default", "change the default", "chnage the default project to Essay",
    "change my default to Essay", "switch the default from Inbox to Essay", "how do I change the default project?", "can I change the default project?", "make Essay the default project",
    "set the default project to Essay", "set Essay as default", "make Essay default", "make Essay my default", "use the Essay project as the default", "I want Essay to be the default project",
    "Essay should be the default project", "make Essay the default project and finish Inbox", "change the default project and finish Inbox",
    "make a new default project", "make sure Essay is the default project", "I think Essay should be the default project", "remember Essay should be the default project"])
def test_chat_says_where_the_default_is_changed(db, timer, message):
    essay(db)
    before = list_projects(db)
    reply = ask(db, timer, message)
    assert f"“{default(db).name}” is the default project" in reply["answer"] and "Change default in Projects" in reply["answer"]
    assert not reply["proposals"] and list_projects(db) == before


def test_chat_says_why_a_named_project_cannot_be_the_default(db, timer):
    saved, _ = essay(db)
    finish(timer, saved.id)
    assert "“Essay” is finished" in ask(db, timer, "make Essay the default project")["answer"]
    assert "There is no project called “Biology”" in ask(db, timer, "make Biology the default project")["answer"]


def test_chat_names_a_second_request_it_leaves_out(db, timer):
    essay(db)
    for start in ("make Essay the default project and", "change the default project to Essay then"):
        assert "Not included: “finish Outline”" in ask(db, timer, f"{start} finish Outline")["answer"]


def test_chat_offers_the_nearest_project_name(db, timer):
    create_project(db, "CS 61A")
    assert "Did you mean “CS 61A”?" in ask(db, timer, "make CS61A the default project")["answer"]
    swapped = ask(db, timer, "use CS 61A instead of Inbox as the default project")["answer"]
    assert "“Inbox” is the default project" in swapped and "no project called" not in swapped


def test_follow_ups_about_the_default(db, timer):
    essay(db)
    focus = ask(db, timer, "what is the default project?")["focus"]
    assert focus["area"] == "projects"
    assert "cannot be finished while" in ask(db, timer, "finish it", focus=focus)["answer"]
    for message in ("change it to Essay", "ok make it Essay"):
        assert "Change default in Projects" in ask(db, timer, message, focus=focus)["answer"]


@pytest.mark.parametrize("message", ["finish Inbox", "finish the Inbox project", "finish the default project", "why can't I finish Inbox?"])
def test_chat_says_why_the_default_cannot_be_finished(db, timer, message):
    reply = ask(db, timer, message)
    assert "while it is the default" in reply["answer"] and "Change default in Projects" in reply["answer"] and not reply["proposals"]


@pytest.mark.parametrize("message", ["finish Read notes in the default project", "complete Read notes in the default project",
                                     "set Read notes due friday in the default project", "change the deadline of Read notes in the default project",
                                     "complete review the default project", "make a task to change the default project", "set a deadline for the default project",
                                     "make a task called email Sam about the default project", "complete the task fix default project",
                                     "set the due date of pick a default project to Friday", "change the default project settings page",
                                     "remind me that Essay should be the default project", "set reminder default project", "set outline tomorrow default project"])
def test_task_requests_in_the_default_project_stay_task_requests(db, timer, message):
    tasks = [create_task(db, "Read notes"), create_task(db, "Review the default project")]
    assert project_reply(db, timer, message, tasks, None) is None


def test_a_task_card_keeps_the_project_it_names(db, timer):
    former = default(db)
    proposal = propose_action(db, timer, "create_task", {"title": "Buy milk"})
    set_default_project(db, create_project(db, "General").id)
    assert f"in {former.name}" in proposal["summary"]
    assert save(db, timer, proposal)["task"]["project_id"] == former.id


def test_chat_finishes_the_former_default(db, timer):
    former = default(db)
    refused = ask(db, timer, f"finish the {former.name} project")
    assert "Press Change default in Projects first" in refused["answer"] and not refused["proposals"]
    set_default_project(db, create_project(db, "General").id)
    assert card(ask(db, timer, f"finish the {former.name} project"), "finish_project")["arguments"] == {"project_id": former.id}


def test_a_task_about_defaults_is_left_alone(db, timer):
    for message in ("add a task check the default project settings", "make metric my default"):
        assert "is the default project" not in ask(db, timer, message, route={"intent": "other"})["answer"]


def test_a_project_named_default_is_still_a_project(db, timer):
    made = card(ask(db, timer, "make a project called Default project"), "create_project")
    assert "default" in made["arguments"]["name"].lower()
    named = create_project(db, "Default")
    assert card(ask(db, timer, "finish the Default project"), "finish_project")["arguments"] == {"project_id": named.id}


def test_finishing_another_project_first_keeps_its_card(db, timer):
    saved, _ = essay(db)
    reply = ask(db, timer, "finish the Essay project and make Inbox the default project")
    assert card(reply, "finish_project")["arguments"] == {"project_id": saved.id} and "Not included" in reply["answer"]


def test_a_list_without_a_project_goes_only_where_its_card_said(db):
    former = default(db)
    first, second = send(db, project=None), send(db, project=None)
    set_default_project(db, create_project(db, "General").id)
    with pytest.raises(InvalidInput, match="default project changed"):
        press_add(db, first, project_id=former.id)
    assert press_add(db, second, project_id=default(db).id).project.id == default(db).id
