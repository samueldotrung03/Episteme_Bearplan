"""Three task levels in the modules that only read the tree: Google Tasks, answers, week history, the Assistant."""
from __future__ import annotations

from datetime import timedelta
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest

from backend.domain import assistant_answers
from backend.domain.action_library import told_apart
from backend.domain.calendar import application_today
from backend.domain.planning import create_placement
from backend.domain.projects import create_project
from backend.domain.tasks import create_task, get_task, list_tasks, move_task, update_task
from backend.domain.weeks import get_carryover
from tests import test_google_tasks as google
from tests.test_assistant import FakeProvider
from tests.test_assistant_actions import ask as ask_action
from tests.test_assistant_answers import ask as ask_question
from tests.test_weeks import SOURCE, closed

# --------------------------------------------------------------------------- Google Tasks


class StrictTasks(google.FakeTasks):
    """Refuses any move that would nest Google tasks two deep, even for a moment."""

    def move_task(self, list_id, task_id, parent):
        if parent:
            items = self.items[list_id]
            assert parent != task_id and not items[parent].get("parent"), "the new parent is a subtask itself"
            assert not any(item.get("parent") == task_id and not item.get("deleted") for item in items.values()), \
                "the moved task still has subtasks"
        return super().move_task(list_id, task_id, parent)


@pytest.fixture
def tree(db):
    """Course: Essay > Outline > Sources, all in one project."""
    project = create_project(db, "Course")
    essay = create_task(db, "Essay", project_id=project.id)
    outline = create_task(db, "Outline", parent_id=essay.id)
    sources = create_task(db, "Sources", parent_id=outline.id)
    return project, essay, outline, sources


def synced(db, fake):
    google.run(db, fake)
    return fake.live(fake.list_named("Course"))


def assert_settled(db, fake):
    fake.calls.clear()
    google.run(db, fake)
    assert fake.calls == []


def test_google_shows_a_third_level_task_under_its_top_level_task(db, tree):
    _, _, outline, sources = tree
    fake = StrictTasks()
    items = synced(db, fake)
    assert "parent" not in items["Essay"]
    assert items["Outline"]["parent"] == items["Sources"]["parent"] == items["Essay"]["id"]
    assert get_task(db, sources.id).parent_id == outline.id  # BearPlans keeps its own nesting.
    assert_settled(db, fake)


def test_google_date_of_a_container_covers_its_whole_subtree(db, tree):
    day = google.TODAY + timedelta(days=2)
    create_placement(db, tree[3].id, day)
    items = synced(db, StrictTasks())
    assert all(items[title]["due"].startswith(day.isoformat()) for title in ("Essay", "Outline", "Sources"))


def test_google_gets_a_parent_created_after_its_subtask_first(db):
    project = create_project(db, "Course")
    older = create_task(db, "Older", project_id=project.id)
    newer = create_task(db, "Newer", project_id=project.id)
    move_task(db, older.id, newer.id)
    fake = StrictTasks()
    items = synced(db, fake)
    assert items["Older"]["parent"] == items["Newer"]["id"]
    assert_settled(db, fake)


def test_google_follows_a_task_moved_with_its_subtask_and_back(db):
    project = create_project(db, "Course")
    outline = create_task(db, "Outline", project_id=project.id)
    create_task(db, "Sources", parent_id=outline.id)
    essay = create_task(db, "Essay", project_id=project.id)
    fake = StrictTasks()
    ids = {title: item["id"] for title, item in synced(db, fake).items()}

    move_task(db, outline.id, essay.id)
    items = synced(db, fake)
    assert items["Outline"]["parent"] == items["Sources"]["parent"] == ids["Essay"]
    assert {title: item["id"] for title, item in items.items()} == ids
    assert_settled(db, fake)

    move_task(db, outline.id, None)
    items = synced(db, fake)
    assert "parent" not in items["Outline"] and items["Sources"]["parent"] == ids["Outline"]
    assert_settled(db, fake)


def test_google_swaps_a_task_with_its_own_subtask(db):
    project = create_project(db, "Course")
    first = create_task(db, "First", project_id=project.id)
    second = create_task(db, "Second", parent_id=first.id)
    fake = StrictTasks()
    synced(db, fake)
    move_task(db, second.id, None)
    move_task(db, first.id, second.id)
    items = synced(db, fake)
    assert "parent" not in items["Second"] and items["First"]["parent"] == items["Second"]["id"]
    assert_settled(db, fake)


def test_moving_within_the_same_top_level_task_sends_no_google_move(db, tree):
    _, essay, _, sources = tree
    fake = StrictTasks()
    synced(db, fake)
    move_task(db, sources.id, essay.id)
    fake.calls.clear()
    synced(db, fake)
    assert "move_task" not in fake.calls


def test_editing_a_third_level_task_updates_the_same_google_task(db, tree):
    fake = StrictTasks()
    before = synced(db, fake)["Sources"]["id"]
    update_task(db, tree[3].id, title="Find sources")
    assert synced(db, fake)["Find sources"]["id"] == before


# --------------------------------------------------------------------------- Assistant answers


def test_time_on_a_task_includes_its_whole_subtree(db, tree, monkeypatch):
    _, _, outline, sources = tree
    minute = 60_000_000
    saved = [SimpleNamespace(task_id=task.id, title=task.title, active_microseconds=minutes * minute, session_count=1)
             for task, minutes in ((outline, 5), (sources, 20))]
    monkeypatch.setattr(assistant_answers, "get_statistics", lambda db, now=None: SimpleNamespace(tasks=saved, days=[]))
    reply, provider = ask_question(db, {"topic": "time", "task": "Essay"}, "How much time did I spend on Essay?")
    assert provider.messages == []
    assert "25 min of saved active time across 2 saved sessions, including its subtasks" in reply["answer"]


def test_planned_days_of_a_task_include_its_whole_subtree(db, tree):
    create_placement(db, tree[3].id, application_today()[0])
    reply, provider = ask_question(db, {"topic": "plan", "task": "Essay"}, "When is Essay planned?")
    assert provider.messages == []
    assert "is planned for" in reply["answer"] and "Sources" in reply["answer"]


# --------------------------------------------------------------------------- week history


def test_closed_week_keeps_every_ancestor_of_a_placed_task(db, tree):
    _, essay, outline, sources = tree
    create_task(db, "Unplanned sibling", parent_id=outline.id)
    create_placement(db, sources.id, SOURCE)
    snapshot = closed(db)
    assert [(task.title, task.parent_id, task.parent_title) for task in snapshot.tasks] == [
        ("Essay", None, None), ("Outline", essay.id, "Essay"), ("Sources", outline.id, "Outline")]
    assert (snapshot.completed, snapshot.total) == (0, 1)
    assert [candidate.task_id for candidate in get_carryover(db, SOURCE).candidates] == [sources.id]


def test_closed_week_keeps_its_ancestors_after_the_task_moves(db, tree):
    _, essay, _, sources = tree
    create_placement(db, sources.id, SOURCE)
    before = closed(db)
    move_task(db, sources.id, essay.id)
    assert closed(db) == before


# --------------------------------------------------------------------------- Assistant actions


def add_under(db, parent, title="Find books"):
    route = {"intent": "create_task", "title": title, "parent": parent}
    return ask_action(db, FakeProvider(routes=[route]), f'Add a subtask called "{title}" under {parent}')


def test_assistant_adds_a_subtask_under_a_subtask(db, tree):
    reply = add_under(db, "Outline")
    assert reply["kind"] == "proposal", reply["answer"]
    assert reply["proposals"][0]["arguments"] == {"title": "Find books", "parent_id": tree[2].id}


def test_assistant_reads_a_subtask_parent_from_the_users_words(db, tree):
    route = {"intent": "create_task", "title": "Find books"}
    reply = ask_action(db, FakeProvider(routes=[route]), 'Add a subtask called "Find books" under Outline')
    assert reply["kind"] == "proposal", reply["answer"]
    assert reply["proposals"][0]["arguments"]["parent_id"] == tree[2].id


def test_assistant_does_not_offer_a_third_level_task_as_a_parent(db, tree):
    reply = add_under(db, "Sources")
    assert reply["kind"] == "clarify" and reply["proposals"] == []
    assert reply["clarification"]["questions"] == [
        "“Sources” is already at the deepest level, so nothing can go under it. Which existing task or subtask should it go under?"]


@pytest.fixture
def reading(db):
    """A subtask called Reading in History."""
    history = create_project(db, "History")
    essay = create_task(db, "Essay", project_id=history.id)
    return create_task(db, "Reading", parent_id=essay.id)


@pytest.mark.parametrize("details", [{}, {"parent": "Reading"}, {"project": "Reading"}])
@pytest.mark.parametrize("slot", ["parent_id", "project_id"])
def test_a_name_shared_by_a_subtask_and_a_project_is_asked_about(db, reading, details, slot):
    project = create_project(db, "Reading")
    route = {"intent": "create_task", "title": "Find books", **details}
    reply = ask_action(db, FakeProvider(routes=[route]), 'Add a task called "Find books" under Reading')
    assert reply["kind"] == "clarify" and reply["proposals"] == [], reply["answer"]
    clarification = reply["clarification"]
    assert clarification["questions"] == ["“Reading” is both a subtask and a project. Which one should the new task go in?"]
    assert clarification["choices"] == {
        "parent_id": [{"value": reading.id, "label": "Reading — History / Essay (incomplete)"}],
        "project_id": [{"value": project.id, "label": "Reading — project"}]}
    value = clarification["choices"][slot][0]["value"]
    chosen = ask_action(db, FakeProvider(), "", pending=clarification["pending"], choice={"slot": slot, "value": value})
    assert chosen["kind"] == "proposal", chosen["answer"]
    arguments = chosen["proposals"][0]["arguments"]
    assert {name: arguments.get(name) for name in ("parent_id", "project_id")} == {"parent_id": None, "project_id": None, slot: value}


def test_a_subtask_title_no_project_shares_is_the_parent(db, reading):
    reply = add_under(db, "Reading")
    assert reply["kind"] == "proposal", reply["answer"]
    assert reply["proposals"][0]["arguments"] == {"title": "Find books", "parent_id": reading.id}


def test_under_task_says_the_subtask_is_meant_and_not_the_project(db, reading):
    create_project(db, "Reading")
    route = {"intent": "create_task", "title": "Find books", "parent": "Reading"}
    reply = ask_action(db, FakeProvider(routes=[route]), 'Add "Find books" under the task Reading')
    assert reply["kind"] == "proposal", reply["answer"]
    assert reply["proposals"][0]["arguments"]["parent_id"] == reading.id


def test_choices_show_the_full_path_of_same_named_tasks(db):
    project = create_project(db, "Course")
    for top in ("Essay", "Report"):
        parent = create_task(db, top, project_id=project.id)
        outline = create_task(db, "Outline", parent_id=parent.id)
        create_task(db, "Sources", parent_id=outline.id)
    reply = ask_action(db, FakeProvider(routes=[{"intent": "complete_task", "task": "Sources"}]), "Complete Sources")
    assert reply["kind"] == "clarify"
    labels = {choice["label"] for choice in reply["clarification"]["choices"]["task_id"]}
    assert labels == {"Sources — Course / Essay › Outline (incomplete)", "Sources — Course / Report › Outline (incomplete)"}


@pytest.mark.parametrize("timezone", [None, "America/Los_Angeles"])
def test_tasks_with_the_same_path_of_titles_are_told_apart(db, monkeypatch, timezone):
    if timezone is None:
        monkeypatch.delenv("BEARPLANS_TIMEZONE", raising=False)
    else:
        monkeypatch.setenv("BEARPLANS_TIMEZONE", timezone)
    project = create_project(db, "Course")
    twins = []
    for _ in range(2):
        parent = create_task(db, "Essay", project_id=project.id)
        outline = create_task(db, "Outline", parent_id=parent.id)
        twins.append(create_task(db, "Sources", parent_id=outline.id))
    details = [told_apart(task, list_tasks(db)) for task in twins]
    assert all(details) and details[0] != details[1]
    for task, detail in zip(twins, details, strict=True):
        created = task.created_at.astimezone(ZoneInfo(timezone) if timezone else None)
        assert f"created {created:%Y-%m-%d %H:%M:%S}" in detail
