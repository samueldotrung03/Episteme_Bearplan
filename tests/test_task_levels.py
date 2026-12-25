"""Three task levels: task, subtask, sub-subtask, and moving a task between them."""
from datetime import datetime
from uuid import uuid4

import pytest

from backend.domain.calendar import application_today
from backend.domain.errors import InvalidInput
from backend.domain.projects import ProjectFinished, create_project
from backend.domain.task_capture import capture_task
from backend.domain.tasks import (
    completion_progress, create_task, finish_preview, get_task, list_tasks, move_task, remove_subtask, set_task_completion,
)
from backend.domain.timer import TimerService
from tests.test_forest import all_rows
from tests.test_timer import FakeClock, observed, stored


@pytest.fixture
def clock():
    return FakeClock()


@pytest.fixture
def timer(db, clock):
    return TimerService(db, clock)


@pytest.fixture
def tree(db):
    """Essay > Draft > (Intro, Body), Essay > Proofread, and Laundry on its own; returns ids by title."""
    ids = {"Essay": create_task(db, "Essay").id}
    for title, parent in (("Draft", "Essay"), ("Intro", "Draft"), ("Proofread", "Essay"), ("Body", "Draft")):
        ids[title] = create_task(db, title, parent_id=ids[parent]).id
    ids["Laundry"] = create_task(db, "Laundry").id
    return ids


def planned_task(db, title, parent_id=None):
    today = application_today()[0]
    result = capture_task(
        db, title=title, project_id=None, parent_id=parent_id, notes=None, deadline=None, estimate_minutes=None,
        operation_id=str(uuid4()), planned_date=today.isoformat(), today=today,
    )
    assert result.placement is not None
    return result.task


def stored_completion(db, task_id):
    with db.read() as conn:
        return conn.execute("SELECT completed_at FROM tasks WHERE id = ?", (task_id,)).fetchone()["completed_at"]


def bumps(db, before):
    """How far each task's revision moved since `before`, by title, leaving out unchanged tasks."""
    earlier = {task.id: task.revision for task in before}
    return {task.title: task.revision - earlier[task.id] for task in list_tasks(db)
            if task.id in earlier and task.revision != earlier[task.id]}


def assert_move_refused(db, task_id, parent_id, message, field="parent_id"):
    before = all_rows(db)
    with pytest.raises(InvalidInput, match=message) as caught:
        move_task(db, task_id, parent_id)
    assert caught.value.field == field
    assert all_rows(db) == before


# --------------------------------------------------------------------------- nesting, order and completion


def test_three_levels_are_allowed_and_a_fourth_is_rejected(db, tree):
    assert get_task(db, tree["Intro"]).parent_id == tree["Draft"]
    before = all_rows(db)
    with pytest.raises(InvalidInput, match="three levels") as caught:
        create_task(db, "Too deep", parent_id=tree["Intro"])
    assert caught.value.field == "parent_id"
    assert all_rows(db) == before


def test_list_puts_each_parent_before_its_whole_subtree(db, tree):
    assert [task.title for task in list_tasks(db)] == ["Essay", "Draft", "Intro", "Body", "Proofread", "Laundry"]
    assert list_tasks(db) == [get_task(db, task.id) for task in list_tasks(db)]


def test_completion_comes_from_the_leaves_at_every_level(db, tree):
    set_task_completion(db, tree["Intro"], True)
    set_task_completion(db, tree["Proofread"], True)
    essay = get_task(db, tree["Essay"])
    assert (essay.completed, essay.subtask_count, essay.completed_subtask_count) == (False, 2, 1)

    body = set_task_completion(db, tree["Body"], True)
    essay, draft = get_task(db, tree["Essay"]), get_task(db, tree["Draft"])
    assert (essay.completed, essay.subtask_count, essay.completed_subtask_count) == (True, 2, 2)
    assert (draft.completed, draft.subtask_count, draft.completed_subtask_count) == (True, 2, 2)
    assert essay.completed_at == draft.completed_at == body.completed_at

    set_task_completion(db, tree["Body"], False)
    for title in ("Essay", "Draft"):
        reopened = get_task(db, tree[title])
        assert not reopened.completed and reopened.completed_at is None
    assert get_task(db, tree["Essay"]).completed_subtask_count == 1


def test_the_top_task_takes_its_latest_leaf_instant_whatever_the_stored_precision(db, tree):
    # As text, "...283Z" sorts after the later "...283500Z".
    instants = {"Intro": "2026-10-20T10:00:00.283500Z", "Body": "2026-10-20T10:00:00.283Z",
                "Proofread": "2026-10-20T10:00:00.283Z"}
    with db.write() as conn:
        for title, instant in instants.items():
            conn.execute("UPDATE tasks SET completed_at = ? WHERE id = ?", (instant, tree[title]))
    assert get_task(db, tree["Essay"]).completed_at == datetime.fromisoformat(instants["Intro"])


@pytest.mark.parametrize("title", ["Essay", "Draft"])
def test_a_container_at_any_level_cannot_be_completed_directly(db, tree, title):
    before = all_rows(db)
    with pytest.raises(InvalidInput, match="Complete its subtasks instead"):
        set_task_completion(db, tree[title], True)
    assert all_rows(db) == before


def test_progress_counts_only_leaves(db, tree):
    set_task_completion(db, tree["Intro"], True)
    assert completion_progress(list_tasks(db)).model_dump() == {"completed": 1, "total": 4}


def test_a_subtask_under_a_finished_subtask_reopens_both_ancestors(db):
    top = create_task(db, "Top")
    middle = create_task(db, "Middle", parent_id=top.id)
    set_task_completion(db, middle.id, True)
    assert get_task(db, top.id).completed
    create_task(db, "New leaf", parent_id=middle.id)
    assert not get_task(db, middle.id).completed and not get_task(db, top.id).completed


def test_finishing_and_reopening_a_project_with_three_levels(db, timer):
    project = create_project(db, "Thesis")
    top = create_task(db, "Top", project_id=project.id)
    middle = create_task(db, "Middle", parent_id=top.id)
    leaf = create_task(db, "Leaf", parent_id=middle.id)
    preview = finish_preview(db, project.id)
    assert [(task.title, task.parent_title) for task in preview.open_tasks] == [("Leaf", "Middle")]
    assert timer.finish_project(project.id, preview.preview_token).completed_tasks == 1
    assert all(task.completed for task in list_tasks(db, project.id))
    assert_finished_project_refuses_move(db, leaf.id, top.id)
    assert_finished_project_refuses_move(db, leaf.id, None)

    timer.reopen_project(project.id)
    assert not any(task.completed for task in list_tasks(db, project.id))


def assert_finished_project_refuses_move(db, task_id, parent_id):
    before = all_rows(db)
    with pytest.raises(ProjectFinished):
        move_task(db, task_id, parent_id)
    assert all_rows(db) == before


# --------------------------------------------------------------------------- moving


def test_move_changes_only_the_parent_and_the_revisions_of_both_ancestor_chains(db, tree):
    before = {task.id: task for task in list_tasks(db)}
    result = move_task(db, tree["Body"], tree["Laundry"])
    after = {task.id: task for task in list_tasks(db)}
    moved, earlier = result.task, before[tree["Body"]]

    assert result.previous_parent_id == tree["Draft"] and moved == after[moved.id]
    assert moved.parent_id == tree["Laundry"] and moved.updated_at > earlier.updated_at
    changed = {"parent_id", "updated_at", "revision"}
    assert moved.model_dump(exclude=changed) == earlier.model_dump(exclude=changed)
    bumped = {tree[title] for title in ("Body", "Draft", "Essay", "Laundry")}
    assert {task_id for task_id in after if after[task_id].revision == before[task_id].revision + 1} == bumped
    assert {task_id for task_id in after if after[task_id].revision == before[task_id].revision} == set(after) - bumped
    for title in ("Draft", "Essay", "Laundry"):
        assert after[tree[title]].updated_at == moved.updated_at


def test_moving_back_restores_the_structure(db, tree):
    order = [task.title for task in list_tasks(db)]
    result = move_task(db, tree["Draft"], None)
    assert result.task.parent_id is None and result.task.subtask_count == 2
    assert [task.title for task in list_tasks(db)] == ["Essay", "Proofread", "Draft", "Intro", "Body", "Laundry"]
    move_task(db, tree["Draft"], result.previous_parent_id)
    assert [task.title for task in list_tasks(db)] == order


def test_a_top_level_task_has_no_previous_parent(db, tree):
    result = move_task(db, tree["Laundry"], tree["Draft"])
    assert result.previous_parent_id is None and result.task.parent_id == tree["Draft"]


@pytest.mark.parametrize("title, parent", [("Body", "Draft"), ("Laundry", None)])
def test_a_move_to_the_current_parent_changes_nothing(db, tree, title, parent):
    before = all_rows(db)
    parent_id = tree[parent] if parent else None
    result = move_task(db, tree[title], parent_id)
    assert result.previous_parent_id == parent_id and result.task == get_task(db, tree[title])
    assert all_rows(db) == before


def test_depth_counts_the_whole_moved_subtree(db, tree):
    assert_move_refused(db, tree["Essay"], tree["Laundry"], "three levels")  # height 3 under level 1
    assert_move_refused(db, tree["Laundry"], tree["Intro"], "three levels")  # height 1 under level 3
    other = create_task(db, "Other")
    second = create_task(db, "Second", parent_id=other.id)
    assert_move_refused(db, tree["Draft"], second.id, "three levels")  # height 2 under level 2
    move_task(db, tree["Draft"], other.id)  # height 2 under level 1
    assert get_task(db, tree["Draft"]).parent_id == other.id


@pytest.mark.parametrize("target", ["Draft", "Intro"])
def test_a_task_cannot_move_under_its_own_descendant(db, tree, target):
    assert_move_refused(db, tree["Essay"], tree[target], "its own subtasks")


def test_a_task_cannot_be_its_own_parent(db, tree):
    assert_move_refused(db, tree["Laundry"], tree["Laundry"], "its own subtask")


def test_move_rejects_missing_tasks(db, tree):
    assert_move_refused(db, tree["Laundry"], str(uuid4()), "No task with id")
    assert_move_refused(db, str(uuid4()), tree["Laundry"], "No task with id", field="task_id")


def test_move_rejects_another_project(db, tree):
    elsewhere = create_task(db, "Elsewhere", project_id=create_project(db, "Other").id)
    assert_move_refused(db, tree["Laundry"], elsewhere.id, "same project")


def test_move_rejects_a_parent_with_an_unfinished_countdown(db, tree, timer):
    timer.start(tree["Laundry"], 25, str(uuid4()))
    assert_move_refused(db, tree["Body"], tree["Laundry"], "unfinished countdown")


def test_move_rejects_a_parent_with_planned_dates(db, tree):
    planned = planned_task(db, "Planned")
    assert_move_refused(db, tree["Body"], planned.id, "planned dates")


def test_a_moved_task_keeps_its_planned_dates(db, tree):
    planned = planned_task(db, "Planned")
    before = all_rows(db)["planned_items"]
    move_task(db, planned.id, tree["Draft"])
    assert before and all_rows(db)["planned_items"] == before


def test_a_moved_task_keeps_its_tracked_time_and_completion(db, tree, timer, clock):
    session = timer.start(tree["Body"], 25, str(uuid4())).active_session
    observed(timer, clock, 8)
    done = timer.complete_task(tree["Body"], True)
    before = stored(db)

    moved = move_task(db, tree["Body"], tree["Laundry"]).task
    assert moved.completed and moved.completed_at == done.completed_at
    assert stored(db) == before
    last = timer.get().last_session
    assert (last.id, last.task_id, last.active_seconds) == (session.id, tree["Body"], 8)
    # Its new parent takes its completion; its old one no longer counts it.
    assert get_task(db, tree["Laundry"]).completed_at == done.completed_at
    assert get_task(db, tree["Draft"]).subtask_count == 1


def test_a_task_can_move_while_its_own_countdown_runs(db, tree, timer):
    session = timer.start(tree["Body"], 25, str(uuid4())).active_session
    before = stored(db)
    move_task(db, tree["Body"], None)
    assert stored(db) == before
    assert timer.get().active_session.id == session.id


def test_a_completed_parent_gives_up_its_own_completion(db, tree):
    set_task_completion(db, tree["Laundry"], True)
    assert stored_completion(db, tree["Laundry"]) is not None
    move_task(db, tree["Body"], tree["Laundry"])
    # The column itself: the derived value would hide a stale one.
    assert stored_completion(db, tree["Laundry"]) is None
    assert not get_task(db, tree["Laundry"]).completed
    move_task(db, tree["Body"], None)
    assert not get_task(db, tree["Laundry"]).completed


def test_a_parent_that_loses_its_last_child_is_an_open_task(db):
    top = create_task(db, "Top")
    middle = create_task(db, "Middle", parent_id=top.id)
    leaf = create_task(db, "Leaf", parent_id=middle.id)
    set_task_completion(db, leaf.id, True)
    assert get_task(db, top.id).completed

    move_task(db, leaf.id, None)
    emptied = get_task(db, middle.id)
    assert emptied.subtask_count == 0 and not emptied.completed and emptied.completed_at is None
    assert not get_task(db, top.id).completed
    assert set_task_completion(db, middle.id, True).completed


# --------------------------------------------------------------------------- removing


def test_a_subtask_with_subtasks_cannot_be_removed(db, tree):
    before = all_rows(db)
    with pytest.raises(InvalidInput, match="Remove its subtasks first") as caught:
        remove_subtask(db, tree["Draft"])
    assert caught.value.field == "task_id" and all_rows(db) == before

    remove_subtask(db, tree["Intro"])
    assert remove_subtask(db, tree["Body"]).id == tree["Draft"]
    assert remove_subtask(db, tree["Draft"]).id == tree["Essay"]


# --------------------------------------------------------------------------- ancestor revisions


def test_completing_and_reopening_a_leaf_bumps_every_ancestor_once(db, tree):
    for complete in (True, False):
        before = list_tasks(db)
        leaf = set_task_completion(db, tree["Intro"], complete)
        assert bumps(db, before) == {"Intro": 1, "Draft": 1, "Essay": 1}
        assert {get_task(db, tree[title]).updated_at for title in ("Draft", "Essay")} == {leaf.updated_at}

        unchanged = all_rows(db)
        set_task_completion(db, tree["Intro"], complete)
        assert all_rows(db) == unchanged


def test_creating_and_removing_a_leaf_bumps_every_ancestor_once(db, tree):
    before = list_tasks(db)
    leaf = create_task(db, "Outro", parent_id=tree["Draft"])
    assert bumps(db, before) == {"Draft": 1, "Essay": 1}

    before = list_tasks(db)
    remove_subtask(db, leaf.id)
    assert bumps(db, before) == {"Draft": 1, "Essay": 1}


def test_moving_a_leaf_to_the_top_level_bumps_every_former_ancestor(db, tree):
    before = list_tasks(db)
    move_task(db, tree["Body"], None)
    assert bumps(db, before) == {"Body": 1, "Draft": 1, "Essay": 1}


def test_a_shared_ancestor_is_bumped_once_by_a_move(db, tree):
    before = list_tasks(db)
    move_task(db, tree["Body"], tree["Proofread"])
    assert bumps(db, before) == {"Body": 1, "Draft": 1, "Proofread": 1, "Essay": 1}


# --------------------------------------------------------------------------- damaged levels


@pytest.fixture
def cycle(db):
    """Two tasks stored as each other's parent, which only a hand edit can do; returns their ids."""
    first, second = create_task(db, "First").id, create_task(db, "Second").id
    with db.write() as conn:
        conn.execute("UPDATE tasks SET parent_id = ? WHERE id = ?", (second, first))
        conn.execute("UPDATE tasks SET parent_id = ? WHERE id = ?", (first, second))
    return first, second


def assert_damaged(db, action, field):
    before = all_rows(db)
    with pytest.raises(InvalidInput, match="levels are damaged") as caught:
        action()
    assert caught.value.field == field
    assert all_rows(db) == before


def test_a_parent_cycle_is_reported_when_reading(db, cycle):
    for task_id in cycle:
        assert_damaged(db, lambda: get_task(db, task_id), "task_id")


def test_a_parent_cycle_is_reported_when_listing(db, cycle):
    assert_damaged(db, lambda: list_tasks(db), "task_id")
    project_id = create_project(db, "Healthy").id
    healthy = create_task(db, "Healthy task", project_id=project_id)
    assert list_tasks(db, project_id) == [healthy]


def test_a_parent_cycle_is_reported_when_creating_a_subtask(db, cycle):
    assert_damaged(db, lambda: create_task(db, "New", parent_id=cycle[0]), "parent_id")


def test_a_parent_cycle_is_reported_when_moving(db, cycle):
    healthy = create_task(db, "Healthy").id
    assert_damaged(db, lambda: move_task(db, healthy, cycle[0]), "parent_id")
    for target in (healthy, None):
        assert_damaged(db, lambda: move_task(db, cycle[0], target), "task_id")


# --------------------------------------------------------------------------- route


def test_move_route_moves_and_moves_back(client, db, tree):
    path = f"/api/tasks/{tree['Body']}/move"
    response = client.post(path, json={"parent_id": None})
    assert response.status_code == 200
    body = response.json()
    assert body["previous_parent_id"] == tree["Draft"]
    assert body["task"]["id"] == tree["Body"] and body["task"]["parent_id"] is None

    response = client.post(path, json={"parent_id": body["previous_parent_id"]})
    assert response.status_code == 200 and response.json()["previous_parent_id"] is None
    assert get_task(db, tree["Body"]).parent_id == tree["Draft"]


@pytest.mark.parametrize("body", [{}, {"parent_id": 7}, {"parent_id": True}, {"parent_id": None, "project_id": "x"}])
def test_move_route_rejects_a_malformed_body(client, db, tree, body):
    before = all_rows(db)
    response = client.post(f"/api/tasks/{tree['Body']}/move", json=body)
    # The same status and shape as another task route's malformed body.
    similar = client.put(f"/api/tasks/{tree['Body']}/completion", json={"complete": "yes"})
    assert response.status_code == similar.status_code >= 400
    assert response.json()["error"].keys() == similar.json()["error"].keys()
    assert all_rows(db) == before


def test_move_route_reports_rule_errors_like_the_other_task_routes(client, db, tree):
    before = all_rows(db)
    too_deep = client.post(f"/api/tasks/{tree['Laundry']}/move", json={"parent_id": tree["Intro"]})
    created = client.post("/api/tasks", json={"title": "Too deep", "parent_id": tree["Intro"]})
    assert too_deep.status_code == created.status_code >= 400 and too_deep.json() == created.json()
    assert too_deep.json()["error"]["field"] == "parent_id"

    missing = str(uuid4())
    moved = client.post(f"/api/tasks/{missing}/move", json={"parent_id": None})
    edited = client.patch(f"/api/tasks/{missing}", json={"title": "New"})
    assert moved.status_code == edited.status_code >= 400 and moved.json() == edited.json()
    assert all_rows(db) == before
