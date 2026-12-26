"""A loose idea is always saved, and becomes a task only with a place, a deadline and an estimate."""

from __future__ import annotations

import json
import sqlite3
from datetime import date
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from backend.app import MAX_REQUEST_BYTES
from backend.domain.ai_proposals import ProposalConflict, undo as undo_list
from backend.domain.assistant_actions import ActionConflict, apply_action, propose_action, undo_action
from backend.domain.errors import InvalidInput
from backend.domain.ideas import MAX_IDEAS_PER_PROJECT, create_idea, finish_idea, list_ideas, update_idea
from backend.domain.planning import create_placement
from backend.domain.projects import Project, _set_finished_tx, create_project
from backend.domain.tasks import Task, create_task, get_task, list_tasks, remove_subtask
from backend.domain.timer import TimerService
from backend.storage.db import Database
from backend.storage.migrations import Migration, MigrationError, current_version, load_migrations, migrate
from tests import test_ai_proposals as ai
from tests.test_timer import FakeClock

DUE = "2099-03-04"
PAST = "2020-03-04"
MISSING_ID = "00000000-0000-4000-8000-000000000099"
COMPLETE = {"top_level": True, "deadline": DUE, "estimate_minutes": 45}


@pytest.fixture
def project(db: Database) -> Project:
    return create_project(db, "Math 55")


@pytest.fixture
def idea(client: TestClient, project: Project) -> dict:
    response = client.post(f"/api/projects/{project.id}/ideas", json={"title": "Try a proof by induction"})
    assert response.status_code == 201
    return response.json()


def ideas(client: TestClient, project: Project) -> list[dict]:
    response = client.get(f"/api/projects/{project.id}/ideas")
    assert response.status_code == 200
    return response.json()["ideas"]


def patch(client: TestClient, idea: dict, **fields) -> dict:
    response = client.patch(f"/api/ideas/{idea['id']}", json=fields)
    assert response.status_code == 200, response.text
    return response.json()


def finish_project(db: Database, project: Project) -> None:
    with db.write() as conn:
        _set_finished_tx(conn, project.id, "2026-03-04T12:00:00.000000Z")


def third_level(db: Database, project: Project) -> Task:
    parent = None
    for title in ("Essay", "Draft", "Outline"):
        parent = create_task(db, title, project_id=project.id, parent_id=parent.id if parent else None)
    return parent


# --------------------------------------------------------------------------- create, list, delete


def test_a_new_idea_has_only_a_title(client: TestClient, db: Database, project: Project, idea: dict) -> None:
    assert {key: value for key, value in idea.items() if key not in {"id", "created_at", "updated_at"}} == {
        "project_id": project.id, "title": "Try a proof by induction", "top_level": False, "parent_id": None,
        "deadline": None, "estimate_minutes": None, "missing": ["level", "deadline", "estimate"],
    }
    assert ideas(client, project) == [idea]
    assert list_tasks(db) == []


def test_ideas_are_listed_oldest_first_and_per_project(client: TestClient, db: Database, project: Project) -> None:
    other = create_project(db, "History")
    for title in ("First", "Second"):
        create_idea(db, project.id, title)
    create_idea(db, other.id, "Elsewhere")
    assert [item["title"] for item in ideas(client, project)] == ["First", "Second"]
    assert [item["title"] for item in ideas(client, other)] == ["Elsewhere"]


@pytest.mark.parametrize("body", [
    {}, {"title": ""}, {"title": "   "}, {"title": None}, {"title": 5}, {"title": "x" * 201},
    {"title": "Fine", "deadline": DUE},
])
def test_bad_new_ideas_are_refused(client: TestClient, project: Project, body: dict) -> None:
    assert client.post(f"/api/projects/{project.id}/ideas", json=body).status_code == 422
    assert ideas(client, project) == []


def test_an_unknown_project_is_refused_as_elsewhere(client: TestClient) -> None:
    path = f"/api/projects/{MISSING_ID}/ideas"
    for response in (client.get(path), client.post(path, json={"title": "Lost"})):
        assert response.status_code == 422 and response.json()["error"]["field"] == "project_id"


def test_an_empty_title_asks_for_the_idea_not_a_task(client: TestClient, db: Database, project: Project, idea: dict) -> None:
    for response in (
        client.post(f"/api/projects/{project.id}/ideas", json={"title": " "}),
        client.patch(f"/api/ideas/{idea['id']}", json={"title": " "}),
    ):
        assert response.status_code == 422 and response.json()["error"]["message"] == "Enter a title for the idea."
    with pytest.raises(InvalidInput, match="Enter a task title."):
        create_task(db, " ", project_id=project.id)


def test_a_project_holds_a_limited_number_of_ideas(client: TestClient, db: Database, project: Project) -> None:
    assert MAX_IDEAS_PER_PROJECT == 200
    for number in range(MAX_IDEAS_PER_PROJECT):
        create_idea(db, project.id, f"Idea {number}")
    path = f"/api/projects/{project.id}/ideas"
    full = client.post(path, json={"title": "One more"})
    assert full.status_code == 422
    assert full.json()["error"]["message"] == "This project already has 200 ideas. Finish or delete some first."
    saved = ideas(client, project)
    assert len(saved) == MAX_IDEAS_PER_PROJECT
    # The limit is per project, and deleting one makes room.
    create_idea(db, create_project(db, "History").id, "Elsewhere")
    assert client.delete(f"/api/ideas/{saved[0]['id']}").status_code == 204
    assert client.post(path, json={"title": "One more"}).status_code == 201


def test_an_oversized_body_is_refused_before_parsing(client: TestClient, project: Project, idea: dict) -> None:
    # Not valid JSON, so anything that parsed it would answer 422 instead.
    request = {"content": b"x" * (MAX_REQUEST_BYTES + 1), "headers": {"Content-Type": "application/json"}}
    for method, path in (
        ("POST", f"/api/projects/{project.id}/ideas"), ("PATCH", f"/api/ideas/{idea['id']}"),
        ("POST", f"/api/ideas/{idea['id']}/finish"),
    ):
        response = client.request(method, path, **request)
        assert response.status_code == 413 and response.json()["error"]["code"] == "payload_too_large"
    assert ideas(client, project) == [idea]


def test_deleting_an_idea(client: TestClient, project: Project, idea: dict) -> None:
    response = client.delete(f"/api/ideas/{idea['id']}")
    assert response.status_code == 204 and response.content == b""
    assert ideas(client, project) == []


def test_unknown_ideas_are_not_found(client: TestClient) -> None:
    path = f"/api/ideas/{MISSING_ID}"
    for response in (
        client.patch(path, json={"title": "New"}), client.patch(path, json={}), client.delete(path),
        client.post(f"{path}/finish", json=COMPLETE),
    ):
        assert response.status_code == 404 and response.json()["error"]["code"] == "not_found"


# --------------------------------------------------------------------------- update


def test_only_sent_fields_change_and_null_clears(client: TestClient, project: Project, idea: dict) -> None:
    saved = patch(client, idea, title="  Induction  ", deadline=DUE, estimate_minutes=30, top_level=True)
    assert (saved["title"], saved["deadline"], saved["estimate_minutes"], saved["top_level"]) == ("Induction", DUE, 30, True)
    assert saved["missing"] == [] and ideas(client, project) == [saved]
    cleared = patch(client, idea, deadline=None)
    assert (cleared["deadline"], cleared["estimate_minutes"], cleared["missing"]) == (None, 30, ["deadline"])
    assert patch(client, idea, estimate_minutes=None)["missing"] == ["deadline", "estimate"]
    assert patch(client, idea, top_level=None)["missing"] == ["level", "deadline", "estimate"]


def test_an_empty_update_changes_nothing(client: TestClient, idea: dict) -> None:
    assert patch(client, idea) == idea


def test_main_task_and_parent_replace_each_other(client: TestClient, db: Database, project: Project, idea: dict) -> None:
    parent = create_task(db, "Essay", project_id=project.id)
    assert patch(client, idea, top_level=True)["top_level"] is True
    under = patch(client, idea, parent_id=parent.id)
    assert (under["top_level"], under["parent_id"]) == (False, parent.id) and "level" not in under["missing"]
    main = patch(client, idea, top_level=True)
    assert (main["top_level"], main["parent_id"]) == (True, None)
    # Clearing the side that is not chosen leaves the chosen one.
    assert patch(client, idea, parent_id=None)["top_level"] is True
    patch(client, idea, parent_id=parent.id)
    assert patch(client, idea, top_level=False)["parent_id"] == parent.id
    assert "level" in patch(client, idea, parent_id=None)["missing"]


def test_both_levels_at_once_are_refused(client: TestClient, db: Database, project: Project, idea: dict) -> None:
    parent = create_task(db, "Essay", project_id=project.id)
    response = client.patch(f"/api/ideas/{idea['id']}", json={"top_level": True, "parent_id": parent.id})
    assert response.status_code == 422 and response.json()["error"]["field"] == "parent_id"
    assert ideas(client, project) == [idea]


@pytest.mark.parametrize(("fields", "field"), [
    ({"title": None}, "title"), ({"title": " "}, "title"), ({"title": 1}, "title"),
    ({"deadline": "20990304"}, "deadline"), ({"deadline": "2099-02-30"}, "deadline"), ({"deadline": PAST}, "deadline"),
    ({"estimate_minutes": 0}, "estimate_minutes"), ({"estimate_minutes": 10081}, "estimate_minutes"),
    ({"estimate_minutes": True}, "estimate_minutes"), ({"estimate_minutes": "30"}, "estimate_minutes"),
    ({"top_level": 1}, "top_level"), ({"parent_id": MISSING_ID}, "parent_id"), ({"parent_id": 3}, "parent_id"),
    ({"project_id": MISSING_ID}, "project_id"),
])
def test_bad_updates_save_nothing(client: TestClient, project: Project, idea: dict, fields: dict, field: str) -> None:
    good = {} if "title" in fields else {"title": "Not saved either"}
    response = client.patch(f"/api/ideas/{idea['id']}", json={**good, **fields})
    assert response.status_code == 422 and response.json()["error"]["field"] == field
    assert ideas(client, project) == [idea]


def test_a_stored_deadline_may_be_sent_again_after_it_passes(db: Database, project: Project) -> None:
    idea = create_idea(db, project.id, "Late")
    update_idea(db, idea.id, {"deadline": "2026-03-04"}, today=date(2026, 3, 4))
    again = update_idea(db, idea.id, {"deadline": "2026-03-04", "title": "Later"}, today=date(2026, 3, 5))
    assert (again.title, again.deadline) == ("Later", date(2026, 3, 4))


def test_a_parent_from_another_project_is_refused(client: TestClient, db: Database, project: Project, idea: dict) -> None:
    foreign = create_task(db, "Elsewhere", project_id=create_project(db, "History").id)
    for response in (
        client.patch(f"/api/ideas/{idea['id']}", json={"parent_id": foreign.id}),
        client.post(f"/api/ideas/{idea['id']}/finish", json={"parent_id": foreign.id, "deadline": DUE, "estimate_minutes": 5}),
    ):
        assert response.status_code == 422 and response.json()["error"]["field"] == "parent_id"
    assert ideas(client, project) == [idea]


def test_a_parent_id_that_cannot_be_saved_is_refused(client: TestClient, project: Project, idea: dict) -> None:
    # json.dumps escapes the lone surrogate, as a browser would.
    body = json.dumps({"parent_id": "\ud800"})
    headers = {"Content-Type": "application/json"}
    path = f"/api/ideas/{idea['id']}"
    for response in (client.patch(path, content=body, headers=headers), client.post(f"{path}/finish", content=body, headers=headers)):
        assert response.status_code == 422 and response.json()["error"]["field"] == "parent_id"
    assert ideas(client, project) == [idea]


@pytest.mark.parametrize("use", ["planned", "countdown"])
def test_a_parent_that_cannot_take_subtasks_is_refused_when_chosen(
    client: TestClient, db: Database, project: Project, idea: dict, use: str,
) -> None:
    parent = create_task(db, "Essay", project_id=project.id)
    if use == "planned":
        create_placement(db, parent.id, "2099-01-01")
    else:
        TimerService(db, FakeClock()).start(parent.id, 25, str(uuid4()))
    response = client.patch(f"/api/ideas/{idea['id']}", json={"parent_id": parent.id})
    assert response.status_code == 422 and response.json()["error"]["field"] == "parent_id"
    assert ideas(client, project) == [idea]


@pytest.mark.parametrize("change", ["planned", "moved"])
def test_an_unchanged_parent_may_be_sent_again_after_it_becomes_unusable(
    client: TestClient, db: Database, project: Project, idea: dict, change: str,
) -> None:
    parent = create_task(db, "Essay", project_id=project.id)
    patch(client, idea, parent_id=parent.id)
    if change == "planned":
        create_placement(db, parent.id, "2099-01-01")
    else:
        other = create_project(db, "History")
        with db.write() as conn:
            conn.execute("UPDATE tasks SET project_id = ? WHERE id = ?", (other.id, parent.id))
    again = patch(client, idea, parent_id=parent.id, title="Renamed")
    assert (again["title"], again["parent_id"]) == ("Renamed", parent.id)
    # Finishing still checks it.
    details = {"parent_id": parent.id, "deadline": DUE, "estimate_minutes": 5}
    refused = client.post(f"/api/ideas/{idea['id']}/finish", json=details)
    assert refused.status_code == 422 and refused.json()["error"]["field"] == "parent_id"
    assert ideas(client, project) == [again]


def test_a_deleted_parent_leaves_the_other_details(client: TestClient, db: Database, project: Project, idea: dict) -> None:
    parent = create_task(db, "Essay", project_id=project.id)
    patch(client, idea, parent_id=parent.id, deadline=DUE, estimate_minutes=45)
    with db.write() as conn:
        conn.execute("DELETE FROM tasks WHERE id = ?", (parent.id,))
    [kept] = ideas(client, project)
    assert (kept["parent_id"], kept["deadline"], kept["estimate_minutes"]) == (None, DUE, 45)
    assert kept["missing"] == ["level"]


# --------------------------------------------------------------------------- finish


def test_finishing_makes_a_main_task_and_removes_the_idea(client: TestClient, db: Database, project: Project, idea: dict) -> None:
    patch(client, idea, **COMPLETE)
    response = client.post(f"/api/ideas/{idea['id']}/finish", json={})
    assert response.status_code == 200
    task = response.json()["task"]
    assert (task["title"], task["project_id"], task["parent_id"]) == (idea["title"], project.id, None)
    assert (task["deadline"], task["estimate_minutes"], task["completed"]) == (DUE, 45, False)
    assert [item.id for item in list_tasks(db)] == [task["id"]]
    assert ideas(client, project) == []
    assert client.post(f"/api/ideas/{idea['id']}/finish", json={}).status_code == 404


def test_finishing_needs_no_body(client: TestClient, idea: dict) -> None:
    patch(client, idea, **COMPLETE)
    assert client.post(f"/api/ideas/{idea['id']}/finish").status_code == 200


def test_finishing_saves_sent_details_and_makes_a_subtask(client: TestClient, db: Database, project: Project, idea: dict) -> None:
    parent = create_task(db, "Essay", project_id=project.id)
    patch(client, idea, top_level=True, deadline="2099-01-01")
    response = client.post(f"/api/ideas/{idea['id']}/finish",
                           json={"parent_id": parent.id, "deadline": DUE, "estimate_minutes": 20})
    assert response.status_code == 200
    task = response.json()["task"]
    assert (task["parent_id"], task["deadline"], task["estimate_minutes"]) == (parent.id, DUE, 20)
    assert get_task(db, parent.id).subtask_count == 1 and ideas(client, project) == []


@pytest.mark.parametrize(("details", "missing", "field"), [
    ({}, ["level", "deadline", "estimate"], "parent_id"), ({"top_level": True}, ["deadline", "estimate"], "deadline"),
    ({"deadline": DUE, "estimate_minutes": 5}, ["level"], "parent_id"),
    ({"top_level": True, "estimate_minutes": 5}, ["deadline"], "deadline"),
    ({"top_level": True, "deadline": DUE}, ["estimate"], "estimate_minutes"),
])
def test_finishing_without_every_detail_changes_nothing(
    client: TestClient, db: Database, project: Project, idea: dict, details: dict, missing: list[str], field: str,
) -> None:
    response = client.post(f"/api/ideas/{idea['id']}/finish", json=details)
    assert response.status_code == 422
    error = response.json()["error"]
    assert (error["code"], error["field"], error["missing"]) == ("invalid_input", field, missing)
    assert ideas(client, project) == [idea] and list_tasks(db) == []


def test_finishing_can_clear_a_detail_and_is_then_refused(client: TestClient, project: Project, idea: dict) -> None:
    saved = patch(client, idea, **COMPLETE)
    response = client.post(f"/api/ideas/{idea['id']}/finish", json={"deadline": None})
    assert response.status_code == 422 and response.json()["error"]["missing"] == ["deadline"]
    assert ideas(client, project) == [saved]


def test_a_third_level_task_cannot_take_the_idea(client: TestClient, db: Database, project: Project, idea: dict) -> None:
    deepest = third_level(db, project)
    before = list_tasks(db)
    response = client.post(f"/api/ideas/{idea['id']}/finish",
                           json={"parent_id": deepest.id, "deadline": DUE, "estimate_minutes": 5})
    assert response.status_code == 422 and response.json()["error"]["field"] == "parent_id"
    assert ideas(client, project) == [idea] and list_tasks(db) == before


def test_a_parent_that_became_unusable_is_refused_at_finish(client: TestClient, db: Database, project: Project, idea: dict) -> None:
    parent = create_task(db, "Essay", project_id=project.id)
    saved = patch(client, idea, parent_id=parent.id, deadline=DUE, estimate_minutes=5)
    path = f"/api/ideas/{idea['id']}/finish"
    other = create_project(db, "History")
    create_placement(db, parent.id, "2099-01-01")
    planned = client.post(path, json={})
    assert planned.status_code == 422 and planned.json()["error"]["field"] == "parent_id"
    with db.write() as conn:
        conn.execute("UPDATE tasks SET project_id = ? WHERE id = ?", (other.id, parent.id))
    moved = client.post(path, json={})
    assert moved.status_code == 422 and moved.json()["error"]["field"] == "parent_id"
    assert ideas(client, project) == [saved]


def test_a_past_deadline_is_refused_at_finish(client: TestClient, db: Database, project: Project, idea: dict) -> None:
    response = client.post(f"/api/ideas/{idea['id']}/finish", json={**COMPLETE, "deadline": PAST})
    assert response.status_code == 422 and response.json()["error"]["field"] == "deadline"
    # A saved deadline that has passed since is refused too: the task would be new.
    saved = update_idea(db, idea["id"], {**COMPLETE, "deadline": "2026-03-04"}, today=date(2026, 3, 4))
    with pytest.raises(InvalidInput) as excinfo:
        finish_idea(db, idea["id"], date(2026, 3, 5))
    assert excinfo.value.field == "deadline"
    assert list_ideas(db, project.id) == [saved] and list_tasks(db) == []


def test_finish_does_not_take_a_title(client: TestClient, project: Project, idea: dict) -> None:
    assert client.post(f"/api/ideas/{idea['id']}/finish", json={**COMPLETE, "title": "Other"}).status_code == 422
    assert ideas(client, project) == [idea]


# --------------------------------------------------------------------------- project state and origin


def test_a_finished_project_takes_no_ideas_or_tasks_but_keeps_its_own(client: TestClient, db: Database, project: Project, idea: dict) -> None:
    saved = patch(client, idea, **COMPLETE)
    finish_project(db, project)
    for response in (
        client.post(f"/api/projects/{project.id}/ideas", json={"title": "Another"}),
        client.post(f"/api/ideas/{idea['id']}/finish", json={}),
    ):
        assert response.status_code == 422 and response.json()["error"]["field"] == "project_id"
    assert ideas(client, project) == [saved] and list_tasks(db) == []
    assert patch(client, idea, title="Renamed")["title"] == "Renamed"
    assert client.delete(f"/api/ideas/{idea['id']}").status_code == 204


@pytest.mark.parametrize(("count", "message"), [
    (1, "This project still has 1 idea that needs details. Finish or delete it first."),
    (2, "This project still has 2 ideas that need details. Finish or delete them first."),
])
def test_a_project_with_ideas_cannot_be_finished(client: TestClient, db: Database, project: Project, count: int, message: str) -> None:
    task = create_task(db, "Essay", project_id=project.id)
    url = f"/api/projects/{project.id}"
    assert client.get(f"{url}/finish-preview").json()["open_ideas"] == 0
    kept = [create_idea(db, project.id, f"Idea {number}") for number in range(count)]
    # Another project's ideas do not count.
    create_idea(db, create_project(db, "History").id, "Elsewhere")
    preview = client.get(f"{url}/finish-preview").json()
    assert preview["open_ideas"] == count

    refused = client.post(f"{url}/finish", json={"preview_token": preview["preview_token"]})
    assert refused.status_code == 409
    assert refused.json()["error"]["code"] == "project_conflict" and refused.json()["error"]["message"] == message
    assert list_ideas(db, project.id) == kept and get_task(db, task.id) == task
    [unchanged] = [item for item in client.get("/api/projects").json()["projects"] if item["id"] == project.id]
    assert unchanged["completed_at"] is None and unchanged["revision"] == project.revision

    for item in kept:
        assert client.delete(f"/api/ideas/{item.id}").status_code == 204
    token = client.get(f"{url}/finish-preview").json()["preview_token"]
    assert client.post(f"{url}/finish", json={"preview_token": token}).status_code == 200


def test_an_idea_added_after_the_preview_refuses_the_finish(client: TestClient, db: Database, project: Project) -> None:
    url = f"/api/projects/{project.id}"
    token = client.get(f"{url}/finish-preview").json()["preview_token"]
    create_idea(db, project.id, "Late")
    refused = client.post(f"{url}/finish", json={"preview_token": token})
    assert refused.status_code == 409 and "1 idea that needs details" in refused.json()["error"]["message"]


def test_undoing_a_new_task_is_refused_while_an_idea_is_to_go_under_it(client: TestClient, db: Database, project: Project, idea: dict) -> None:
    timer = TimerService(db, FakeClock())
    operation_id = str(uuid4())
    proposal = propose_action(db, timer, "create_task", {"title": "Essay", "project_id": project.id})
    task_id = apply_action(db, timer, proposal, operation_id)["task"]["id"]
    chosen = patch(client, idea, parent_id=task_id)
    with pytest.raises(InvalidInput, match="an idea in the Mindmap is set to go under it"):
        undo_action(db, operation_id, str(uuid4()))
    assert ideas(client, project) == [chosen] and get_task(db, task_id).title == "Essay"


def test_removing_a_subtask_on_purpose_clears_the_place_of_an_idea(client: TestClient, db: Database, project: Project, idea: dict) -> None:
    parent = create_task(db, "Essay", project_id=project.id)
    child = create_task(db, "Draft", project_id=project.id, parent_id=parent.id)
    elsewhere = create_idea(db, project.id, "Elsewhere")
    chosen = patch(client, idea, parent_id=child.id, deadline=DUE, estimate_minutes=45)
    response = client.delete(f"/api/tasks/{child.id}")
    assert response.status_code == 200 and response.json()["id"] == parent.id
    kept, untouched = ideas(client, project)
    assert kept["updated_at"] > chosen["updated_at"]
    assert kept == {**chosen, "parent_id": None, "missing": ["level"], "updated_at": kept["updated_at"]}
    assert untouched == elsewhere.model_dump(mode="json")


def test_the_removal_confirmation_can_name_the_ideas_under_a_subtask(client: TestClient, db: Database, project: Project) -> None:
    parent = create_task(db, "Essay", project_id=project.id)
    child = create_task(db, "Draft", project_id=project.id, parent_id=parent.id)
    url = f"/api/tasks/{child.id}/removal"
    assert client.get(url).json() == {"ideas_under": 0, "idea_titles": []}
    for title in ("First", "Second", "Third", "Fourth"):
        update_idea(db, create_idea(db, project.id, title).id, {"parent_id": child.id})
    update_idea(db, create_idea(db, project.id, "Under the parent").id, {"parent_id": parent.id})
    before = ideas(client, project)
    response = client.get(url)
    assert response.status_code == 200
    assert response.json() == {"ideas_under": 4, "idea_titles": ["First", "Second", "Third"]}
    # Asking changes nothing.
    assert ideas(client, project) == before and get_task(db, child.id) == child


def test_the_removal_of_an_unknown_task_is_not_found(client: TestClient) -> None:
    # An unknown task is refused the same way by the read as by the removal itself.
    assert client.get(f"/api/tasks/{MISSING_ID}/removal").status_code == client.delete(f"/api/tasks/{MISSING_ID}").status_code == 422


def test_deleting_a_project_removes_its_ideas(db: Database, project: Project) -> None:
    create_idea(db, project.id, "Gone with it")
    with db.write() as conn:
        conn.execute("DELETE FROM projects WHERE id = ?", (project.id,))
    with db.read() as conn:
        assert conn.execute("SELECT COUNT(*) FROM project_ideas").fetchone()[0] == 0


def test_undoing_an_assistant_project_keeps_one_with_an_idea(db: Database) -> None:
    timer = TimerService(db, FakeClock())
    operation_id = str(uuid4())
    created = apply_action(db, timer, propose_action(db, timer, "create_project", {"name": "Biology"}), operation_id)["project"]
    idea = create_idea(db, created["id"], "Keep me")
    with pytest.raises(ActionConflict, match="already in use"):
        undo_action(db, operation_id, str(uuid4()))
    assert list_ideas(db, created["id"]) == [idea]


def test_undoing_an_ai_list_keeps_a_project_with_an_idea(db: Database) -> None:
    proposal = ai.send(db)
    added = ai.press_add(db, proposal)
    idea = create_idea(db, added.project.id, "Keep me")
    tasks = list_tasks(db)
    with pytest.raises(ProposalConflict, match="already in use"):
        undo_list(db, proposal.id, str(uuid4()))
    assert list_ideas(db, added.project.id) == [idea] and list_tasks(db) == tasks


def test_another_site_cannot_change_ideas(client: TestClient, db: Database, project: Project, idea: dict) -> None:
    foreign = {"Origin": "https://example.com"}
    path = f"/api/ideas/{idea['id']}"
    for response in (
        client.post(f"/api/projects/{project.id}/ideas", json={"title": "Injected"}, headers=foreign),
        client.patch(path, json={"title": "Injected"}, headers=foreign),
        client.post(f"{path}/finish", json=COMPLETE, headers=foreign),
        client.delete(path, headers=foreign),
    ):
        assert response.status_code == 403 and response.json()["error"]["code"] == "cross_origin"
    assert ideas(client, project) == [idea] and list_tasks(db) == []


# --------------------------------------------------------------------------- migration


@pytest.mark.parametrize("change", [
    "top_level = 2", "top_level = 1, parent_id = (SELECT id FROM tasks)", "title = '  '",
    "estimate_minutes = 0", "deadline = 'soon'", "parent_id = 'missing'",
])
def test_the_database_itself_refuses_bad_values(db: Database, project: Project, change: str) -> None:
    create_task(db, "Essay", project_id=project.id)
    idea = create_idea(db, project.id, "Checked")
    with pytest.raises(sqlite3.IntegrityError), db.write() as conn:
        conn.execute(f"UPDATE project_ideas SET {change}")
    assert list_ideas(db, project.id) == [idea]


def test_upgrade_from_38_keeps_every_row_and_retries_after_a_failure(tmp_path: Path) -> None:
    db = Database(tmp_path / "upgrade.sqlite3")
    migrations = load_migrations()
    migrate(db, migrations[:38])
    task = create_task(db, "Essay", deadline=DUE)

    def rows() -> dict[str, list[tuple]]:
        with db.read() as conn:
            names = [name for (name,) in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")]
            return {name: [tuple(row) for row in conn.execute(f'SELECT * FROM "{name}" ORDER BY rowid')] for name in names}

    before = rows()
    new = migrations[38]
    broken = Migration(new.version, new.name, new.sql + "\nINSERT INTO missing_table VALUES (1);")
    with pytest.raises(MigrationError, match="rolled back"):
        migrate(db, [*migrations[:38], broken])
    assert current_version(db) == 38 and rows() == before
    migrate(db, migrations[:39])
    after = rows()
    receipts = {"schema_migrations", "migration_fingerprints"}
    assert {name: after[name] for name in before if name not in receipts} == {
        name: saved for name, saved in before.items() if name not in receipts}
    assert after["project_ideas"] == []
    assert create_idea(db, task.project_id, "Works now").missing == ["level", "deadline", "estimate"]
