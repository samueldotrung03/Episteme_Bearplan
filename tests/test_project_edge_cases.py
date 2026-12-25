"""Unusual but possible ways to finish, reopen and create a project, in the service and in chat."""
from concurrent.futures import ThreadPoolExecutor
import time
from uuid import uuid4

import pytest

from backend.domain.assistant import AssistantError
from backend.domain.assistant_actions import ActionConflict, propose_action, undo_action
from backend.domain.errors import InvalidInput
from backend.domain.planning import create_placement
from backend.domain.projects import create_project, list_projects, rename_project
from backend.domain.tasks import completion_progress, create_task, finish_preview, get_task, list_tasks, set_task_completion, update_task
from backend.domain.timer import TimerService
from backend.storage.db import open_database
from tests.test_assistant_projects import ask, card, key, project, prompts, save
from tests.test_finish_project import clock, done, essay, finish, saved_project, timer  # noqa: F401  (fixtures)
from tests.test_forest import all_rows
from tests.test_timer import FakeClock, observed

ONE_AT_A_TIME = "one project at a time"


def awards(db):
    with db.read() as conn:
        return [tuple(row) for row in conn.execute("SELECT session_id, amount FROM coin_ledger WHERE kind = 'session_award'")]


# ------------------------------------------------------------------ finishing and reopening


def test_a_project_whose_tasks_are_all_done_keeps_them_done_when_reopened(db, timer):
    saved, tasks = essay(db)
    for name in ("Intro", "Body", "Proofread"):
        set_task_completion(db, tasks[name], True)
    assert finish_preview(db, saved.id).open_tasks == []
    assert finish(timer, saved.id).completed_tasks == 0
    assert timer.reopen_project(saved.id).reopened_tasks == 0
    assert done(db, saved.id) == set(tasks)


def test_each_finish_remembers_only_what_it_ticked(db, timer):
    saved, tasks = essay(db)
    finish(timer, saved.id)
    timer.reopen_project(saved.id)
    set_task_completion(db, tasks["Intro"], True)
    create_task(db, "Bibliography", project_id=saved.id)
    assert finish(timer, saved.id).completed_tasks == 3  # Body, Proofread and Bibliography.
    assert timer.reopen_project(saved.id).reopened_tasks == 3
    assert done(db, saved.id) == {"Outline", "Research", "Intro"}


def test_a_paused_countdown_is_saved_once_and_never_awarded_again(db, timer, clock):
    saved, tasks = essay(db)
    session = timer.start(tasks["Body"], 25, str(uuid4())).active_session
    observed(timer, clock, 8)
    timer.control(session.id, "pause", expected_revision=timer.get().active_session.revision, operation_id=str(uuid4()))
    assert finish_preview(db, saved.id).countdown.task_id == tasks["Body"]
    finish(timer, saved.id)
    view = timer.get()
    assert view.active_session is None and view.last_session.outcome == "finished_early" and view.last_session.active_seconds == 8
    first = awards(db)
    for _ in range(2):
        timer.reopen_project(saved.id)
        finish(timer, saved.id)
    assert awards(db) == first


def test_a_countdown_left_on_a_done_task_is_reviewed_too(db, timer):
    saved, tasks = essay(db)
    timer.start(tasks["Body"], 25, str(uuid4()))
    for name in ("Intro", "Body", "Proofread"):
        set_task_completion(db, tasks[name], True)  # As ticks in Google do, leaving the countdown behind.
    preview = finish_preview(db, saved.id)
    assert preview.open_tasks == [] and preview.countdown.task_title == "Body"
    assert "countdown" in propose_action(db, timer, "finish_project", {"project_id": saved.id})["summary"]
    finish(timer, saved.id)
    assert timer.get().active_session is None


def test_only_the_chosen_project_changes_when_two_share_a_name(db, timer):
    first, _ = essay(db)
    second, tasks = essay(db)
    finish(timer, first.id)
    assert saved_project(db, second.id).completed_at is None and done(db, second.id) == {"Outline", "Research"}
    assert not get_task(db, tasks["Body"]).completed


def test_edits_and_a_new_name_while_finished_survive_the_reopen(db, timer):
    saved, tasks = essay(db)
    finish(timer, saved.id)
    rename_project(db, saved.id, "Final essay")
    update_task(db, tasks["Body"], title="Main part", notes="Kept")
    assert timer.reopen_project(saved.id).reopened_tasks == 3
    body = get_task(db, tasks["Body"])
    assert (body.title, body.notes, body.completed) == ("Main part", "Kept", False)
    assert saved_project(db, saved.id).name == "Final essay"


def test_planned_days_and_deadlines_are_untouched(db, timer):
    saved, tasks = essay(db)
    update_task(db, tasks["Proofread"], deadline="2026-10-30", estimate_minutes=45)
    for day in ("2026-10-14", "2026-10-21"):
        create_placement(db, tasks["Proofread"], day)
    planned = {name: rows for name, rows in all_rows(db).items() if "placement" in name}
    assert any(planned.values())
    finish(timer, saved.id)
    timer.reopen_project(saved.id)
    assert {name: rows for name, rows in all_rows(db).items() if "placement" in name} == planned
    task = get_task(db, tasks["Proofread"])
    assert (str(task.deadline), task.estimate_minutes) == ("2026-10-30", 45)


def test_two_finishes_at_once_tick_each_task_once(db, timer):
    saved, _ = essay(db)
    token = finish_preview(db, saved.id).preview_token
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda _: timer.finish_project(saved.id, token), range(2)))
    assert sorted(result.completed_tasks for result in results) == [0, 3]
    assert saved_project(db, saved.id).revision == saved.revision + 1
    assert timer.reopen_project(saved.id).reopened_tasks == 3


def test_a_task_added_during_a_finish_is_never_left_open_inside_it(db, timer):
    for _ in range(5):
        saved, _ = essay(db)
        token = finish_preview(db, saved.id).preview_token

        def attempt(work):
            try:
                return work()
            except InvalidInput as refused:
                return refused

        with ThreadPoolExecutor(2) as pool:
            jobs = [pool.submit(attempt, lambda: timer.finish_project(saved.id, token)),
                    pool.submit(attempt, lambda: create_task(db, "Late", project_id=saved.id))]
            results = [job.result() for job in jobs]
        assert sum(isinstance(result, InvalidInput) for result in results) == 1  # Whichever came second was refused.
        if saved_project(db, saved.id).completed_at:
            assert all(task.completed for task in list_tasks(db, saved.id))


def test_a_large_project_finishes_quickly_and_completely(db, timer):
    saved = create_project(db, "Big")
    for number in range(300):
        create_task(db, f"Task {number}", project_id=saved.id)
    started = time.perf_counter()
    assert finish(timer, saved.id).completed_tasks == 300
    assert timer.reopen_project(saved.id).reopened_tasks == 300
    assert time.perf_counter() - started < 5
    assert completion_progress(list_tasks(db, saved.id)).completed == 0


def test_a_cut_short_finish_leaves_nothing_behind(db, timer, monkeypatch):
    saved, tasks = essay(db)
    token = finish_preview(db, saved.id).preview_token
    before = all_rows(db)

    def stops(conn, task_id):
        raise RuntimeError("the app stopped here")

    monkeypatch.setattr(timer, "finish_completed_task", stops)
    with pytest.raises(RuntimeError):
        timer.finish_project(saved.id, token)
    assert all_rows(open_database(db.path)) == before
    assert TimerService(open_database(db.path), FakeClock()).finish_project(saved.id, token).completed_tasks == 3


# ------------------------------------------------------------------ names


@pytest.mark.parametrize("name", ["数学 📐", "Ana's “big” plan", "R&D (v2)", "Project", "Done", "x" * 100, "Research and Writing", "50% [draft]*"])
def test_unusual_names_work_from_create_to_reopen(db, timer, name):
    created = save(db, timer, card(ask(db, timer, f"create a project called {name}"), "create_project"))
    assert created["project"]["name"] == name
    create_task(db, "Step one", project_id=created["project"]["id"])
    save(db, timer, card(ask(db, timer, f"finish the {name} project"), "finish_project"))
    assert project(db, name).completed_at is not None
    save(db, timer, card(ask(db, timer, f"reopen the {name} project"), "reopen_project"))
    assert project(db, name).completed_at is None and not any(task.completed for task in list_tasks(db, created["project"]["id"]))


@pytest.mark.parametrize("message", ["create a project called “”", "create a project", "I need a new project", "create a project called ' '"])
def test_a_missing_name_is_asked_for(db, timer, message):
    reply = ask(db, timer, message)
    assert "What should the project be called?" in reply["answer"] and not reply["proposals"]


def test_a_name_that_is_too_long_is_refused(db, timer):
    reply = ask(db, timer, f"create a project called {'x' * 101}")
    assert "100 characters" in reply["answer"] and not reply["proposals"]


# ------------------------------------------------------------------ everyday chat wording


@pytest.fixture
def paper(db):
    """A project whose task titles do not repeat its name."""
    saved = create_project(db, "Essay")
    create_task(db, "Read sources", project_id=saved.id)
    return saved


@pytest.mark.parametrize("message", ["FINISH PROJECT ESSAY", "  finish   project\n Essay  ", "finsh the Essay project", "compelte the Essay project",
                                     "finish project 'Essay'", "finish project “Essay”"])
def test_typos_capitals_and_spacing_still_finish(db, timer, paper, message):
    assert card(ask(db, timer, message), "finish_project")["arguments"] == {"project_id": paper.id}


@pytest.mark.parametrize("message", ["reopen Essay", "Reopen essay!", "reopen the project called Essay"])
def test_reopen_works_without_the_word_project(db, timer, paper, message):
    finish(timer, paper.id)
    assert card(ask(db, timer, message), "reopen_project")["arguments"] == {"project_id": paper.id}


def test_reopen_without_the_word_project_prefers_a_task(db, timer, paper):
    finish(timer, paper.id)
    chore = create_task(db, "Essay")
    set_task_completion(db, chore.id, True)
    route = {"intent": "complete_task", "task": "Essay", "complete": False}
    assert all(item["kind"] != "reopen_project" for item in ask(db, timer, "reopen Essay", route=route)["proposals"])


@pytest.mark.parametrize("message", ["finish all projects", "finish every project", "mark all my projects as done", "close all of my projects"])
def test_all_projects_are_offered_one_by_one(db, timer, paper, message):
    create_project(db, "Garden")
    reply = ask(db, timer, message)
    assert ONE_AT_A_TIME in reply["answer"] and not reply["proposals"]
    assert prompts(reply) == ["Finish the Essay project", "Finish the Garden project"]


def test_all_projects_when_there_are_none(db, timer, paper):
    assert "no finished project" in ask(db, timer, "reopen all projects")["answer"]
    finish(timer, paper.id)
    assert "no open project" in ask(db, timer, "finish all projects")["answer"]
    assert prompts(ask(db, timer, "reopen every project")) == ["Reopen the Essay project"]


@pytest.mark.parametrize("message", ["create two projects called Art and Music", "create projects Art and Music", "make projects: Art, Music"])
def test_several_new_projects_are_offered_one_by_one(db, timer, message):
    reply = ask(db, timer, message)
    assert ONE_AT_A_TIME in reply["answer"] and prompts(reply) == ["Create a project called Art", "Create a project called Music"]
    assert card(ask(db, timer, prompts(reply)[1]), "create_project")["arguments"] == {"name": "Music"}


def test_every_offered_button_works_even_for_a_project_named_project(db, timer):
    saved = create_project(db, "Project")
    reply = ask(db, timer, "finish all projects")
    assert card(ask(db, timer, prompts(reply)[0]), "finish_project")["arguments"] == {"project_id": saved.id}


def test_when_it_was_finished(db, timer, paper):
    assert "still open" in ask(db, timer, "when was the Essay project finished?")["answer"]
    finish(timer, paper.id)
    assert "was finished on" in ask(db, timer, "when was the Essay project finished?")["answer"]


@pytest.mark.parametrize("message", ["finish the Essay project today", "finish the Essay project right now", "mark the Essay project as done today"])
def test_today_and_now_mean_now(db, timer, paper, message):
    assert card(ask(db, timer, message), "finish_project")["arguments"] == {"project_id": paper.id}


@pytest.mark.parametrize("message", ["finish the Essay project tomorrow", "finish the Essay project on Friday", "close the Essay project next Tuesday",
                                     "close the Essay project next week", "finish the Essay project later", "I need to finish the Essay project by Friday"])
def test_another_day_is_said_to_be_impossible_and_never_dropped(db, timer, paper, message):
    reply = ask(db, timer, message)
    assert "not planned for a day" in reply["answer"] and not reply["proposals"] and prompts(reply) == ["Finish the Essay project"]


@pytest.mark.parametrize("message", ["the Essay project isn't done", "the Essay project is not finished yet"])
def test_saying_it_is_not_done_never_finishes_it(db, timer, paper, message):
    reply = ask(db, timer, message)
    assert "still open" in reply["answer"] and not reply["proposals"] and prompts(reply) == []
    finish(timer, paper.id)
    assert prompts(ask(db, timer, message)) == ["Reopen the Essay project"]


def test_undo_finishing_means_reopen(db, timer, paper):
    finish(timer, paper.id)
    assert card(ask(db, timer, "undo finishing the Essay project"), "reopen_project")["arguments"] == {"project_id": paper.id}


def test_the_default_project_is_refused_in_chat(db, timer):
    default = next(item for item in list_projects(db) if item.is_default)
    reply = ask(db, timer, f"finish the {default.name} project")
    assert "cannot be finished" in reply["answer"] and not reply["proposals"]


# ------------------------------------------------------------------ the next message


@pytest.fixture
def lab(db):
    saved = create_project(db, "Biology lab")
    create_task(db, "Dissect frog", project_id=saved.id)
    return saved


def follow(db, timer, first, second):
    """The second message as the page sends it while the first reply is the last one, its card still open."""
    reply = ask(db, timer, first)
    return ask(db, timer, second, focus=reply["focus"], recent=reply["recent"], draft=reply["draft"],
               history=[{"question": first, "answer": reply["answer"]}])


@pytest.mark.parametrize("second", ["no, I meant the Essay project", "sorry, finish the Essay project", "actually the Essay project", "no, Essay"])
def test_a_correction_replaces_the_card(db, timer, paper, lab, second):
    reply = follow(db, timer, "finish the Biology lab project", second)
    assert card(reply, "finish_project")["arguments"] == {"project_id": paper.id} and reply["replaces"]


def test_a_new_name_replaces_the_create_card(db, timer):
    reply = follow(db, timer, "create a project called Thesis", "no, call it Dissertation")
    assert card(reply, "create_project")["arguments"] == {"name": "Dissertation"} and reply["replaces"]


@pytest.mark.parametrize("first", ["create a project called Thesis", "finish the Essay project"])
def test_never_mind_closes_the_card(db, timer, paper, first):
    reply = follow(db, timer, first, "never mind")
    assert reply["answer"] == "OK, cancelled. Nothing was changed." and reply["replaces"]


@pytest.mark.parametrize("second", ["finish it", "mark it as done", "I'm done with it"])
def test_it_means_the_project_just_named(db, timer, paper, lab, second):
    assert card(follow(db, timer, "is the Essay project done?", second), "finish_project")["arguments"] == {"project_id": paper.id}


def test_it_after_a_change_was_applied(db, timer, paper):
    applied = save(db, timer, card(ask(db, timer, "finish the Essay project"), "finish_project"))
    assert "was finished on" in ask(db, timer, "is it done?", focus=applied["focus"])["answer"]
    assert card(ask(db, timer, "reopen it", focus=applied["focus"]), "reopen_project")["arguments"] == {"project_id": paper.id}


def test_an_empty_finished_project_is_not_counted_as_0_of_0(db, timer):
    saved = create_project(db, "Empty")
    finish(timer, saved.id)
    assert "with no tasks." in ask(db, timer, "is the Empty project done?")["answer"]


def test_a_changed_or_invented_card_is_never_trusted(db, timer, paper):
    unknown = {"kind": "finish_project", "project_id": "missing"}
    assert card(ask(db, timer, "no, the Essay project", draft=unknown), "finish_project")["arguments"] == {"project_id": paper.id}
    with pytest.raises(AssistantError):
        ask(db, timer, "no, the Essay project", draft={**unknown, "sql": "x"})
    assert not ask(db, timer, "finish it", focus={"area": "projects", "ids": ["missing"]}, route={"intent": "other"})["proposals"]


def test_reopen_this_project_ignores_an_open_selection(db, timer, paper, lab):
    finish(timer, paper.id)
    reply = ask(db, timer, "reopen this project", context={"project_id": lab.id, "date": None})
    assert "Which project should I reopen?" in reply["answer"] and prompts(reply) == ["Reopen the Essay project"]


@pytest.mark.parametrize("second,offered", [("and finish the Biology lab project", "Finish the Biology lab project"),
                                            ("and start a new project called Thesis", "Create a project called Thesis")])
def test_reopen_with_a_second_request(db, timer, paper, lab, second, offered):
    finish(timer, paper.id)
    reply = ask(db, timer, f"reopen the Essay project {second}")
    assert card(reply, "reopen_project")["arguments"] == {"project_id": paper.id} and prompts(reply) == [offered]


@pytest.mark.parametrize("message", ["finish the Essay project and start another", "finish the Essay project and start a new one"])
def test_another_means_a_new_project(db, timer, paper, message):
    reply = ask(db, timer, message)
    assert card(reply, "finish_project") and "Create a project called NAME" in reply["answer"] and "Not included" not in reply["answer"]


def test_a_question_after_the_new_name_is_not_part_of_it(db, timer, paper):
    reply = ask(db, timer, "finish the Essay project and then create a new project called Thesis and tell me which projects are open")
    assert card(reply, "finish_project") and "Create a project called Thesis" in prompts(reply) and not any("tell me" in text for text in prompts(reply) if text.startswith("Create"))
    assert card(ask(db, timer, "create a project called Art and show me my projects"), "create_project")["arguments"] == {"name": "Art"}


def test_not_wanting_a_new_one_still_finishes(db, timer, paper):
    assert card(ask(db, timer, "finish the Essay project but don't create a new project"), "finish_project")


@pytest.mark.parametrize("message", ["Add projects section to portfolio and resume", "add projects page and contact page", "create projects folder and readme",
                                     "Finnish project", "Creative project", "creative project: poster", "Created project Biology"])
def test_ordinary_tasks_are_not_taken_for_project_changes(db, timer, paper, message):
    reply = ask(db, timer, message, route={"intent": "other"}, context={"project_id": paper.id, "date": None})
    assert not any(item["kind"].endswith("_project") for item in reply["proposals"]) and "one project at a time" not in reply["answer"]


def test_missed_and_closed_week_numbers_stay_after_finish_and_reopen(db, timer):
    from datetime import timedelta
    from backend.domain.calendar import application_today
    from backend.domain.planning import week_bounds
    from backend.domain.statistics import get_statistics
    from backend.domain.weeks import close_week, preview_close

    saved, tasks = essay(db)
    last_week = week_bounds(application_today()[0])[0] - timedelta(7)
    for name in ("Outline", "Body", "Intro"):
        create_placement(db, tasks[name], last_week)
    close_week(db, last_week, preview_close(db, last_week).preview_token)

    def weeks():
        return [(week.completed, week.total, week.missed) for week in get_statistics(db).weeks]

    before = weeks()
    assert (1, 3, 2) in before
    finish(timer, saved.id)
    assert weeks() == before
    timer.reopen_project(saved.id)
    assert weeks() == before


# ------------------------------------------------------------------ Undo in an odd order


def test_undo_of_a_new_project_is_refused_once_it_is_finished(db, timer):
    op = key()
    created = save(db, timer, propose_action(db, timer, "create_project", {"name": "Biology"}), op)["project"]
    finish(timer, created["id"])
    before = all_rows(db)
    with pytest.raises(ActionConflict):
        undo_action(db, op, key())
    assert all_rows(db) == before


def test_undo_of_a_finish_is_refused_after_a_reopen_and_a_second_finish(db, timer, paper):
    op = key()
    save(db, timer, propose_action(db, timer, "finish_project", {"project_id": paper.id}), op)
    for change in (timer.reopen_project, lambda project_id: finish(timer, project_id)):
        change(paper.id)
        before = all_rows(db)
        with pytest.raises(ActionConflict):
            undo_action(db, op, key())
        assert all_rows(db) == before


def test_an_old_finish_card_does_nothing_new_after_the_page_finished_it(db, timer, paper):
    proposal = propose_action(db, timer, "finish_project", {"project_id": paper.id})
    finish(timer, paper.id)
    before = all_rows(db)
    with pytest.raises(ActionConflict):
        save(db, timer, proposal)
    assert all_rows(db) == before
