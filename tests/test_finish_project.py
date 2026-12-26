"""Finishing a whole project, reopening it, and what a finished project refuses."""
from pathlib import Path
import sqlite3
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.domain.bcourses import add_assignment, set_followed
from backend.domain.errors import InvalidInput
from backend.domain.inbox import preview_decision
from backend.domain.planning import create_placement, get_planning
from backend.domain.projects import (
    ProjectConflict, ProjectFinished, create_project, default_project_id, list_projects, rename_project,
)
from backend.domain.task_capture import capture_task
from backend.domain.tasks import (
    completion_progress, create_task, finish_preview, get_task, list_tasks, remove_subtask, set_task_completion, update_task,
)
from backend.domain.timer import TimerConflict, TimerService
from backend.domain.weeks import close_week, preview_close
from backend.storage.db import Database, open_database
from backend.storage.migrations import Migration, MigrationError, current_version, load_migrations, migrate
from tests import test_ai_proposals as ai
from tests import test_bcourses as bcourses
from tests import test_google_tasks as google
from tests import test_inbox as inbox
from tests.conftest import after_schema_36
from tests.test_forest import all_rows
from tests.test_timer import FakeClock, observed

BASE = "http://127.0.0.1:8765"
REOPEN_HINT = "Essay.*Reopen the project in Projects › History"


@pytest.fixture
def clock():
    return FakeClock()


@pytest.fixture
def timer(db, clock):
    return TimerService(db, clock)


def saved_project(db, project_id):
    return next(project for project in list_projects(db) if project.id == project_id)


def finish(timer, project_id):
    return timer.finish_project(project_id, finish_preview(timer.db, project_id).preview_token)


def essay(db):
    """Five leaves, two of them done; two of the open ones share a parent."""
    project = create_project(db, "Essay")
    tasks = {name: create_task(db, name, project_id=project.id).id for name in ("Outline", "Research", "Draft", "Proofread")}
    for name in ("Intro", "Body"):
        tasks[name] = create_task(db, name, parent_id=tasks["Draft"]).id
    for name in ("Outline", "Research"):
        set_task_completion(db, tasks[name], True)
    return project, tasks


def done(db, project_id):
    return {task.title for task in list_tasks(db, project_id) if task.completed}


@pytest.fixture
def finished(db, timer):
    project, tasks = essay(db)
    finish(timer, project.id)
    return project, tasks


# --------------------------------------------------------------------------- finish and reopen


def test_finish_with_a_running_countdown_then_reopen(db, timer, clock):
    project, tasks = essay(db)
    other = create_task(db, "Laundry")
    earlier = {name: get_task(db, tasks[name]) for name in ("Outline", "Research")}
    session = timer.start(tasks["Body"], 25, str(uuid4())).active_session
    observed(timer, clock, 8)

    preview = finish_preview(db, project.id)
    assert {(task.title, task.parent_title) for task in preview.open_tasks} == {
        ("Intro", "Draft"), ("Body", "Draft"), ("Proofread", None)}
    assert (preview.completed, preview.total) == (2, 5) and preview.project == project
    assert preview.countdown.model_dump() == {"task_id": tasks["Body"], "task_title": "Body"}

    result = timer.finish_project(project.id, preview.preview_token)
    assert result.completed_tasks == 3 and result.project.completed_at is not None
    assert result.project.revision == project.revision + 1 and result.project == saved_project(db, project.id)
    assert done(db, project.id) == set(tasks) and not get_task(db, other.id).completed
    view = timer.get()
    assert view.active_session is None and view.last_session.id == session.id
    assert view.last_session.outcome == "finished_early" and view.last_session.active_seconds == 8

    reopened = timer.reopen_project(project.id)
    assert reopened.reopened_tasks == 3 and reopened.project.completed_at is None
    assert reopened.project.revision == project.revision + 2
    assert done(db, project.id) == {"Outline", "Research"}
    assert {name: get_task(db, tasks[name]) for name in earlier} == earlier
    assert all_rows(db)["project_finish_tasks"] == []


@pytest.mark.parametrize("change", [
    lambda db, project, tasks: create_task(db, "Added elsewhere", project_id=project.id),
    lambda db, project, tasks: update_task(db, tasks["Intro"], title="Edited elsewhere"),
    lambda db, project, tasks: set_task_completion(db, tasks["Intro"], True),
    lambda db, project, tasks: set_task_completion(db, tasks["Outline"], False),
    lambda db, project, tasks: rename_project(db, project.id, "Renamed elsewhere"),
])
def test_a_change_after_the_preview_refuses_the_finish(db, timer, change):
    project, tasks = essay(db)
    token = finish_preview(db, project.id).preview_token
    change(db, project, tasks)
    before = all_rows(db)
    with pytest.raises(ProjectConflict, match="nothing was changed"):
        timer.finish_project(project.id, token)
    assert all_rows(db) == before


@pytest.mark.parametrize("already_ticked", [False, True])
def test_a_countdown_that_needs_review_refuses_the_finish(db, timer, clock, already_ticked):
    project, tasks = essay(db)
    timer.start(tasks["Proofread"], 25, str(uuid4()))
    clock.advance(300)
    assert timer.get().active_session.state == "needs_review"
    if already_ticked:  # As a tick in Google does, leaving the countdown behind.
        set_task_completion(db, tasks["Proofread"], True)
    token = finish_preview(db, project.id).preview_token
    before = all_rows(db)
    with pytest.raises(TimerConflict, match="Review"):
        timer.finish_project(project.id, token)
    assert all_rows(db) == before


def test_a_countdown_started_after_the_preview_refuses_the_finish(db, timer):
    project, tasks = essay(db)
    preview = finish_preview(db, project.id)
    assert preview.countdown is None
    timer.start(tasks["Body"], 25, str(uuid4()))
    before = all_rows(db)
    with pytest.raises(ProjectConflict, match="nothing was changed"):
        timer.finish_project(project.id, preview.preview_token)
    assert all_rows(db) == before
    assert finish(timer, project.id).completed_tasks == 3


def test_a_closed_week_stays_the_same_after_finish_and_reopen(db, timer):
    project, tasks = essay(db)
    set_task_completion(db, tasks["Proofread"], True)
    for name in ("Outline", "Research", "Proofread", "Intro", "Body"):
        create_placement(db, tasks[name], "2026-10-14")

    def week():
        return get_planning(db, "2026-10-12").closed_week.model_dump(mode="json")

    def total():
        progress = completion_progress(list_tasks(db, project.id))
        return progress.completed, progress.total

    close_week(db, "2026-10-12", preview_close(db, "2026-10-12").preview_token)
    closed = week()
    assert (closed["completed"], closed["total"]) == (3, 5) == total()
    finish(timer, project.id)
    assert week() == closed and total() == (5, 5)
    timer.reopen_project(project.id)
    assert week() == closed and total() == (3, 5)


def test_a_countdown_in_another_project_keeps_running(db, timer):
    project, _ = essay(db)
    other = create_task(db, "Laundry")
    timer.start(other.id, 25, str(uuid4()))
    assert finish_preview(db, project.id).countdown is None
    finish(timer, project.id)
    assert timer.get().active_session.task_id == other.id


def test_default_and_unknown_projects_cannot_be_finished(db, timer):
    with db.read() as conn:
        default = default_project_id(conn)
    before = all_rows(db)
    for project_id in (default, str(uuid4())):
        with pytest.raises(InvalidInput):
            finish_preview(db, project_id)
        with pytest.raises(InvalidInput) as caught:
            timer.finish_project(project_id, "any")
        assert caught.value.field == "project_id"
    with pytest.raises(InvalidInput):
        timer.reopen_project(str(uuid4()))
    assert timer.reopen_project(default).reopened_tasks == 0
    assert all_rows(db) == before


def test_a_project_without_tasks_can_be_finished_and_reopened(db, timer):
    project = create_project(db, "Empty")
    preview = finish_preview(db, project.id)
    assert (preview.open_tasks, preview.completed, preview.total) == ([], 0, 0)
    result = finish(timer, project.id)
    assert result.completed_tasks == 0 and result.project.completed_at is not None
    assert timer.reopen_project(project.id).project.completed_at is None


def test_repeats_change_nothing(db, timer, finished):
    project, _ = finished
    before = all_rows(db)
    again = timer.finish_project(project.id, "an old token")
    assert again.completed_tasks == 0 and again.project == saved_project(db, project.id)
    assert all_rows(db) == before
    assert timer.reopen_project(project.id).reopened_tasks == 3
    before = all_rows(db)
    repeat = timer.reopen_project(project.id)
    assert repeat.reopened_tasks == 0 and repeat.project == saved_project(db, project.id)
    assert all_rows(db) == before


def test_a_task_completed_again_since_the_finish_stays_done(db, timer, finished):
    project, tasks = finished
    with db.write() as conn:
        conn.execute("UPDATE tasks SET completed_at = '2099-01-01T00:00:00.000000Z' WHERE id = ?", (tasks["Intro"],))
    assert timer.reopen_project(project.id).reopened_tasks == 2
    assert done(db, project.id) == {"Outline", "Research", "Intro"}


def test_a_task_removed_since_the_finish_is_skipped(db, timer, finished):
    project, tasks = finished
    remove_subtask(db, tasks["Intro"])
    assert timer.reopen_project(project.id).reopened_tasks == 2


def test_finish_survives_a_restart_and_can_still_be_reopened(db, finished):
    project, _ = finished
    again = open_database(db.path)
    assert saved_project(again, project.id).completed_at is not None
    assert TimerService(again, FakeClock()).reopen_project(project.id).reopened_tasks == 3
    assert done(open_database(db.path), project.id) == {"Outline", "Research"}


# --------------------------------------------------------------------------- what a finished project refuses


@pytest.mark.parametrize("change", [
    lambda db, timer, project, tasks: create_task(db, "New", project_id=project.id),
    lambda db, timer, project, tasks: create_task(db, "New", parent_id=tasks["Draft"]),
    lambda db, timer, project, tasks: create_task(db, "New", parent_id=tasks["Outline"]),
    lambda db, timer, project, tasks: capture_task(db, str(uuid4()), "New", project_id=project.id),
    lambda db, timer, project, tasks: set_task_completion(db, tasks["Outline"], False),
    lambda db, timer, project, tasks: timer.complete_task(tasks["Body"], False),
])
def test_new_and_reopened_tasks_are_refused(db, timer, finished, change):
    before = all_rows(db)
    with pytest.raises(ProjectFinished, match=REOPEN_HINT):
        change(db, timer, *finished)
    assert all_rows(db) == before


def test_removing_the_last_subtask_would_reopen_its_parent_and_is_refused(db, finished):
    _, tasks = finished
    remove_subtask(db, tasks["Intro"])
    before = all_rows(db)
    with pytest.raises(ProjectFinished):
        remove_subtask(db, tasks["Body"])
    assert all_rows(db) == before


def test_names_and_notes_can_still_be_edited(db, timer, finished):
    project, tasks = finished
    assert rename_project(db, project.id, "Final essay").completed_at is not None
    assert update_task(db, tasks["Outline"], title="First outline", notes="Kept").completed
    assert timer.complete_task(tasks["Outline"], True).completed  # Already done, so nothing to refuse.
    assert timer.reopen_project(project.id).reopened_tasks == 3


def test_an_inbox_item_is_left_unchanged(db, finished):
    project, _ = finished
    item = inbox.add(db)
    before = all_rows(db)
    with pytest.raises(ProjectFinished):
        preview_decision(db, item.id, item.revision, "create", today=inbox.TODAY, title="New", project_id=project.id)
    with pytest.raises(ProjectFinished):
        inbox.decide(db, item, "create", title="New", project_id=project.id)
    assert all_rows(db) == before


def test_an_untick_in_google_is_sent_back_as_done(db, timer):
    project, tasks = essay(db)
    fake = google.FakeTasks()
    google.run(db, fake)
    finish(timer, project.id)
    google.run(db, fake)
    list_id = fake.list_named("Essay")
    google_id = fake.live(list_id)["Proofread"]["id"]
    assert fake.items[list_id][google_id]["status"] == "completed"

    fake.items[list_id][google_id]["status"] = "needsAction"
    fake.calls.clear()
    google.run(db, fake)
    assert get_task(db, tasks["Proofread"]).completed and saved_project(db, project.id).completed_at is not None
    assert fake.items[list_id][google_id]["status"] == "completed" and fake.calls == ["patch_task"]
    fake.calls.clear()
    google.run(db, fake)
    assert fake.calls == []

    timer.reopen_project(project.id)
    google.run(db, fake)
    assert not get_task(db, tasks["Proofread"]).completed
    assert fake.items[list_id][google_id]["status"] == "needsAction"


def test_an_assignment_of_a_finished_course_is_refused(db, timer):
    fake = bcourses.FakeClient()
    bcourses.sync(db, fake)
    set_followed(db, ["1"])
    bcourses.sync(db, fake)
    project_id = add_assignment(db, "11").task.project_id
    finish(timer, project_id)
    before = all_rows(db)
    with pytest.raises(ProjectFinished, match="MATH 54.*History"):
        add_assignment(db, "12")
    assert all_rows(db) == before
    timer.reopen_project(project_id)
    added = add_assignment(db, "12")
    assert added.task.project_id == project_id and not added.project_created


def test_a_list_from_an_ai_app_goes_to_a_new_project(db, timer):
    old = create_project(db, "Biology Final")
    proposal = ai.send(db)
    assert [project.id for project in proposal.project_matches] == [old.id]
    finish(timer, old.id)
    assert ai.list_waiting(db)[0].project_matches == []
    before = all_rows(db)
    with pytest.raises(InvalidInput):  # Chosen on a page that was open before the finish.
        ai.press_add(db, proposal, project_id=old.id)
    assert all_rows(db) == before
    added = ai.press_add(db, proposal)
    assert added.project.id != old.id and added.project.name == "Biology Final"
    assert list_tasks(db, old.id) == []


# --------------------------------------------------------------------------- upgrade


def _receipt(conn, kind, operation_id=None):
    conn.execute("INSERT INTO assistant_actions VALUES (?, ?, 'f', '{}', '{}', '{\"summary\": \"x\"}', 't')",
                 (operation_id or str(uuid4()), kind))


def test_upgrade_from_35_keeps_every_row_and_receipt(tmp_path: Path):
    db, migrations = Database(tmp_path / "old.sqlite3"), load_migrations()
    migrate(db, migrations[:35])
    project, _ = essay(db)
    kinds = ("create_task", "update_task", "assign_task_date", "complete_task", "start_timer", "pause_timer",
             "finish_timer", "carry_over_week", "resume_timer", "remove_from_day", "set_start_time", "change_list")
    receipt = str(uuid4())
    with db.write() as conn:
        for kind in kinds:
            _receipt(conn, kind, receipt if kind == "create_task" else None)
        conn.execute("INSERT INTO assistant_action_undos VALUES (?, ?, '{}', 't')", (str(uuid4()), receipt))
    with pytest.raises(sqlite3.IntegrityError), db.write() as conn:
        _receipt(conn, "finish_project")
    before = all_rows(db)

    broken = Migration(36, migrations[35].name, migrations[35].sql + "\nINSERT INTO missing_table VALUES (1);")
    with pytest.raises(MigrationError, match="rolled back"):
        migrate(db, [*migrations[:35], broken])
    assert current_version(db) == 35 and all_rows(db) == before

    upgraded = open_database(db.path)
    after = all_rows(upgraded)
    for name, rows in after_schema_36(before).items():
        kept = after[name][:len(rows)] if name in ("schema_migrations", "migration_fingerprints") else after[name]
        assert kept == rows, name
    assert after["project_finish_tasks"] == []
    with upgraded.write() as conn:
        for kind in ("create_project", "finish_project", "reopen_project"):
            _receipt(conn, kind)
    with pytest.raises(sqlite3.IntegrityError), upgraded.write() as conn:
        _receipt(conn, "drop_everything")
    for statement in ("UPDATE assistant_actions SET created_at = 'x'", "DELETE FROM assistant_actions",
                      "UPDATE assistant_action_undos SET created_at = 'x'", "DELETE FROM assistant_action_undos"):
        with pytest.raises(sqlite3.DatabaseError, match="immutable"), upgraded.write() as conn:
            conn.execute(statement)
    assert finish(TimerService(upgraded, FakeClock()), project.id).completed_tasks == 3
    with upgraded.read() as conn:
        assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
        assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"


# --------------------------------------------------------------------------- API


def error(response):
    return response.status_code, response.json()["error"]["code"]


def test_api_finish_and_reopen(db, clock):
    client = TestClient(create_app(db, timer_clock=clock), base_url=BASE)
    project, tasks = essay(db)
    url = f"/api/projects/{project.id}"
    preview = client.get(f"{url}/finish-preview")
    assert preview.status_code == 200
    body = preview.json()
    assert set(body) == {"project", "open_tasks", "countdown", "completed", "total", "open_ideas", "preview_token"}
    assert set(body["open_tasks"][0]) == {"id", "title", "parent_title"} and body["project"]["completed_at"] is None

    assert error(client.post(f"{url}/finish", json={"preview_token": "stale"})) == (409, "project_conflict")
    assert error(client.post(f"{url}/finish", json={})) == (422, "invalid_input")
    assert done(db, project.id) == {"Outline", "Research"}

    response = client.post(f"{url}/finish", json={"preview_token": body["preview_token"]})
    assert response.status_code == 200 and set(response.json()) == {"project", "completed_tasks"}
    assert response.json()["completed_tasks"] == 3
    listed = {item["id"]: item for item in client.get("/api/projects").json()["projects"]}
    assert listed[project.id] == response.json()["project"] and listed[project.id]["completed_at"] is not None

    refused = client.post("/api/tasks", json={"title": "New", "project_id": project.id})
    assert error(refused) == (422, "invalid_input") and "History" in refused.json()["error"]["message"]
    assert error(client.put(f"/api/tasks/{tasks['Body']}/completion", json={"complete": False})) == (422, "invalid_input")

    response = client.post(f"{url}/reopen")
    assert response.status_code == 200 and set(response.json()) == {"project", "reopened_tasks"}
    assert response.json()["reopened_tasks"] == 3
    repeat = client.post(f"{url}/reopen", json={})
    assert repeat.status_code == 200 and repeat.json()["reopened_tasks"] == 0


def test_api_refuses_default_unknown_and_unreviewed(db, clock):
    client = TestClient(create_app(db, timer_clock=clock), base_url=BASE)
    default = next(item["id"] for item in client.get("/api/projects").json()["projects"] if item["is_default"])
    for project_id in (default, str(uuid4())):
        assert error(client.get(f"/api/projects/{project_id}/finish-preview")) == (422, "invalid_input")
        assert error(client.post(f"/api/projects/{project_id}/finish", json={"preview_token": "x"})) == (422, "invalid_input")
    assert error(client.post(f"/api/projects/{uuid4()}/reopen")) == (422, "invalid_input")

    project, tasks = essay(db)
    client.app.state.timer.start(tasks["Body"], 25, str(uuid4()))
    clock.advance(300)
    token = client.get(f"/api/projects/{project.id}/finish-preview").json()["preview_token"]
    assert error(client.post(f"/api/projects/{project.id}/finish", json={"preview_token": token})) == (409, "timer_conflict")
    assert done(db, project.id) == {"Outline", "Research"}


def test_ai_apps_are_given_unfinished_project_names_only(client, db, timer):
    from backend.domain.ai_connector import TOKEN_FILENAME, TOKEN_HEADER
    from backend.platform.secrets import secrets_dir

    project, _ = essay(db)
    create_project(db, "Garden")
    finish(timer, project.id)
    assert client.post("/api/ai/connection").status_code == 200
    token = (secrets_dir() / TOKEN_FILENAME).read_text(encoding="utf-8")
    names = client.get("/api/ai/connector/projects", headers={TOKEN_HEADER: token}).json()["projects"]
    assert "Garden" in names and "Essay" not in names
