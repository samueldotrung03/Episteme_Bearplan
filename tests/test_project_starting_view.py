"""Each project remembers which view its page opens in: Tree, Planner or Mindmap."""

import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.domain.errors import InvalidInput
from backend.domain.projects import Project, ProjectNotFound, create_project, edit_project, list_projects, rename_project, set_starting_view
from backend.storage.db import Database
from backend.storage.migrations import current_version, load_migrations, migrate

VIEWS = ["tree", "planner", "mindmap"]
MISSING_ID = "00000000-0000-4000-8000-000000000000"


def saved(db: Database, project_id: str) -> Project:
    return next(project for project in list_projects(db) if project.id == project_id)


def test_projects_open_in_tree_by_default(db: Database) -> None:
    project = create_project(db, "Math 55")
    assert project.starting_view == "tree"
    assert [item.starting_view for item in list_projects(db)] == ["tree", "tree"]


@pytest.mark.parametrize("view", VIEWS)
def test_create_with_a_view(db: Database, view: str) -> None:
    project = create_project(db, "Math 55", view)
    assert project.starting_view == view
    assert project.revision == 1
    assert saved(db, project.id) == project


@pytest.mark.parametrize("view", ["", "Tree", "calendar", 3, ["tree"]])
def test_rejects_an_unknown_view_and_saves_nothing(db: Database, view: object) -> None:
    project = create_project(db, "Math 55", "planner")
    before = list_projects(db)
    for attempt in (
        lambda: create_project(db, "CS 61A", view),
        lambda: set_starting_view(db, project.id, view),
        lambda: edit_project(db, project.id, name="Renamed", starting_view=view),
    ):
        with pytest.raises(InvalidInput) as excinfo:
            attempt()
        assert excinfo.value.field == "starting_view"
    assert list_projects(db) == before


def test_set_view_rejects_none(db: Database) -> None:
    project = create_project(db, "Math 55", "planner")
    with pytest.raises(InvalidInput) as excinfo:
        set_starting_view(db, project.id, None)
    assert excinfo.value.field == "starting_view"
    assert saved(db, project.id) == project


def test_set_view_changes_only_that_project(db: Database) -> None:
    project = create_project(db, "Math 55")
    other = create_project(db, "CS 61A", "planner")
    for step, view in enumerate(["mindmap", "planner", "tree"], start=1):
        changed = set_starting_view(db, project.id, view)
        assert changed.starting_view == view
        assert changed.name == "Math 55"
        assert changed.revision == project.revision + step
        assert saved(db, project.id) == changed
    assert saved(db, other.id) == other


def test_set_view_on_a_missing_project(db: Database) -> None:
    with pytest.raises(ProjectNotFound):
        set_starting_view(db, MISSING_ID, "planner")
    with db.read() as conn:
        assert conn.execute("SELECT COUNT(*) FROM project_views").fetchone()[0] == 0


def test_view_survives_rename(db: Database) -> None:
    project = create_project(db, "Math 55", "mindmap")
    assert rename_project(db, project.id, "Math 55 - Honors").starting_view == "mindmap"
    assert saved(db, project.id).starting_view == "mindmap"


def test_name_and_view_change_together_as_one_revision(db: Database) -> None:
    project = create_project(db, "Math 55")
    changed = edit_project(db, project.id, name="Math 110", starting_view="planner")
    assert (changed.name, changed.starting_view, changed.revision) == ("Math 110", "planner", project.revision + 1)
    with pytest.raises(InvalidInput) as excinfo:
        edit_project(db, project.id, name=" ", starting_view="tree")
    assert excinfo.value.field == "name"
    assert saved(db, project.id) == changed


def test_deleting_a_project_removes_its_view(db: Database) -> None:
    project = create_project(db, "Math 55", "planner")
    with db.write() as conn:
        conn.execute("DELETE FROM projects WHERE id = ?", (project.id,))
        assert conn.execute("SELECT COUNT(*) FROM project_views").fetchone()[0] == 0


def test_database_itself_refuses_an_unknown_view(db: Database) -> None:
    project = create_project(db, "Math 55")
    with pytest.raises(sqlite3.IntegrityError), db.write() as conn:
        conn.execute("INSERT INTO project_views VALUES (?, 'calendar', '2026-12-25T00:00:00Z')", (project.id,))


def test_routes_create_edit_and_list_the_view(client: TestClient) -> None:
    plain = client.post("/api/projects", json={"name": "CS 61A"})
    assert plain.status_code == 201 and plain.json()["starting_view"] == "tree"

    created = client.post("/api/projects", json={"name": "Math 55", "starting_view": "planner"})
    assert created.status_code == 201 and created.json()["starting_view"] == "planner"
    path = f"/api/projects/{created.json()['id']}"

    view_only = client.patch(path, json={"starting_view": "mindmap"})
    assert view_only.status_code == 200
    assert (view_only.json()["name"], view_only.json()["starting_view"]) == ("Math 55", "mindmap")

    name_only = client.patch(path, json={"name": "Math 110"})
    assert (name_only.json()["name"], name_only.json()["starting_view"]) == ("Math 110", "mindmap")

    both = client.patch(path, json={"name": "Math 113", "starting_view": "tree"})
    assert (both.json()["name"], both.json()["starting_view"]) == ("Math 113", "tree")
    assert both.json() in client.get("/api/projects").json()["projects"]


@pytest.mark.parametrize("body", [
    {}, {"name": None}, {"starting_view": None}, {"starting_view": "calendar"}, {"starting_view": 3},
    {"name": "Renamed", "starting_view": "calendar"}, {"name": None, "starting_view": "tree"}, {"starting_view": "tree", "extra": 1},
])
def test_edit_route_refuses_bad_bodies_and_changes_nothing(client: TestClient, body: dict) -> None:
    created = client.post("/api/projects", json={"name": "Math 55", "starting_view": "planner"}).json()
    assert client.patch(f"/api/projects/{created['id']}", json=body).status_code == 422
    assert created in client.get("/api/projects").json()["projects"]


@pytest.mark.parametrize("body", [
    {"starting_view": "tree"}, {"name": "CS 61A", "starting_view": "calendar"},
    {"name": "CS 61A", "starting_view": 3}, {"name": "CS 61A", "starting_view": "tree", "extra": 1},
])
def test_create_route_refuses_bad_bodies_and_saves_nothing(client: TestClient, body: dict) -> None:
    assert client.post("/api/projects", json=body).status_code == 422
    assert len(client.get("/api/projects").json()["projects"]) == 1


def test_edit_route_answers_a_missing_project_as_rename_does(client: TestClient) -> None:
    renamed = client.patch(f"/api/projects/{MISSING_ID}", json={"name": "Nope"})
    changed = client.patch(f"/api/projects/{MISSING_ID}", json={"starting_view": "tree"})
    assert changed.status_code == renamed.status_code >= 400
    assert changed.json() == renamed.json()


def test_upgrade_from_36_keeps_projects_and_opens_them_in_tree(tmp_path: Path) -> None:
    db = Database(tmp_path / "upgrade.sqlite3")
    migrate(db, load_migrations()[:36])
    project = create_project(db, "Math 55")

    def rows() -> list[tuple]:
        with db.read() as conn:
            return [tuple(row) for row in conn.execute("SELECT * FROM projects ORDER BY rowid")]

    before = rows()
    # Upgrade tests read projects before the table exists too.
    assert [item.starting_view for item in list_projects(db)] == ["tree", "tree"]
    migrate(db)
    assert current_version(db) == len(load_migrations())
    assert rows() == before
    assert [item.starting_view for item in list_projects(db)] == ["tree", "tree"]
    assert set_starting_view(db, project.id, "planner").starting_view == "planner"
