"""Day plans explain one day, change it once, and can put it back."""

from __future__ import annotations

import random
import sqlite3
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.domain.dayplan import DayPlanConflict, DayPlanService
from backend.domain.errors import InvalidInput
from backend.domain.planning import (
    WeekConflict, create_placement, list_placements, move_placement, remove_placement, set_placement_time,
)
from backend.domain.projects import create_project
from backend.domain.tasks import create_task, list_tasks, set_task_completion, update_task
from backend.domain.weeks import close_week, preview_close
from backend.routes import dayplan as routes
from backend.storage.db import Database, open_database

DAY = "2026-03-04"  # A Wednesday; its week starts Monday 2026-03-02.
NEXT = "2026-03-05"
NOON = datetime(2026, 3, 4, 20, tzinfo=UTC)  # 12:00 in Los Angeles.
MORNING = NOON - timedelta(hours=4)  # Before the default window opens, so all of it is still ahead.


@pytest.fixture(autouse=True)
def _zone(monkeypatch) -> None:
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")


def service(db: Database, busy=(), needs=(), now: datetime = MORNING) -> DayPlanService:
    """busy is one list for every day, or a dict of day -> list."""
    return DayPlanService(db, lambda conn, day: list(busy.get(day, ()) if isinstance(busy, dict) else busy),
                          lambda conn, day: list(needs), lambda: now)


def plan(day: str = DAY, **fields) -> dict:
    return {"day": day, **fields}


def apply(plans: DayPlanService, draft: dict, operation_id: str | None = None) -> dict:
    return plans.apply(operation_id or str(uuid4()), draft["preview_token"], draft["plan"])


def dump(db: Database) -> list[str]:
    """Every saved row, so "nothing changed" means nothing at all."""
    with db.read() as conn:
        return list(conn.iterdump())


def table(db: Database, name: str) -> list[tuple]:
    with db.read() as conn:
        return [tuple(row) for row in conn.execute(f"SELECT * FROM {name} ORDER BY 1")]


def placed(draft: dict) -> dict[str, tuple]:
    return {item["title"]: (item["action"], item["start_minute"], item["end_minute"]) for item in draft["placements"]}


def record(db: Database, task, start: datetime, minutes: int, state: str = "finished") -> None:
    """One saved countdown with a single interval."""
    session, begin, end = str(uuid4()), start.isoformat().replace("+00:00", "Z"), (start + timedelta(minutes=minutes)).isoformat().replace("+00:00", "Z")
    done = state == "finished"
    with db.write() as conn:
        conn.execute(
            "INSERT INTO timer_sessions (id, start_operation_id, task_id, task_title, project_id, project_name, duration_minutes, state, "
            "active_microseconds, started_at, checkpoint_at, finished_at, outcome) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (session, str(uuid4()), task.id, task.title, task.project_id, "Project", minutes, state, minutes * 60_000_000,
             begin, end, end if done else None, "completed" if done else None))
        conn.execute(
            "INSERT INTO timer_intervals (id, session_id, started_at, checkpoint_at, ended_at, active_microseconds) VALUES (?,?,?,?,?,?)",
            (str(uuid4()), session, begin, end, end, minutes * 60_000_000))


def preferences(plans: DayPlanService, **changes) -> dict:
    saved = plans.preferences()
    revision = saved.pop("revision")
    return plans.save_preferences(revision, {**saved, **changes})


# --------------------------------------------------------------------------- preview


def test_two_hours_of_work_in_ninety_free_minutes_leaves_thirty(db: Database) -> None:
    create_task(db, "Problem set", deadline=DAY, estimate_minutes=120)
    # Overlapping and touching busy periods cover 90 distinct minutes of a three-hour window.
    plans = service(db, busy=[(540, 600), (570, 615), (615, 630)])
    draft = plans.preview(plan(start_minute=540, end_minute=720))
    assert draft["busy"] == [[540, 630]] and draft["free"] == [[630, 720]]
    assert draft["capacity_minutes"] == 90 and draft["required_minutes"] == 120
    assert draft["shortfall_minutes"] == draft["unallocated_minutes"] == 30
    assert placed(draft) == {"Problem set": ("add", 630, 720)}
    assert draft["not_fitting"][0]["minutes"] == 30


def test_preview_writes_nothing_and_repeats_exactly(db: Database) -> None:
    for title, deadline in (("Later", "2026-03-20"), ("Today", DAY), ("Someday", None)):
        create_task(db, title, deadline=deadline, estimate_minutes=30)
    before = dump(db)
    first, second = service(db).preview(plan()), service(db).preview(plan())
    assert first == second and dump(db) == before
    assert [item["title"] for item in first["ranked"]] == ["Today", "Later", "Someday"]
    assert first["next_action"]["title"] == "Today" and first["alternative"]["title"] == "Later"
    assert first["next_action"]["smaller_step_minutes"] == 15
    assert f"Due {DAY}; the deadline is not changed" in first["ranked"][0]["reasons"]


def test_unknown_estimate_is_reported_and_only_a_chosen_step_is_placed(db: Database) -> None:
    task = create_task(db, "Essay", deadline=DAY)
    draft = service(db).preview(plan())
    assert draft["unknown_estimates"] == [task.id] and draft["placements"] == []
    assert draft["ranked"][0]["remaining_minutes"] is None and draft["required_minutes"] == 0
    stepped = service(db).preview(plan(step_minutes={task.id: 25}))
    assert placed(stepped) == {"Essay": ("add", 540, 565)} and stepped["unknown_estimates"] == [task.id]


def test_recorded_time_reduces_what_is_left_and_never_implies_completion(db: Database) -> None:
    task = create_task(db, "Reading", deadline=DAY, estimate_minutes=60)
    record(db, task, NOON - timedelta(hours=5), 20)
    assert service(db).preview(plan())["ranked"][0]["remaining_minutes"] == 40
    record(db, task, NOON - timedelta(hours=3), 40)
    draft = service(db).preview(plan())
    assert draft["ranked"][0]["remaining_minutes"] is None and draft["unknown_estimates"] == [task.id]


def test_shorter_step_reports_the_rest(db: Database) -> None:
    task = create_task(db, "Lab", deadline=DAY, estimate_minutes=90)
    draft = service(db).preview(plan(step_minutes={task.id: 30}))
    assert placed(draft) == {"Lab": ("add", 540, 570)}
    assert draft["not_fitting"][0]["minutes"] == 60 and "shorter step" in draft["not_fitting"][0]["reason"]


def test_parked_and_snoozed_work_never_outranks_a_deadline(db: Database) -> None:
    idea, later = create_task(db, "Idea", estimate_minutes=10), create_task(db, "Not yet", estimate_minutes=10)
    create_task(db, "Homework", deadline="2026-03-20", estimate_minutes=30)
    plans = service(db)
    create_placement(db, idea.id, DAY)
    preferences(plans, parked=[idea.id], snoozed={later.id: NEXT})
    draft = plans.preview(plan())
    assert [item["title"] for item in draft["ranked"]] == ["Homework"] and draft["next_action"]["title"] == "Homework"
    assert {item["title"]: item["reason"] for item in draft["excluded"]} == {
        "Idea": "Parked by you", "Not yet": f"Snoozed by you until {NEXT}"}
    assert "Not yet" in [item["title"] for item in plans.preview(plan(NEXT))["ranked"]]


@pytest.mark.parametrize("busy, free", [
    ([(0, 1440)], []),
    ([(0, 540), (1020, 1440)], [[540, 1020]]),
    ([(1380, 1440), (0, 30)], [[540, 1020]]),
    ([(600, 600)], [[540, 1020]]),
    ([(600, 660), (600, 630), (660, 700)], [[540, 600], [700, 1020]]),
])
def test_busy_window_edges(db: Database, busy, free) -> None:
    create_task(db, "Work", deadline=DAY, estimate_minutes=30)
    draft = service(db, busy=busy).preview(plan())
    assert draft["free"] == free and draft["capacity_minutes"] == sum(b - a for a, b in free)
    if not free:
        assert draft["placements"] == [] and draft["shortfall_minutes"] == 30
        assert draft["next_action"]["smaller_step_minutes"] is None


def test_whole_day_window_and_empty_day(db: Database) -> None:
    draft = service(db).preview(plan(start_minute=0, end_minute=1440))
    assert draft["free"] == [[0, 1440]] and draft["ranked"] == draft["placements"] == []
    assert draft["next_action"] is None and draft["alternative"] is None and draft["shortfall_minutes"] == 0
    assert apply(service(db), draft)["changed"] == []


@pytest.mark.parametrize("day, free, capacity", [
    ("2026-03-08", [[0, 120], [180, 1440]], 1380),  # 02:00-03:00 never happens.
    ("2026-11-01", [[0, 1440]], 1440),  # The repeated hour is counted once.
])
def test_clock_change_days(db: Database, day, free, capacity) -> None:
    draft = service(db).preview(plan(day, start_minute=0, end_minute=1440))
    assert draft["free"] == free and draft["capacity_minutes"] == capacity


def test_application_calendar_decides_today(db: Database) -> None:
    late = datetime(2026, 3, 5, 7, 30, tzinfo=UTC)  # Already the 5th in UTC, still 23:30 on the 4th here.
    assert service(db, now=late).preview({})["day"] == DAY
    with pytest.raises(DayPlanConflict):
        service(db, now=late + timedelta(hours=1)).preview(plan(DAY))


def test_latest_start_counts_free_days_back_from_the_deadline(db: Database) -> None:
    create_task(db, "Report", deadline="2026-03-06", estimate_minutes=120)
    busy = {"2026-03-06": [(0, 1440)], NEXT: [(600, 1440)]}
    item = service(db, busy).preview(plan())["ranked"][0]
    assert (item["latest_start"], item["start_status"], item["required"]) == (DAY, "start_by", True)
    assert service(db).preview(plan())["ranked"][0]["latest_start"] == "2026-03-06"


def test_exam_need_explains_why_today_matters_and_is_never_placed(db: Database) -> None:
    needs = [{"course_id": "c", "assessment_key": "m1", "title": "Midterm", "deadline": NEXT, "estimated_minutes": 60},
             {"title": "Final", "deadline": "2026-03-20", "estimated_minutes": None}, {}]
    draft = service(db, needs=needs).preview(plan())
    midterm, final, bare = draft["academic_needs"]
    assert midterm["needs_work_today"] and midterm["latest_start"] == DAY and DAY in midterm["reason"]
    assert final["start_status"] == "unknown_estimate" and not final["needs_work_today"]
    assert bare["start_status"] == "no_deadline"
    assert draft["placements"] == [] and list_tasks(db) == []


def test_fixed_protected_and_locked_time_is_never_planned_over(db: Database) -> None:
    timed, locked = create_task(db, "Seminar", estimate_minutes=60), create_task(db, "Locked", estimate_minutes=30)
    create_task(db, "Flexible", deadline=DAY, estimate_minutes=60)
    set_placement_time(db, create_placement(db, timed.id, DAY).id, "10:00")
    plans = service(db, busy=[(660, 720)])
    preferences(plans, protected={DAY: [[720, 780]]})
    apply(plans, plans.preview(plan(task_ids=[locked.id])))
    block = plans.blocks(DAY)["blocks"][0]
    plans.edit_block(block["placement_id"], block["revision"], locked=True)
    rows = table(db, "placement_times")

    draft = plans.preview(plan())
    assert (block["start_minute"], block["end_minute"]) == (540, 570)
    assert draft["free"] == [[570, 600], [780, 1020]]
    assert placed(draft) == {"Flexible": ("add", 780, 840)}
    apply(plans, draft)
    assert table(db, "placement_times") == rows
    assert plans.blocks(DAY)["blocks"][0]["locked"] and plans.blocks(DAY)["blocks"][0]["start_minute"] == 540


def test_start_time_without_a_length_holds_the_rest_of_the_day(db: Database) -> None:
    placement = create_placement(db, create_task(db, "Meeting").id, DAY)
    set_placement_time(db, placement.id, "16:00")
    draft = service(db).preview(plan())
    assert draft["free"] == [[540, 960]] and "no known length" in draft["held"][0]["reason"]
    with pytest.raises(DayPlanConflict):
        service(db).preview(plan(NEXT, moves={placement.task_id: placement.id}))


def test_weekly_budget_counts_recorded_time_and_can_be_overridden(db: Database) -> None:
    task = create_task(db, "Side project", project_id=create_project(db, "Side").id, deadline=DAY, estimate_minutes=120)
    record(db, task, NOON - timedelta(days=1), 30)
    plans = service(db)
    preferences(plans, budgets={task.project_id: 60})
    draft = plans.preview(plan())
    assert placed(draft) == {"Side project": ("add", 540, 570)} and "budget" in draft["not_fitting"][0]["reason"]
    assert placed(plans.preview(plan(override_budgets=True))) == {"Side project": ("add", 540, 630)}


# --------------------------------------------------------------------------- apply


def test_apply_changes_only_placements_and_replays_after_restart(db: Database) -> None:
    task = create_task(db, "Problem set", deadline=DAY, estimate_minutes=60)
    record(db, task, NOON - timedelta(hours=5), 10)
    kept = ("tasks", "timer_sessions", "timer_intervals", "coin_awards", "placement_times", "google_events")
    with db.read() as conn:
        present = [name for name in kept if conn.execute("SELECT 1 FROM sqlite_master WHERE name = ?", (name,)).fetchone()]
    before = {name: table(db, name) for name in present}
    plans, operation_id = service(db), str(uuid4())
    draft = plans.preview(plan())
    receipt = apply(plans, draft, operation_id)
    assert {name: table(db, name) for name in present} == before
    assert [(p.task_id, p.planned_date.isoformat()) for p in list_placements(db)] == [(task.id, DAY)]

    # A replay is answered before any check of saved state, even once the day is over.
    set_task_completion(db, task.id, True)
    saved = dump(db)
    again = service(open_database(db.path), now=NOON + timedelta(days=30))
    assert apply(again, draft, operation_id) == receipt and dump(db) == saved


def test_reused_operation_id_with_other_work_conflicts(db: Database) -> None:
    create_task(db, "Work", deadline=DAY, estimate_minutes=30)
    plans, operation_id = service(db), str(uuid4())
    apply(plans, plans.preview(plan()), operation_id)
    other, saved = plans.preview(plan(end_minute=900)), dump(db)
    with pytest.raises(DayPlanConflict):
        apply(plans, other, operation_id)
    with pytest.raises(DayPlanConflict):
        plans.reverse(operation_id, operation_id)
    assert dump(db) == saved


@pytest.mark.parametrize("bad", ["", "x", str(uuid4()).upper(), uuid4().hex, "{" + str(uuid4()) + "}", None])
def test_operation_id_must_be_canonical(db: Database, bad) -> None:
    draft = service(db).preview(plan())
    with pytest.raises(InvalidInput):
        service(db).apply(bad, draft["preview_token"], draft["plan"])


@pytest.mark.parametrize("change", ["task", "calendar", "lock", "preference", "placement", "need", "week"])
def test_changes_since_preview_reject_apply(db: Database, change: str) -> None:
    task, other = create_task(db, "Work", deadline=DAY, estimate_minutes=30), create_task(db, "Other", estimate_minutes=30)
    plans = service(db)
    apply(plans, plans.preview(plan(task_ids=[other.id])))
    draft = plans.preview(plan())
    if change == "task":
        update_task(db, task.id, title="Renamed")
    elif change == "calendar":
        plans = service(db, busy=[(1000, 1010)])
    elif change == "lock":
        block = plans.blocks(DAY)["blocks"][0]
        plans.edit_block(block["placement_id"], block["revision"], locked=True)
    elif change == "preference":
        preferences(plans, quiet_mode=True)
    elif change == "placement":
        create_placement(db, task.id, DAY)
    elif change == "need":
        plans = service(db, needs=[{"title": "Quiz", "deadline": NEXT, "estimated_minutes": 10}])
    else:
        close_week(db, DAY, preview_close(db, DAY).preview_token)
    saved = dump(db)
    with pytest.raises((DayPlanConflict, WeekConflict)):
        apply(plans, draft)
    assert dump(db) == saved


def test_failed_write_rolls_back_everything(db: Database) -> None:
    for title in ("One", "Two"):
        create_task(db, title, deadline=DAY, estimate_minutes=30)
    plans, operation_id = service(db), str(uuid4())
    draft = plans.preview(plan())
    with db.write() as conn:
        conn.execute("CREATE TRIGGER fail_receipt BEFORE INSERT ON dayplan_operations BEGIN SELECT RAISE(ABORT, 'full'); END")
    saved = dump(db)
    with pytest.raises(sqlite3.Error):
        apply(plans, draft, operation_id)
    assert dump(db) == saved and list_placements(db) == []
    with db.write() as conn:
        conn.execute("DROP TRIGGER fail_receipt")
    assert len(apply(plans, draft, operation_id)["changed"]) == 2


def test_closed_weeks_parents_and_duplicates_are_refused(db: Database) -> None:
    parent = create_task(db, "Container")
    child = create_task(db, "Part", parent_id=parent.id, estimate_minutes=30, deadline=DAY)
    plans = service(db)
    with pytest.raises(InvalidInput):
        plans.preview(plan(task_ids=[parent.id]))
    assert [item["task_id"] for item in plans.preview(plan())["ranked"]] == [child.id]

    here, there = create_placement(db, child.id, DAY), create_placement(db, child.id, NEXT)
    with pytest.raises(InvalidInput):  # Already on that day: a move would duplicate it.
        plans.preview(plan(moves={child.id: there.id}))
    apply(plans, plans.preview(plan()))
    assert {p.id for p in list_placements(db)} == {here.id, there.id}

    close_week(db, DAY, preview_close(db, DAY).preview_token)
    with pytest.raises(WeekConflict):
        plans.preview(plan())


def test_replan_clears_a_flexible_block_that_no_longer_fits(db: Database) -> None:
    first = create_task(db, "First", estimate_minutes=60)
    plans = service(db)
    apply(plans, plans.preview(plan(end_minute=600)))
    urgent = create_task(db, "Urgent", deadline=DAY, estimate_minutes=60)
    draft = plans.preview(plan(end_minute=600))
    assert placed(draft) == {"Urgent": ("add", 540, 600), "First": ("clear", None, None)}
    receipt = apply(plans, draft)
    assert [b["title"] for b in plans.blocks(DAY)["blocks"]] == ["Urgent"]
    assert {p.task_id for p in list_placements(db)} == {first.id, urgent.id}
    plans.reverse(str(uuid4()), receipt["operation_id"])
    assert [(b["title"], b["start_minute"], b["end_minute"]) for b in plans.blocks(DAY)["blocks"]] == [("First", 540, 600)]
    assert {p.task_id for p in list_placements(db)} == {first.id}


def test_unchanged_replan_keeps_blocks(db: Database) -> None:
    create_task(db, "Work", deadline=DAY, estimate_minutes=30)
    plans = service(db)
    apply(plans, plans.preview(plan()))
    before, draft = plans.blocks(DAY), plans.preview(plan())
    assert placed(draft) == {"Work": ("keep", 540, 570)}
    assert apply(plans, draft)["changed"] == [] and plans.blocks(DAY) == before


# --------------------------------------------------------------------------- reverse


def test_reverse_restores_moved_and_added_work_and_its_day_order(db: Database) -> None:
    tasks = [create_task(db, title, estimate_minutes=30) for title in ("A", "B", "C", "New")]
    sources = [create_placement(db, task.id, NEXT) for task in tasks[:3]]
    plans = service(db)
    draft = plans.preview(plan(task_ids=[tasks[0].id, tasks[1].id, tasks[3].id],
                               moves={tasks[0].id: sources[0].id, tasks[1].id: sources[1].id}))
    receipt = apply(plans, draft)
    assert {p.id for p in list_placements(db) if p.planned_date.isoformat() == DAY} > {sources[0].id, sources[1].id}

    operation_id = str(uuid4())
    undone = plans.reverse(operation_id, receipt["operation_id"])
    assert [(p.id, p.planned_date.isoformat(), p.position) for p in list_placements(db)] == [
        (source.id, NEXT, index) for index, source in enumerate(sources)]
    assert plans.blocks(DAY)["blocks"] == plans.blocks(NEXT)["blocks"] == []
    saved = dump(db)
    assert plans.reverse(operation_id, receipt["operation_id"]) == undone
    with pytest.raises(DayPlanConflict):
        plans.reverse(str(uuid4()), receipt["operation_id"])
    assert dump(db) == saved


@pytest.mark.parametrize("change", ["move", "remove", "time", "lock", "close"])
def test_reverse_refuses_when_its_work_changed(db: Database, change: str) -> None:
    create_task(db, "Work", deadline=DAY, estimate_minutes=30)
    plans = service(db)
    receipt = apply(plans, plans.preview(plan()))
    block = plans.blocks(DAY)["blocks"][0]
    placement_id = block["placement_id"]
    if change == "move":
        move_placement(db, placement_id, NEXT)
    elif change == "remove":
        remove_placement(db, placement_id)
    elif change == "time":
        set_placement_time(db, placement_id, "09:00")
    elif change == "lock":
        plans.edit_block(placement_id, block["revision"], locked=True)
    else:
        close_week(db, DAY, preview_close(db, DAY).preview_token)
    saved = dump(db)
    with pytest.raises(DayPlanConflict):
        plans.reverse(str(uuid4()), receipt["operation_id"])
    assert dump(db) == saved


def test_reverse_ignores_unrelated_changes_and_leaves_them(db: Database) -> None:
    task = create_task(db, "Work", deadline=DAY, estimate_minutes=30)
    unrelated = create_placement(db, create_task(db, "Mine").id, DAY)
    plans = service(db)
    receipt = apply(plans, plans.preview(plan(task_ids=[task.id])))
    remove_placement(db, unrelated.id)
    added = create_placement(db, create_task(db, "Added later").id, DAY)
    record(db, task, NOON, 10)
    service(db, busy=[(0, 1440)]).reverse(str(uuid4()), receipt["operation_id"])
    assert [p.id for p in list_placements(db)] == [added.id]


def test_plans_reverse_newest_first(db: Database) -> None:
    create_task(db, "Work", deadline=DAY, estimate_minutes=30)
    plans = service(db)
    first = apply(plans, plans.preview(plan()))
    second = apply(plans, plans.preview(plan(start_minute=600)))
    with pytest.raises(DayPlanConflict):
        plans.reverse(str(uuid4()), first["operation_id"])
    plans.reverse(str(uuid4()), second["operation_id"])
    plans.reverse(str(uuid4()), first["operation_id"])
    assert list_placements(db) == []


@pytest.mark.parametrize("action", ["retime", "clear"])
@pytest.mark.parametrize("fixed", ["lock", "start time"])
def test_reverse_refuses_to_restore_a_block_over_fixed_time(db: Database, action: str, fixed: str) -> None:
    first, second = create_task(db, "First", estimate_minutes=60), create_task(db, "Second", estimate_minutes=60)
    plans = service(db)
    apply(plans, plans.preview(plan(task_ids=[first.id])))  # 09:00 to 10:00.
    preferences(plans, protected={DAY: [[540, 600 if action == "retime" else 1440]]})
    draft = plans.preview(plan(task_ids=[first.id]))
    assert placed(draft)["First"][0] == action
    receipt = apply(plans, draft)
    preferences(plans, protected={})
    if fixed == "lock":
        apply(plans, plans.preview(plan(task_ids=[second.id])))
        block = next(b for b in plans.blocks(DAY)["blocks"] if b["title"] == "Second")
        plans.edit_block(block["placement_id"], block["revision"], start_minute=570, end_minute=630, locked=True)
    else:
        set_placement_time(db, create_placement(db, second.id, DAY).id, "09:30")
    saved = dump(db)
    with pytest.raises(DayPlanConflict):
        plans.reverse(str(uuid4()), receipt["operation_id"])
    assert dump(db) == saved


def test_reverse_keeps_the_day_of_added_work_that_was_completed(db: Database) -> None:
    task = create_task(db, "Work", deadline=DAY, estimate_minutes=30)
    plans = service(db)
    receipt = apply(plans, plans.preview(plan()))
    set_task_completion(db, task.id, True)
    saved = dump(db)
    with pytest.raises(DayPlanConflict):
        plans.reverse(str(uuid4()), receipt["operation_id"])
    assert dump(db) == saved
    set_task_completion(db, task.id, False)
    plans.reverse(str(uuid4()), receipt["operation_id"])
    assert list_placements(db) == []


# --------------------------------------------------------------------------- windows, held and earlier-planned time


def test_the_window_applies_only_to_the_planned_day(db: Database) -> None:
    create_task(db, "Essay", deadline="2026-03-06", estimate_minutes=240)
    item = service(db).preview(plan(start_minute=960))["ranked"][0]
    assert (item["latest_start"], item["start_status"], item["required"]) == ("2026-03-06", "start_by", False)


def test_today_starts_now_and_its_token_stays_valid(db: Database) -> None:
    create_task(db, "Work", deadline=DAY, estimate_minutes=30)
    later = service(db, now=NOON + timedelta(minutes=1, seconds=1))
    draft = later.preview({})
    assert draft["plan"]["start_minute"] == 725 and placed(draft) == {"Work": ("add", 725, 755)}
    assert later.preview({"start_minute": None}) == draft
    assert later.preview(plan(NEXT))["plan"]["start_minute"] == 540
    assert service(db).preview({})["plan"]["start_minute"] == 540
    assert later.preview(plan(start_minute=540))["free"] == [[540, 1020]]  # A start that was sent is kept.
    assert len(apply(service(db, now=NOON + timedelta(hours=2)), draft)["changed"]) == 1


def test_apply_without_a_start_fills_it_the_same_way_and_still_replays(db: Database) -> None:
    create_task(db, "Work", deadline=DAY, estimate_minutes=30)
    draft, operation_id = service(db, now=NOON).preview({}), str(uuid4())
    later = service(db, now=NOON + timedelta(minutes=6))
    with pytest.raises(DayPlanConflict):
        later.apply(operation_id, draft["preview_token"], plan())
    receipt = service(db, now=NOON).apply(operation_id, draft["preview_token"], plan())
    assert later.apply(operation_id, draft["preview_token"], plan()) == receipt


def test_a_window_that_is_over_is_explained(db: Database) -> None:
    create_task(db, "Work", deadline=DAY, estimate_minutes=30)
    evening = service(db, now=NOON + timedelta(hours=7))
    draft = evening.preview({})
    assert draft["capacity_minutes"] == 0 and draft["free"] == draft["placements"] == []
    assert "already over" in draft["window_note"] and draft["not_fitting"][0]["reason"] == draft["window_note"]
    assert draft["shortfall_minutes"] == 30
    assert apply(service(db, now=NOON + timedelta(hours=8)), draft)["changed"] == []
    assert service(db).preview(plan())["window_note"] is None


def test_fixed_time_shorter_than_the_work_reports_the_rest(db: Database) -> None:
    task = create_task(db, "Problem set", deadline=DAY, estimate_minutes=120)
    plans, window = service(db), {"start_minute": 540, "end_minute": 630}
    apply(plans, plans.preview(plan(**window)))
    block = plans.blocks(DAY)["blocks"][0]
    plans.edit_block(block["placement_id"], block["revision"], locked=True)
    draft = plans.preview(plan(**window))
    assert draft["required_minutes"] == draft["shortfall_minutes"] == draft["unallocated_minutes"] == 30
    [left] = draft["not_fitting"]
    assert (left["task_id"], left["minutes"], left["placed_minutes"], left["required"]) == (task.id, 30, 90, True)


def test_start_time_near_midnight_reports_the_rest(db: Database) -> None:
    task = create_task(db, "Late", deadline=DAY, estimate_minutes=120)
    set_placement_time(db, create_placement(db, task.id, DAY).id, "23:00")
    draft = service(db).preview(plan())
    assert draft["required_minutes"] == draft["unallocated_minutes"] == 60 and draft["shortfall_minutes"] == 0


def test_time_set_aside_on_other_days_is_not_planned_twice(db: Database) -> None:
    task = create_task(db, "Reading", deadline="2026-03-20", estimate_minutes=60)
    plans = service(db)
    apply(plans, plans.preview(plan(NEXT)))
    draft = plans.preview(plan())
    item = draft["ranked"][0]
    assert draft["placements"] == draft["not_fitting"] == draft["unknown_estimates"] == []
    assert (item["remaining_minutes"], item["blocked_elsewhere_minutes"], item["start_status"]) == (60, 60, "blocked_elsewhere")
    assert "60 minutes are already set aside on other days" in item["reasons"]
    block = plans.blocks(NEXT)["blocks"][0]
    plans.edit_block(block["placement_id"], block["revision"], end_minute=580)
    assert placed(plans.preview(plan())) == {"Reading": ("add", 540, 560)}
    # The placement being moved is not time on another day, and a past block is not work done.
    assert placed(plans.preview(plan(moves={task.id: block["placement_id"]}))) == {"Reading": ("move", 540, 600)}
    assert placed(service(db, now=MORNING + timedelta(days=2)).preview(plan("2026-03-06"))) == {"Reading": ("add", 540, 600)}


def test_time_after_the_deadline_does_not_cover_due_work(db: Database) -> None:
    create_task(db, "Essay", deadline=DAY, estimate_minutes=120)
    plans = service(db)
    apply(plans, plans.preview(plan("2026-03-06")))
    draft = plans.preview(plan(end_minute=600))
    item = draft["ranked"][0]
    assert (draft["required_minutes"], draft["shortfall_minutes"], draft["not_fitting"][0]["minutes"]) == (120, 60, 60)
    assert (item["blocked_elsewhere_minutes"], item["blocked_after_deadline_minutes"]) == (0, 120)
    assert "120 minutes set aside after the deadline are not counted" in item["reasons"]


def test_a_block_that_passed_today_does_not_cover_tomorrow(db: Database) -> None:
    create_task(db, "Work", deadline=NEXT, estimate_minutes=60)
    apply(service(db), service(db).preview(plan()))
    evening = service(db, now=NOON + timedelta(hours=6)).preview(plan(NEXT))
    assert placed(evening) == {"Work": ("add", 540, 600)} and evening["required_minutes"] == 60
    during = service(db, now=MORNING + timedelta(minutes=80)).preview(plan(NEXT))  # 09:20, 40 minutes still ahead.
    assert placed(during) == {"Work": ("add", 540, 560)}


def test_work_recorded_during_a_block_is_counted_once(db: Database) -> None:
    task = create_task(db, "Work", deadline=NEXT, estimate_minutes=120)
    apply(service(db), service(db).preview(plan(step_minutes={task.id: 60})))
    record(db, task, MORNING + timedelta(hours=1), 60)
    draft = service(db, now=NOON + timedelta(hours=6)).preview(plan(NEXT))
    assert placed(draft) == {"Work": ("add", 540, 600)} and draft["ranked"][0]["blocked_elsewhere_minutes"] == 0


def test_a_locked_block_that_passed_today_does_not_cover_today(db: Database) -> None:
    task = create_task(db, "Work", deadline=DAY, estimate_minutes=120)
    plans = service(db)
    apply(plans, plans.preview(plan(step_minutes={task.id: 60})))
    block = plans.blocks(DAY)["blocks"][0]
    plans.edit_block(block["placement_id"], block["revision"], locked=True)
    record(db, task, MORNING + timedelta(hours=1), 60)
    draft = service(db, now=NOON + timedelta(hours=2)).preview(plan())
    [left] = draft["not_fitting"]
    assert (left["minutes"], left["placed_minutes"]) == (60, 0) and draft["required_minutes"] == 60
    assert "has passed. Unlock it" in left["reason"]
    assert "Its fixed time this day has passed" in draft["ranked"][0]["reasons"]


def test_a_tasks_own_block_is_not_free_for_its_latest_start(db: Database) -> None:
    create_task(db, "Big", deadline=NEXT, estimate_minutes=720)
    other = create_task(db, "Other", deadline=NEXT, estimate_minutes=30)
    plans = service(db)
    apply(plans, plans.preview(plan(NEXT, task_ids=[task.id for task in list_tasks(db) if task.id != other.id])))
    draft = plans.preview(plan(end_minute=600))
    big, small = draft["ranked"]
    assert (big["title"], big["start_status"], big["required"], draft["shortfall_minutes"]) == ("Big", "cannot_fit", True, 180)
    assert (small["latest_start"], small["start_status"]) == (NEXT, "start_by")  # Big's exclusion is its own.
    assert plans.preview(plan())["ranked"][0]["latest_start"] == DAY


def test_the_cut_off_is_part_of_the_plan(db: Database) -> None:
    create_task(db, "Work", deadline=NEXT, estimate_minutes=60)
    noon = service(db, now=NOON + timedelta(minutes=1))
    draft = noon.preview(plan(NEXT))
    assert (draft["plan"]["cutoff_day"], draft["plan"]["cutoff_minute"]) == (DAY, 725)
    assert noon.preview(plan(cutoff_minute=600))["plan"]["cutoff_minute"] == 600
    with pytest.raises(InvalidInput) as refused:
        noon.preview(plan(cutoff_minute=730))
    assert not isinstance(refused.value, DayPlanConflict)
    saved = dump(db)
    for later in (NOON + timedelta(hours=16), NOON + timedelta(days=1, hours=2)):  # 04:00 and 14:00 the next day.
        with pytest.raises(DayPlanConflict):
            apply(service(db, now=later), draft)
    assert dump(db) == saved
    assert len(apply(service(db, now=NOON + timedelta(hours=2)), draft)["changed"]) == 1


def test_a_step_beyond_covered_work_is_never_dropped_silently(db: Database) -> None:
    task = create_task(db, "Work", deadline="2026-03-20", estimate_minutes=60)
    plans = service(db)
    apply(plans, plans.preview(plan(NEXT)))
    assert placed(plans.preview(plan(step_minutes={task.id: 30}))) == {"Work": ("add", 540, 570)}
    draft = service(db, busy={DAY: [(0, 1440)]}).preview(plan(step_minutes={task.id: 30}))
    assert [(left["minutes"], left["placed_minutes"]) for left in draft["not_fitting"]] == [(0, 0)]


@pytest.mark.parametrize("seed", range(25))
def test_every_remaining_minute_is_accounted_for(db: Database, seed: int) -> None:
    """Expected values come from the inputs below, not from anything dayplan works out."""
    rng, days = random.Random(seed), [f"2026-03-0{number}" for number in range(3, 8)]
    day, cutoff = rng.choice(days[1:4]), rng.choice([480, 570, 725, 900])
    now, facts = datetime(2026, 3, 4, 8, tzinfo=UTC) + timedelta(minutes=cutoff), {}
    for number in range(7):
        estimate, spent = rng.choice([30, 60, 120, 300, 720]), rng.choice([0, 0, 20])
        deadline = rng.choice([None, *days])
        task = create_task(db, f"Task {number}", deadline=deadline, estimate_minutes=estimate)
        if spent:
            record(db, task, datetime(2026, 3, 3, 17, tzinfo=UTC), spent)
        counted = 0
        for when in rng.sample(days, rng.randrange(4)):
            placement, kind = create_placement(db, task.id, when), rng.choice(["none", "block", "locked", "time"])
            begin, length = rng.randrange(480, 960, 15), rng.choice([15, 45, 90, 240])
            if kind == "time":
                set_placement_time(db, placement.id, f"{begin // 60:02d}:{begin % 60:02d}")
                length = estimate
            elif kind != "none":
                with db.write() as conn:
                    conn.execute("INSERT INTO dayplan_blocks (placement_id, start_minute, end_minute, locked) VALUES (?, ?, ?, ?)",
                                 (placement.id, begin, begin + length, int(kind == "locked")))
            ahead = {"2026-03-03": 0, DAY: max(0, min(1440, begin + length) - max(begin, cutoff))}.get(when, min(1440, begin + length) - begin)
            in_time = when == day or deadline is None or when <= deadline
            if kind in ("time", "locked") or kind == "block" and when != day:
                counted += ahead if in_time else 0
        facts[task.id] = max(0, estimate - spent - counted) if estimate > spent else 0
    draft = service(db, now=now).preview(plan(day, end_minute=rng.choice([600, 1020, 1200]) if day != DAY else 1200))
    assert draft["plan"]["cutoff_minute"] == cutoff and len(draft["ranked"]) == 7
    laid = {item["task_id"]: item["end_minute"] - item["start_minute"] for item in draft["placements"] if item["start_minute"] is not None}
    left = {item["task_id"]: item["minutes"] for item in draft["not_fitting"]}
    for task_id, uncovered in facts.items():
        assert left.get(task_id, 0) == max(0, uncovered - laid.get(task_id, 0))
        assert laid.get(task_id, 0) <= uncovered


def test_a_disputed_exam_date_is_reported(db: Database) -> None:
    need = {"title": "Midterm", "deadline": NEXT, "estimated_minutes": 60}
    disputed, plain = service(db, needs=[{**need, "deadline_disputed": True}, need]).preview(plan())["academic_needs"]
    assert disputed["deadline_disputed"] and "different date" in disputed["reason"]
    assert plain["deadline_disputed"] is False and "different date" not in plain["reason"]


def test_a_block_added_again_never_reuses_a_revision(db: Database) -> None:
    create_task(db, "Work", estimate_minutes=60)
    plans = service(db)
    apply(plans, plans.preview(plan()))
    old = plans.blocks(DAY)["blocks"][0]
    preferences(plans, protected={DAY: [[0, 1440]]})
    apply(plans, plans.preview(plan()))
    assert plans.blocks(DAY)["blocks"] == []
    with pytest.raises(DayPlanConflict):  # A cleared block cannot be edited, even at its current revision.
        plans.edit_block(old["placement_id"], old["revision"] + 1, locked=True)
    preferences(plans, protected={DAY: [[540, 720]]})
    apply(plans, plans.preview(plan()))
    new = plans.blocks(DAY)["blocks"][0]
    assert new["placement_id"] == old["placement_id"] and new["revision"] > old["revision"]
    with pytest.raises(DayPlanConflict):
        plans.edit_block(old["placement_id"], old["revision"], locked=True)


def test_apply_does_not_rescan_every_placement_for_each_change(db: Database, monkeypatch) -> None:
    from backend.domain import dayplan

    for number in range(6):
        create_task(db, f"Work {number}", estimate_minutes=30)
    plans, scans, real = service(db), [], dayplan._placements

    def counted(conn, placement_id=None):
        scans.append(placement_id)
        return real(conn, placement_id)

    draft = plans.preview(plan())
    monkeypatch.setattr(dayplan, "_placements", counted)
    receipt = apply(plans, draft)
    assert len(receipt["changed"]) == 6 and scans.count(None) == 1
    scans.clear()
    plans.reverse(str(uuid4()), receipt["operation_id"])
    assert scans.count(None) == 1


# --------------------------------------------------------------------------- weekly facts


def test_weekly_facts_split_midnight_and_keep_closed_plans(db: Database) -> None:
    known, unknown = create_task(db, "Known", estimate_minutes=45), create_task(db, "Unknown")
    for task, day in ((known, DAY), (known, NEXT), (unknown, DAY)):
        create_placement(db, task.id, day)
    record(db, known, datetime(2026, 3, 5, 7, 30, tzinfo=UTC), 60)  # 23:30 to 00:30 here.
    record(db, known, datetime(2026, 3, 9, 6, 30, tzinfo=UTC), 60)  # Sunday 23:30 PDT into the next week.
    record(db, unknown, NOON, 25, state="paused")
    plans = service(db)
    facts = plans.weekly_facts("2026-03-02")
    assert facts["recorded_by_day"] == {DAY: 30 * 60_000_000, NEXT: 30 * 60_000_000, "2026-03-08": 30 * 60_000_000}
    assert facts["recorded_by_task"] == {known.id: 90 * 60_000_000}
    assert facts["planned_estimate_minutes"] == 45 and facts["unknown_estimates"] == 1
    assert {item["title"]: item["days"] for item in facts["planned"]} == {"Known": [DAY, NEXT], "Unknown": [DAY]}
    close_week(db, DAY, preview_close(db, DAY).preview_token)
    update_task(db, known.id, estimate_minutes=500)
    assert plans.weekly_facts("2026-03-02") == {**facts, "closed": True}


def test_baselines_are_kept_once_and_compared_without_changing_a_budget(db: Database) -> None:
    task = create_task(db, "Work")
    record(db, task, NOON, 60)
    plans = service(db, now=NOON + timedelta(days=14))
    with pytest.raises(DayPlanConflict):
        plans.compare("2026-03-02", "2026-03-09")
    with pytest.raises(DayPlanConflict):  # That week is not over.
        plans.save_baseline("2026-03-16")
    first = plans.save_baseline("2026-03-02")
    plans.save_baseline("2026-03-09")
    record(db, task, NOON + timedelta(hours=2), 30)
    assert plans.save_baseline("2026-03-02") == first
    saved = dump(db)
    result = plans.compare("2026-03-02", "2026-03-09", task.project_id, 300)
    assert result["first"]["baseline"] == first
    assert result["first"]["current"]["recorded_microseconds"] == 90 * 60_000_000
    assert result["recorded_difference_microseconds"] is None  # Nothing recorded is not zero work.
    assert result["proposal"]["applied"] is False and dump(db) == saved
    with pytest.raises(InvalidInput):
        plans.weekly_facts(DAY)


# --------------------------------------------------------------------------- routes


@pytest.fixture
def api(db: Database) -> TestClient:
    app = create_app(db)
    app.state.dayplan = service(db)
    if not any(getattr(route, "path", "").startswith("/api/dayplan") for route in app.routes):
        app.include_router(routes.router)
    return TestClient(app, base_url="http://127.0.0.1:8765")


def test_routes_preview_apply_reverse(api: TestClient, db: Database) -> None:
    create_task(db, "Work", deadline=DAY, estimate_minutes=30)
    draft = api.post("/api/dayplan/preview", json={}).json()
    assert draft["day"] == DAY
    body = {"operation_id": str(uuid4()), "preview_token": draft["preview_token"], "plan": draft["plan"]}
    receipt = api.post("/api/dayplan/apply", json=body)
    assert receipt.status_code == 200 and api.post("/api/dayplan/apply", json=body).json() == receipt.json()
    block = api.get("/api/dayplan/blocks", params={"day": DAY}).json()["blocks"][0]
    edited = api.patch(f"/api/dayplan/blocks/{block['placement_id']}", json={"expected_revision": 1, "start_minute": 600, "end_minute": 660})
    assert edited.json()["start_minute"] == 600 and edited.json()["revision"] == 2

    stale = api.post("/api/dayplan/apply", json={**body, "operation_id": str(uuid4())})
    refused = api.post("/api/dayplan/reverse", json={"operation_id": str(uuid4()), "original_operation_id": body["operation_id"]})
    for response, field in ((stale, "preview_token"), (refused, "original_operation_id")):
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "dayplan_conflict" and response.json()["error"]["field"] == field
        assert response.json()["error"]["message"]


def test_route_conflicts_from_shared_planning_rules_use_the_same_code(api: TestClient, db: Database) -> None:
    close_week(db, DAY, preview_close(db, DAY).preview_token)
    response = api.post("/api/dayplan/preview", json={"day": DAY})
    assert response.status_code == 409 and response.json()["error"]["code"] == "dayplan_conflict"


@pytest.mark.parametrize("body", [
    {"day": "2026-02-30"}, {"day": DAY, "extra": 1}, {"start_minute": "540"}, {"start_minute": True}, {"end_minute": 1441},
    {"start_minute": 600, "end_minute": 600}, {"task_ids": ["x"] * 201}, {"task_ids": ["missing"]}, {"step_minutes": {"a": 0}},
    {"override_budgets": 1},
])
def test_invalid_preview_bodies_are_rejected(api: TestClient, body: dict) -> None:
    response = api.post("/api/dayplan/preview", json=body)
    assert response.status_code == 422 and response.json()["error"]["code"] == "invalid_input"


def test_preferences_route_checks_revision_and_survives_stale_entries(api: TestClient, db: Database) -> None:
    task = create_task(db, "Idea")
    saved = api.get("/api/dayplan/preferences").json()
    body = {"expected_revision": saved.pop("revision"), **saved, "parked": [task.id], "protected": {DAY: [[720, 780], [700, 720]]}}
    result = api.put("/api/dayplan/preferences", json=body)
    assert result.status_code == 200 and result.json()["protected"] == {DAY: [[700, 780]]}
    assert api.put("/api/dayplan/preferences", json=body).status_code == 409
    create_task(db, "Part", parent_id=task.id)  # The parked task is now a container.
    assert api.put("/api/dayplan/preferences", json={**body, "expected_revision": 2, "quiet_mode": True}).status_code == 200


def test_week_routes(api: TestClient) -> None:
    assert api.get("/api/dayplan/weeks/2026-03-02").json()["has_recorded_time"] is False
    assert api.post("/api/dayplan/weeks/2026-02-23/baseline").status_code == 200
    assert api.post("/api/dayplan/weeks/2026-03-02/baseline").status_code == 409
    assert api.get("/api/dayplan/compare", params={"first": "2026-02-23", "second": "2026-03-02"}).status_code == 409
    assert api.get("/api/dayplan/weeks/2026-03-04").status_code == 422
