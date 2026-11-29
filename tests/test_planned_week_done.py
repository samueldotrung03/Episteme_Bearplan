"""Live planned-week Done and bCourses source markers on GET /api/planning.

Done counts current completed leaves. Closed-week snapshots stay frozen and are
not the source of these groups. Source markers are a read-only map for badges.
"""
from datetime import date

from backend.domain.bcourses import add_assignment, refresh, resolve_due_change, set_followed
from backend.domain.planning import create_placement, get_planning
from backend.domain.projects import create_project, rename_project
from backend.domain.tasks import _delete_unused_task_tx, create_task, get_task, set_task_completion, update_task
from backend.domain.weeks import close_week, preview_close
from backend.platform.bcourses import BCoursesUnavailable

URL = "https://bcourses.berkeley.edu/courses/1/assignments/"


def _close(db, day: str):
    return close_week(db, day, preview_close(db, day).preview_token)


def _saved(db):
    with db.read() as conn:
        tasks = [tuple(row) for row in conn.execute(
            "SELECT id, revision, completed_at, title FROM tasks ORDER BY id")]
        closed = [tuple(row) for row in conn.execute(
            "SELECT week_start, snapshot_json FROM closed_weeks ORDER BY week_start")]
        sources = [tuple(row) for row in conn.execute(
            "SELECT assignment_id, task_id, due_at, accepted_due_at, status FROM source_assignments ORDER BY assignment_id")]
    return tasks, closed, sources


def test_done_weeks_use_live_leaves_and_saved_planned_weeks(db, client):
    empty = client.get("/api/planning").json()
    assert empty["done_weeks"] == [] and empty["done_completed"] == 0
    assert empty["done_unplanned"] == [] and empty["source_markers"] == {}
    for key in (
        "today", "timezone", "week_start", "week_end", "tasks", "placements",
        "earlier_unfinished", "closed_week", "closed_weeks", "calendar_events",
    ):
        assert key in empty

    project = create_project(db, "Original")
    parent = create_task(db, "Context", project_id=project.id)
    shared = create_task(db, "Shared", parent_id=parent.id, project_id=project.id,
                         deadline="2026-12-15", estimate_minutes=25)
    once = create_task(db, "Once", project_id=project.id)
    late = create_task(db, "Late", project_id=project.id)
    reopened = create_task(db, "Reopened", project_id=project.id)
    open_leaf = create_task(db, "Open", project_id=project.id)
    loose = create_task(db, "Loose", project_id=project.id)
    apple = create_task(db, "Apple", project_id=project.id)
    container = create_task(db, "Container", project_id=project.id)
    for task, day in (
        (shared, "2026-10-26"), (shared, "2026-10-28"), (shared, "2026-11-02"),
        (once, "2026-10-30"), (late, "2026-10-29"), (reopened, "2026-10-31"),
        (open_leaf, "2026-10-27"), (container, "2026-10-26"),
    ):
        create_placement(db, task.id, day)
    for task in (shared, once, reopened, container, loose, apple):
        set_task_completion(db, task.id, True)
    _close(db, "2026-10-26")
    set_task_completion(db, late.id, True)
    set_task_completion(db, reopened.id, False)
    child = create_task(db, "Added later", parent_id=container.id)
    future = create_task(db, "Future", project_id=project.id)
    create_placement(db, future.id, "2026-12-09")
    set_task_completion(db, future.id, True)
    rename_project(db, project.id, "Current")

    snapshot = get_planning(db, "2026-12-07")
    assert [week.week_start for week in snapshot.done_weeks] == [
        date(2026, 12, 7), date(2026, 11, 2), date(2026, 10, 26),
    ]
    december, november, october = snapshot.done_weeks
    assert (december.week_end, december.year, december.month, december.completed) == (
        date(2026, 12, 13), 2026, 12, 1)
    assert [task.id for task in december.tasks] == [future.id]
    assert december.tasks[0].planned_dates == [date(2026, 12, 9)]
    assert (november.week_end, november.year, november.month, november.completed) == (
        date(2026, 11, 8), 2026, 11, 1)
    assert [task.id for task in november.tasks] == [shared.id]
    assert november.tasks[0].planned_dates == [date(2026, 11, 2)]
    # Monday 26 Oct through Sunday 1 Nov files under October, with the full range kept.
    assert (october.week_start, october.week_end, october.year, october.month) == (
        date(2026, 10, 26), date(2026, 11, 1), 2026, 10)
    assert [task.id for task in october.tasks] == [late.id, once.id, shared.id]
    assert october.completed == 3
    shared_week = october.tasks[2]
    assert shared_week.planned_dates == [date(2026, 10, 26), date(2026, 10, 28)]
    assert shared_week.project_name == "Current"
    assert shared_week.parent_id == parent.id and shared_week.parent_title == "Context"
    assert shared_week.deadline == date(2026, 12, 15) and shared_week.estimate_minutes == 25
    assert november.tasks[0].id == shared_week.id
    # Unique across weeks: Shared counts once, not once per week.
    assert snapshot.done_completed == 4
    assert {task.id for task in snapshot.done_unplanned} == {apple.id, loose.id}
    assert [task.title for task in snapshot.done_unplanned] == ["Apple", "Loose"]
    assert all(task.planned_dates == [] for task in snapshot.done_unplanned)
    week_ids = {task.id for week in snapshot.done_weeks for task in week.tasks}
    assert week_ids.isdisjoint({apple.id, loose.id, open_leaf.id, reopened.id, container.id, child.id, parent.id})

    frozen = get_planning(db, "2026-10-26").closed_week
    assert frozen is not None
    frozen_tasks = {task.id: task for task in frozen.tasks}
    assert frozen_tasks[late.id].completed is False
    assert frozen_tasks[reopened.id].completed is True
    assert frozen_tasks[container.id].completed is True and frozen_tasks[container.id].subtask_count == 0
    assert frozen_tasks[shared.id].project_name == "Original"
    assert late.id in week_ids and reopened.id not in week_ids and container.id not in week_ids

    saved = _saved(db)
    shown = client.get("/api/planning", params={"week": "2026-12-07"})
    assert shown.status_code == 200
    body = shown.json()
    assert body["week_start"] == "2026-12-07" and body["closed_week"] is None
    assert body["done_weeks"] == [week.model_dump(mode="json") for week in snapshot.done_weeks]
    assert body["done_completed"] == 4
    assert body["done_unplanned"] == [task.model_dump(mode="json") for task in snapshot.done_unplanned]
    assert body["source_markers"] == {}
    other = client.get("/api/planning", params={"week": "2026-10-26"}).json()
    assert other["done_weeks"] == body["done_weeks"]
    assert other["done_completed"] == body["done_completed"]
    assert other["done_unplanned"] == body["done_unplanned"]
    assert other["closed_week"]["tasks"]
    assert _saved(db) == saved
    rejected = client.get("/api/planning", params={"week": "2026-02-30"})
    assert rejected.status_code == 422
    assert rejected.json()["error"]["code"] == "invalid_input"
    assert rejected.json()["error"]["field"] == "week"


class _Courses:
    def __init__(self) -> None:
        self.items = [
            {"id": "11", "name": "Problem set", "due_at": "2026-11-07T07:59:00Z", "html_url": URL + "11"},
            {"id": "12", "name": "Reading", "due_at": None, "html_url": URL + "12"},
            {"id": "13", "name": "Not added", "due_at": "2026-11-08T07:59:00Z", "html_url": URL + "13"},
        ]

    def courses(self):
        return [{"id": "1", "name": "MATH 54", "course_code": "MATH 54", "term": {"name": "Fall 2026"}}]

    def assignments(self, course_id):
        return self.items


def test_source_markers_follow_added_tasks_and_pending_due_changes(db, client, monkeypatch):
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")
    source = _Courses()
    refresh(db, source, BCoursesUnavailable)
    set_followed(db, ["1"])
    refresh(db, source, BCoursesUnavailable)
    assert get_planning(db).source_markers == {}

    dated = add_assignment(db, "11").task
    undated = add_assignment(db, "12").task
    manual = create_task(db, "Manual")
    markers = get_planning(db).source_markers
    assert set(markers) == {dated.id, undated.id}
    assert manual.id not in markers
    assert markers[dated.id].source == "bcourses" and markers[dated.id].label == "bCourses"
    assert markers[dated.id].due_changed is False and markers[undated.id].due_changed is False

    source.items[0]["due_at"] = "2026-11-10T07:59:00Z"
    refresh(db, source, BCoursesUnavailable)
    assert get_task(db, dated.id).deadline == date(2026, 11, 6)
    assert get_planning(db).source_markers[dated.id].due_changed is True
    update_task(db, dated.id, deadline="2026-11-09")
    assert get_planning(db).source_markers[dated.id].due_changed is True

    saved = _saved(db)
    shown = client.get("/api/planning", params={"week": "2020-01-06"}).json()
    assert shown["source_markers"][dated.id] == {
        "source": "bcourses", "label": "bCourses", "due_changed": True,
    }
    assert shown["source_markers"][undated.id]["due_changed"] is False
    assert client.get("/api/planning").json()["source_markers"] == shown["source_markers"]
    assert _saved(db) == saved

    resolve_due_change(db, "11", use_new=False)
    assert get_task(db, dated.id).deadline == date(2026, 11, 9)
    assert get_planning(db).source_markers[dated.id].due_changed is False
    source.items[0]["due_at"] = "2026-11-10T06:00:00Z"
    refresh(db, source, BCoursesUnavailable)
    assert get_planning(db).source_markers[dated.id].due_changed is False

    set_followed(db, [])
    assert set(get_planning(db).source_markers) == {dated.id, undated.id}
    with db.write() as conn:
        _delete_unused_task_tx(conn, dated.id)
    assert set(get_planning(db).source_markers) == {undated.id}


def test_source_markers_are_empty_without_the_bcourses_table(db):
    with db.write() as conn:
        conn.execute("DROP TABLE source_assignments")
    snapshot = get_planning(db)
    assert snapshot.source_markers == {}
    assert snapshot.done_weeks == [] and snapshot.done_completed == 0 and snapshot.done_unplanned == []


def test_invalid_week_still_uses_the_existing_error(client):
    response = client.get("/api/planning", params={"week": "not-a-date"})
    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "invalid_input" and error["field"] == "week" and error["message"]
