"""Google Tasks sync against an in-memory fake Google: push, ticks back, removals, failures."""
from __future__ import annotations

import itertools
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.domain.google_tasks import get_status, sync
from backend.domain.projects import create_project, default_project_id, rename_project
from backend.domain.planning import create_placement
from backend.domain.tasks import create_task, get_task, remove_subtask, set_task_completion, update_task
from backend.platform.google import GoogleAuth, GoogleUnavailable
from backend.storage.migrations import load_migrations

TODAY = date.today()


class FakeTasks:
    """Just enough of Google Tasks: lists, tasks with one level of parent, soft deletes."""

    def __init__(self) -> None:
        self.ids = (f"g{n}" for n in itertools.count(1))
        self.lists_by_id: dict[str, str] = {"own": "My Tasks"}  # the user's own list
        self.items: dict[str, dict[str, dict]] = {"own": {"mine": {"id": "mine", "title": "Mine", "status": "needsAction"}}}
        self.calls: list[str] = []
        self.fail_after: int | None = None

    def _count(self, name: str) -> None:
        self.calls.append(name)
        if self.fail_after is not None and len([c for c in self.calls if c.startswith("insert")]) > self.fail_after:
            raise GoogleUnavailable("google_unreachable", "Cannot reach Google.")

    def lists(self):
        return [{"id": i, "title": t} for i, t in self.lists_by_id.items()]

    def insert_list(self, title):
        self._count("insert_list")
        list_id = next(self.ids)
        self.lists_by_id[list_id] = title
        self.items[list_id] = {}
        return {"id": list_id, "title": title}

    def rename_list(self, list_id, title):
        self.calls.append("rename_list")
        self.lists_by_id[list_id] = title
        return {"id": list_id, "title": title}

    def tasks(self, list_id):
        return [dict(item) for item in self.items[list_id].values()]

    def insert_task(self, list_id, body, parent):
        self._count("insert_task")
        task_id = next(self.ids)
        item = {"id": task_id, **body}
        if parent:
            assert parent in self.items[list_id] and not self.items[list_id][parent].get("parent"), "one level only"
            item["parent"] = parent
        self.items[list_id][task_id] = item
        return dict(item)

    def patch_task(self, list_id, task_id, body):
        self.calls.append("patch_task")
        item = self.items[list_id][task_id]
        for key, value in body.items():
            if value is None:
                item.pop(key, None)
            else:
                item[key] = value
        return dict(item)

    def move_task(self, list_id, task_id, parent):
        self.calls.append("move_task")
        item = self.items[list_id][task_id]
        if parent:
            item["parent"] = parent
        else:
            item.pop("parent", None)
        return dict(item)

    def delete_task(self, list_id, task_id):
        self.calls.append("delete_task")
        if task_id in self.items.get(list_id, {}):
            self.items[list_id][task_id]["deleted"] = True

    # helpers for assertions
    def list_named(self, title):
        return next(i for i, t in self.lists_by_id.items() if t == title)

    def live(self, list_id):
        return {item["title"]: item for item in self.items[list_id].values() if not item.get("deleted")}


def run(db, fake):
    from tests.test_google_reading import FakeReader
    return sync(db, fake, GoogleUnavailable, FakeReader())


def test_projects_tasks_and_subtasks_become_lists_tasks_and_subtasks(db):
    fake = FakeTasks()
    project = create_project(db, "CS 61B")
    essay = create_task(db, "Essay", project_id=project.id, deadline=TODAY + timedelta(days=3), notes="Draft first")
    parent = create_task(db, "Project 2", project_id=project.id)
    child = create_task(db, "Write tests", parent_id=parent.id)
    create_placement(db, child.id, TODAY + timedelta(days=1))
    create_task(db, "Someday", project_id=project.id)

    status = run(db, fake)

    items = fake.live(fake.list_named("CS 61B"))
    assert items["Essay"]["due"] == f"{(TODAY + timedelta(days=3)).isoformat()}T00:00:00.000Z"
    assert items["Essay"]["notes"] == "Draft first"
    assert items["Write tests"]["parent"] == items["Project 2"]["id"]
    assert items["Write tests"]["due"].startswith((TODAY + timedelta(days=1)).isoformat())  # planned day
    assert items["Project 2"]["due"].startswith((TODAY + timedelta(days=1)).isoformat())  # from its subtask
    assert "due" not in items["Someday"]
    assert status.last_error is None and status.synced_tasks == 4
    assert fake.lists_by_id["own"] == "My Tasks" and fake.live("own") == {"Mine": fake.items["own"]["mine"]}
    assert get_task(db, essay.id).title == "Essay"


def test_second_sync_changes_nothing(db):
    fake = FakeTasks()
    create_task(db, "Read", deadline=TODAY)
    run(db, fake)
    fake.calls.clear()
    run(db, fake)
    assert fake.calls == []


def test_edits_in_bearplans_are_sent_and_edits_in_google_overwritten(db):
    fake = FakeTasks()
    project = create_project(db, "History")
    task = create_task(db, "Read ch 1", project_id=project.id)
    run(db, fake)
    list_id = fake.list_named("History")
    google_id = fake.live(list_id)["Read ch 1"]["id"]
    fake.items[list_id][google_id]["title"] = "Changed in Google"

    rename_project(db, project.id, "History 7B")
    update_task(db, task.id, deadline=TODAY + timedelta(days=2))
    run(db, fake)

    assert fake.lists_by_id[list_id] == "History 7B"
    item = fake.items[list_id][google_id]
    assert item["title"] == "Read ch 1" and item["due"].startswith((TODAY + timedelta(days=2)).isoformat())


def test_tick_in_google_completes_in_bearplans_and_untick_reopens(db):
    fake = FakeTasks()
    task = create_task(db, "Laundry")
    run(db, fake)
    list_id = fake.list_named(_default_name(db))
    item = fake.live(list_id)["Laundry"]
    item["status"] = "completed"
    run(db, fake)
    assert get_task(db, task.id).completed

    fake.items[list_id][item["id"]]["status"] = "needsAction"
    run(db, fake)
    assert not get_task(db, task.id).completed


def test_change_in_bearplans_wins_over_a_tick_in_google(db):
    fake = FakeTasks()
    task = create_task(db, "Gym")
    run(db, fake)
    list_id = fake.list_named(_default_name(db))
    google_id = fake.live(list_id)["Gym"]["id"]
    set_task_completion(db, task.id, True)
    fake.items[list_id][google_id]["status"] = "needsAction"  # unchanged in Google
    fake.items[list_id][google_id]["title"] = "Gym"
    run(db, fake)
    assert get_task(db, task.id).completed
    assert fake.items[list_id][google_id]["status"] == "completed"


def test_google_parent_status_is_derived_only_from_children(db):
    fake = FakeTasks()
    parent = create_task(db, "Lab")
    first = create_task(db, "Part A", parent_id=parent.id)
    second = create_task(db, "Part B", parent_id=parent.id)
    set_task_completion(db, first.id, True)
    run(db, fake)
    list_id = fake.list_named(_default_name(db))
    items = fake.live(list_id)
    items["Lab"]["status"] = "completed"
    run(db, fake)
    assert get_task(db, first.id).completed
    assert not get_task(db, second.id).completed
    assert not get_task(db, parent.id).completed
    assert items["Lab"]["status"] == "needsAction"

    items["Part B"]["status"] = "completed"
    run(db, fake)
    assert get_task(db, second.id).completed and get_task(db, parent.id).completed
    items["Lab"]["status"] = "needsAction"
    run(db, fake)
    assert get_task(db, first.id).completed and get_task(db, second.id).completed
    assert get_task(db, parent.id).completed
    assert items["Lab"]["status"] == "completed"


def test_explicit_bcourses_add_exports_once_and_keeps_due_date_until_reviewed(db, monkeypatch):
    from backend.domain import bcourses
    from tests.test_bcourses import FakeClient, sync as refresh_bcourses

    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")
    source, google = FakeClient(), FakeTasks()
    refresh_bcourses(db, source)
    bcourses.set_followed(db, ["1"])
    refresh_bcourses(db, source)
    run(db, google)
    assert "MATH 54 - Linear Algebra" not in google.lists_by_id.values()

    task = bcourses.add_assignment(db, "11").task
    assert bcourses.add_assignment(db, "11").task.id == task.id
    undated = bcourses.add_assignment(db, "12").task
    run(db, google)
    list_id = google.list_named("MATH 54 - Linear Algebra")
    dated, reading = google.live(list_id)["Problem set 5"], google.live(list_id)["Reading reflection"]
    assert dated["due"][:10] == task.deadline.isoformat()
    assert undated.deadline is None and "due" not in reading

    source.by_course["1"][0]["due_at"] = "2026-11-10T07:59:00Z"
    refresh_bcourses(db, source)
    bcourses.resolve_due_change(db, "11", use_new=False)
    run(db, google)
    assert get_task(db, task.id).deadline == task.deadline
    assert dated["due"][:10] == task.deadline.isoformat()

    source.by_course["1"][0]["due_at"] = "2026-11-12T07:59:00Z"
    refresh_bcourses(db, source)
    bcourses.resolve_due_change(db, "11", use_new=True)
    bcourses.set_followed(db, [])
    run(db, google)
    assert dated["due"][:10] == get_task(db, task.id).deadline.isoformat() == "2026-11-11"
    assert {item["id"] for item in google.items[list_id].values()} == {dated["id"], reading["id"]}
    assert set(google.live(list_id)) == {"Problem set 5", "Reading reflection"}


def test_removed_subtask_is_removed_from_google(db):
    fake = FakeTasks()
    parent = create_task(db, "Trip")
    child = create_task(db, "Pack", parent_id=parent.id)
    run(db, fake)
    remove_subtask(db, child.id)
    run(db, fake)
    assert set(fake.live(fake.list_named(_default_name(db)))) == {"Trip"}
    assert get_status(db).synced_tasks == 1


def test_tasks_the_user_added_in_a_bearplans_list_are_left_alone(db):
    fake = FakeTasks()
    create_task(db, "Mine in BearPlans")
    run(db, fake)
    list_id = fake.list_named(_default_name(db))
    fake.items[list_id]["user"] = {"id": "user", "title": "Added in Google", "status": "needsAction"}
    run(db, fake)
    assert "Added in Google" in fake.live(list_id)


def test_list_deleted_in_google_is_recreated(db):
    fake = FakeTasks()
    create_task(db, "Call home")
    run(db, fake)
    old = fake.list_named(_default_name(db))
    del fake.lists_by_id[old]
    run(db, fake)
    new = fake.list_named(_default_name(db))
    assert new != old and "Call home" in fake.live(new)


def test_task_deleted_in_google_is_sent_again(db):
    fake = FakeTasks()
    create_task(db, "Dentist")
    run(db, fake)
    list_id = fake.list_named(_default_name(db))
    fake.live(list_id)["Dentist"]["deleted"] = True
    run(db, fake)
    assert "Dentist" in fake.live(list_id)


def test_interrupted_create_requires_review_before_retry(db):
    fake = FakeTasks()
    for title in ("One", "Two", "Three"):
        create_task(db, title)
    fake.fail_after = 2
    with pytest.raises(GoogleUnavailable) as failure:
        run(db, fake)
    assert failure.value.code == "google_create_review_required"
    assert "review" in get_status(db).last_error.lower()
    fake.fail_after = None
    before = list(fake.calls)
    with pytest.raises(GoogleUnavailable, match="review"):
        run(db, fake)
    assert fake.calls == before


@pytest.mark.parametrize("failure", ["mapping", "lost_response"])
def test_uncertain_task_create_never_retries_without_review(db, monkeypatch, failure):
    from backend.domain import google_tasks
    from backend.storage.db import open_database
    fake = FakeTasks()
    create_task(db, "Synthetic duplicate test")
    original_publish = google_tasks.publish
    original_insert = fake.insert_task
    with monkeypatch.context() as patch:
        if failure == "mapping":
            def fail_publish(db, intent, save):
                if intent.resource_kind != "task":
                    return original_publish(db, intent, save)
                def fail_after_save(conn):
                    save(conn)
                    raise OSError("injected mapping failure")
                return original_publish(db, intent, fail_after_save)
            patch.setattr(google_tasks, "publish", fail_publish)
            expected = GoogleUnavailable
        else:
            def lose_response(*args, **kwargs):
                original_insert(*args, **kwargs)
                raise GoogleUnavailable("google_unreachable", "Cannot reach Google.")
            patch.setattr(fake, "insert_task", lose_response)
            expected = GoogleUnavailable
        with pytest.raises(expected):
            run(db, fake)
    before = list(fake.calls)
    with pytest.raises(GoogleUnavailable, match="review"):
        run(open_database(db.path), fake)
    assert fake.calls == before
    matches = [item for items in fake.items.values() for item in items.values()
               if item.get("title") == "Synthetic duplicate test" and not item.get("deleted")]
    assert len(matches) == 1


def test_work_removed_between_two_creates_is_not_sent_and_later_syncs_run(db, monkeypatch):
    """A list from ChatGPT can be undone while its tasks are still going to Google, one by one."""
    from backend.domain import google_tasks
    fake, project = FakeTasks(), create_project(db, "Undone")
    first, second = (create_task(db, title, project_id=project.id) for title in ("First", "Second"))
    kept = create_project(db, "Last")
    create_task(db, "Kept", project_id=kept.id)
    real = google_tasks.publish

    def publish_then_remove(db, intent, save):
        real(db, intent, save)
        if intent.local_id == first.id:
            with db.write() as conn:
                conn.execute("DELETE FROM tasks WHERE id IN (?, ?)", (first.id, second.id))
                conn.execute("DELETE FROM projects WHERE id = ?", (project.id,))
        elif intent.local_id == kept.id:
            with db.write() as conn:
                conn.execute("DELETE FROM projects WHERE id = ?", (gone.id,))
    gone = create_project(db, "Zone")
    monkeypatch.setattr(google_tasks, "publish", publish_then_remove)
    assert run(db, fake).last_error is None
    assert "Zone" not in fake.lists_by_id.values()
    titles = [item["title"] for items in fake.items.values() for item in items.values()]
    assert "Second" not in titles and "Kept" in titles
    assert run(db, fake).last_error is None
    assert all(item.get("deleted") for items in fake.items.values() for item in items.values() if item["title"] == "First")


def test_uncertain_list_create_never_retries_without_review(db, monkeypatch):
    from backend.domain import google_tasks
    fake = FakeTasks()
    run(db, fake)
    create_project(db, "Synthetic project")
    original = google_tasks.publish
    def fail_publish(db, intent, save):
        def fail_after_save(conn):
            save(conn)
            raise OSError("injected mapping failure")
        return original(db, intent, fail_after_save)
    with monkeypatch.context() as patch:
        patch.setattr(google_tasks, "publish", fail_publish)
        with pytest.raises(GoogleUnavailable, match="review"):
            run(db, fake)
    before = list(fake.calls)
    with pytest.raises(GoogleUnavailable, match="review"):
        run(db, fake)
    assert fake.calls == before
    assert list(fake.lists_by_id.values()).count("Synthetic project") == 1


def test_routes_report_status_and_sync_without_exposing_tokens(db):
    fake = FakeTasks()
    create_task(db, "Route task")
    with TestClient(create_app(db, google_tasks_client=fake, google_calendar_client=__import__("tests.test_google_reading", fromlist=["FakeReader"]).FakeReader()), base_url="http://127.0.0.1:8765") as client:
        state = client.get("/api/google").json()
        assert state["configured"] is False and state["connected"] is False
        assert state["tasks"]["synced_tasks"] == 0
        synced = client.post("/api/google/tasks/sync").json()
        assert synced["tasks"]["synced_tasks"] == 1
        assert "token" not in str(synced).lower()


def test_sync_route_reports_google_failure(db):
    fake = FakeTasks()
    create_task(db, "Fails")
    fake.fail_after = 0
    with TestClient(create_app(db, google_tasks_client=fake, google_calendar_client=__import__("tests.test_google_reading", fromlist=["FakeReader"]).FakeReader()), base_url="http://127.0.0.1:8765") as client:
        response = client.post("/api/google/tasks/sync")
        assert response.status_code == 502 and response.json()["error"]["code"] == "google_create_review_required"
        assert "review" in client.get("/api/google").json()["tasks"]["last_error"].lower()


def test_not_connected_without_sign_in_files(db):
    auth = GoogleAuth()
    assert not auth.configured() and not auth.connected()
    with pytest.raises(GoogleUnavailable) as caught:
        auth.access_token()
    assert caught.value.code == "google_not_connected"


def test_migration_0017_is_shipped():
    assert [m.name for m in load_migrations()][16] == "google_tasks"


def _default_name(db) -> str:
    with db.read() as conn:
        return conn.execute("SELECT name FROM projects WHERE id = ?", (default_project_id(conn),)).fetchone()["name"]


def test_changes_version_goes_up_only_when_a_sync_changes_what_the_page_shows(db):
    fake = FakeTasks()
    task = create_task(db, "Version")
    with TestClient(create_app(db, google_tasks_client=fake, google_calendar_client=__import__("tests.test_google_reading", fromlist=["FakeReader"]).FakeReader()), base_url="http://127.0.0.1:8765") as client:
        assert client.get("/api/google/changes").json() == {"version": 0}
        client.post("/api/google/tasks/sync")
        client.post("/api/google/tasks/sync")
        baseline = client.get("/api/google/changes").json()["version"]  # calendar cache may refresh once
        fake.live(fake.list_named(_default_name(db)))["Version"]["status"] = "completed"
        client.post("/api/google/tasks/sync")
        assert client.get("/api/google/changes").json() == {"version": baseline + 1}  # a tick came back
        assert get_task(db, task.id).completed
