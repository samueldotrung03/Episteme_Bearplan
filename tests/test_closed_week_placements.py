"""The planned days of closed weeks, read from their snapshots for a range of dates."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from backend.domain.planning import create_placement
from backend.domain.projects import create_project, rename_project
from backend.domain.tasks import create_task, remove_subtask, set_task_completion, update_task
from backend.domain.weeks import close_week, preview_close
from backend.storage.db import Database

PATH = "/api/weeks/closed/placements"
FIRST, SECOND = "2026-10-12", "2026-10-19"


def closed(db: Database, week: str) -> None:
    close_week(db, week, preview_close(db, week).preview_token)


def read(client: TestClient, first: str, last: str) -> list[dict]:
    response = client.get(PATH, params={"from": first, "to": last})
    assert response.status_code == 200, response.text
    return response.json()["placements"]


def history(db: Database) -> list[tuple]:
    with db.read() as conn:
        return [tuple(row) for table in ("closed_weeks", "closed_placements", "planned_items")
                for row in conn.execute(f"SELECT * FROM {table} ORDER BY 1")]


def test_a_closed_day_has_its_recorded_task_and_project(client: TestClient, db: Database) -> None:
    project = create_project(db, "Essay")
    task = create_task(db, "Take notes", project_id=project.id)
    create_placement(db, task.id, "2026-10-15")
    set_task_completion(db, task.id, True)
    closed(db, FIRST)
    assert read(client, "2026-10-01", "2026-10-31") == [{
        "task_id": task.id, "date": "2026-10-15", "title": "Take notes",
        "project_id": project.id, "project_name": "Essay", "done": True,
    }]


def test_later_renames_reopening_and_removal_do_not_change_what_was_recorded(client: TestClient, db: Database) -> None:
    project = create_project(db, "Essay")
    parent = create_task(db, "Research", project_id=project.id)
    kept = create_task(db, "Take notes", parent_id=parent.id)
    removed = create_task(db, "Library search", parent_id=parent.id)
    create_placement(db, kept.id, "2026-10-14")
    create_placement(db, removed.id, "2026-10-15")
    closed(db, FIRST)
    before, stored = read(client, FIRST, "2026-10-18"), history(db)
    rename_project(db, project.id, "Thesis")
    update_task(db, kept.id, title="Write notes")
    set_task_completion(db, kept.id, True)
    remove_subtask(db, removed.id)
    assert read(client, FIRST, "2026-10-18") == before
    assert [(item["title"], item["project_name"], item["done"]) for item in before] == [
        ("Take notes", "Essay", False), ("Library search", "Essay", False)]
    assert history(db) == stored


def test_open_weeks_and_days_outside_the_range_are_left_out(client: TestClient, db: Database) -> None:
    for title, day in (("Mon", "2026-10-12"), ("Wed", "2026-10-14"), ("Sun", "2026-10-18"), ("Next", "2026-10-20"), ("Open", "2026-10-27")):
        create_placement(db, create_task(db, title).id, day)
    assert read(client, "2026-10-01", "2026-10-31") == []
    closed(db, SECOND)
    closed(db, FIRST)
    assert [item["title"] for item in read(client, "2026-10-01", "2026-10-31")] == ["Mon", "Wed", "Sun", "Next"]
    # A range may begin and end inside a week, and both its ends count.
    assert [item["title"] for item in read(client, "2026-10-14", "2026-10-18")] == ["Wed", "Sun"]
    assert read(client, "2026-10-13", "2026-10-13") == []


def test_a_day_keeps_its_own_order(client: TestClient, db: Database) -> None:
    for title in ("One", "Two", "Three"):
        create_placement(db, create_task(db, title).id, "2026-10-15")
    closed(db, FIRST)
    assert [item["title"] for item in read(client, "2026-10-15", "2026-10-15")] == ["One", "Two", "Three"]


@pytest.mark.parametrize("params,field", [
    ({"from": "20261012", "to": "2026-10-18"}, "from"),
    ({"from": "2026-10-12", "to": "2026-02-30"}, "to"),
    ({"from": "2026-10-12", "to": "2026-10-11"}, "to"),
    ({"from": "2026-01-01", "to": "2027-02-01"}, "to"),
    ({"from": "2026-01-15", "to": "2027-02-15"}, "to"),
])
def test_a_wrong_range_says_which_end_is_wrong(client: TestClient, params: dict[str, str], field: str) -> None:
    response = client.get(PATH, params=params)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_input"
    assert response.json()["error"]["field"] == field


@pytest.mark.parametrize("params", [{}, {"from": "2026-10-12"}, {"to": "2026-10-12"}])
def test_both_ends_are_needed(client: TestClient, params: dict[str, str]) -> None:
    assert client.get(PATH, params=params).status_code == 422


@pytest.mark.parametrize("first,last", [("2026-01-01", "2027-01-31"), ("2026-01-15", "2027-02-14"), ("9999-12-01", "9999-12-31")])
def test_thirteen_months_and_the_last_year_are_allowed(client: TestClient, first: str, last: str) -> None:
    assert read(client, first, last) == []
