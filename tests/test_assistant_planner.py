"""The assistant planner reads facts, gives work the first day with room, and checks the result by itself."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from uuid import uuid4

import pytest

from backend.domain.assistant_planner import (
    DEFAULT_MINUTES, GOAL_ROWS, DayFact, Draft, Facts, Item, Left, PlacementFact, Row, TaskFact, check, facts,
    items_for_missed, items_for_week, schedule,
)
from backend.domain.dayplan import DayPlanService
from backend.domain.errors import InvalidInput
from backend.domain.planning import create_placement, list_placements, set_placement_time
from backend.domain.projects import create_project
from backend.domain.tasks import create_task, set_task_completion
from backend.domain.weeks import close_week, preview_close

MON, TUE, WED, THU, FRI, SUN = (date(2026, 3, day) for day in (2, 3, 4, 5, 6, 8))
LAST_MON, LAST_TUE = date(2026, 2, 23), date(2026, 2, 24)
TODAY = WED


@pytest.fixture(autouse=True)
def _zone(monkeypatch) -> None:
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")


def read(db, *, free=480, end=SUN, **options) -> Facts:
    return facts(db, TODAY, end=end, free_minutes_on=lambda day, after: free, **options)


def item(key="a", minutes=30, deadline=None, **fields) -> Item:
    return Item(**{"key": key, "title": f"Task {key}", "minutes": minutes, "no_estimate": False, "deadline": deadline,
                   "deadline_from": None, "placement_id": None, **fields})


def days(*free: int) -> list[DayFact]:
    """Free minutes for Wednesday, Thursday and so on."""
    return [DayFact(date(2026, 3, 4 + n), minutes) for n, minutes in enumerate(free)]


def placed(draft: Draft) -> list[tuple]:
    return [(row.item.key, row.day, row.late) for row in draft.rows]


def reasons(left) -> list[tuple]:
    return [(entry.item.key, entry.reason) for entry in left]


def dayplan(db, busy=()) -> DayPlanService:
    return DayPlanService(db, lambda conn, day: list(busy), None, lambda: datetime(2026, 3, 4, 16, tzinfo=UTC))


def preferences(db, **changes) -> None:
    service = dayplan(db)
    saved = service.preferences()
    service.save_preferences(saved.pop("revision"), {**saved, **changes})


def finish(db, project_id: str) -> None:
    """Finish a project but leave its tasks open."""
    with db.write() as conn:
        conn.execute("UPDATE projects SET completed_at = '2026-03-03T10:00:00+00:00' WHERE id = ?", (project_id,))


def lock(db, placement_id: str) -> None:
    with db.write() as conn:
        conn.execute("INSERT INTO dayplan_blocks (placement_id, start_minute, end_minute, locked) VALUES (?, 540, 600, 1)",
                     (placement_id,))


def record(db, task, minutes: int, start=datetime(2026, 3, 3, 18, tzinfo=UTC)) -> None:
    """A finished countdown on the task, on Tuesday unless a start is given."""
    session, first, last = str(uuid4()), start.isoformat(), (start + timedelta(minutes=minutes)).isoformat()
    with db.write() as conn:
        conn.execute(
            "INSERT INTO timer_sessions (id, start_operation_id, task_id, task_title, project_id, project_name, duration_minutes, state, "
            "active_microseconds, started_at, checkpoint_at, finished_at, outcome) VALUES (?, ?, ?, ?, ?, 'P', ?, 'finished', ?, ?, ?, ?, 'completed')",
            (session, str(uuid4()), task.id, task.title, task.project_id, minutes, minutes * 60_000_000, first, last, last))
        conn.execute("INSERT INTO timer_intervals (id, session_id, started_at, checkpoint_at, ended_at, active_microseconds) "
                     "VALUES (?, ?, ?, ?, ?, ?)", (str(uuid4()), session, first, last, last, minutes * 60_000_000))


def close(db, week: date) -> None:
    close_week(db, week.isoformat(), preview_close(db, week.isoformat()).preview_token)


# --------------------------------------------------------------------------- facts


def test_deadline_is_inherited_from_a_parent_and_a_grandparent(db):
    top = create_task(db, "Thesis", deadline=FRI)
    middle = create_task(db, "Chapter", parent_id=top.id, deadline=SUN)
    from_top = create_task(db, "Draft", parent_id=middle.id)
    own = create_task(db, "Outline", parent_id=middle.id, deadline=THU)
    other = create_task(db, "Report", deadline=THU)
    from_parent = create_task(db, "Figures", parent_id=other.id, deadline=SUN)
    found = {task.task_id: task for task in read(db).tasks}
    assert set(found) == {from_top.id, own.id, from_parent.id}  # Parents are never planned themselves.
    assert (found[from_top.id].effective_deadline, found[from_top.id].deadline_from) == (FRI, "Thesis")
    assert (found[own.id].effective_deadline, found[own.id].deadline_from) == (THU, None)
    assert (found[from_parent.id].effective_deadline, found[from_parent.id].deadline_from) == (THU, "Report")
    assert found[from_parent.id].deadline == SUN and found[from_top.id].deadline is None


def test_done_tasks_are_excluded_and_estimates_default(db):
    done = create_task(db, "Done")
    create_placement(db, done.id, MON)
    set_task_completion(db, done.id, True)
    plain = create_task(db, "Plain")
    known = create_task(db, "Known", estimate_minutes=45)
    result = read(db, missed_from=MON)
    assert {task.task_id: (task.estimate_minutes, task.minutes) for task in result.tasks} == {
        plain.id: (None, DEFAULT_MINUTES), known.id: (45, 45)}
    assert result.missed == ()
    assert result.today == TODAY and [fact.day for fact in result.days] == [WED, THU, FRI, date(2026, 3, 7), SUN]


def test_recorded_time_is_taken_off_the_estimate(db):
    begun, nearly, unknown = (create_task(db, title, estimate_minutes=estimate)
                              for title, estimate in (("Begun", 120), ("Nearly", 60), ("Unknown", None)))
    create_task(db, "Quick", estimate_minutes=5)  # Not started: it keeps its own short estimate.
    for task, minutes in ((begun, 50), (nearly, 55), (unknown, 20)):
        record(db, task, minutes)
    create_placement(db, begun.id, THU)
    result = read(db)
    assert {task.title: task.minutes for task in result.tasks} == {"Begun": 70, "Nearly": 15, "Unknown": DEFAULT_MINUTES, "Quick": 5}
    assert result.days[1] == DayFact(THU, 410, 480)  # Planned work takes the same minutes.


def test_budget_room_is_the_budget_less_recorded_and_planned_time(db):
    project, other = create_project(db, "Biology"), create_project(db, "Chemistry")
    done = create_task(db, "Read", project_id=project.id)
    record(db, done, 20)
    record(db, done, 30, datetime(2026, 2, 24, 18, tzinfo=UTC))  # Another week.
    for title, owner, minutes, day in (("Lab", project, 50, THU), ("Missed", project, 40, MON), ("Titration", other, 60, THU)):
        create_placement(db, create_task(db, title, project_id=owner.id, estimate_minutes=minutes).id, day)
    assert read(db).budget_room == {}
    preferences(db, budgets={project.id: 100})
    next_monday = date(2026, 3, 9)
    assert read(db, end=next_monday).budget_room == {(project.id, MON): 30, (project.id, next_monday): 100}


def test_one_project_limits_tasks_and_missed_but_not_the_used_time(db):
    mine, other = create_project(db, "Biology"), create_project(db, "Chemistry")
    parent = create_task(db, "Lab", project_id=mine.id)
    leaf = create_task(db, "Write up", parent_id=parent.id)
    finished = create_task(db, "Read", project_id=mine.id)
    set_task_completion(db, finished.id, True)
    elsewhere = create_task(db, "Titration", project_id=other.id, estimate_minutes=100)
    create_placement(db, elsewhere.id, MON)
    create_placement(db, elsewhere.id, THU)
    result = read(db, project_id=mine.id, missed_from=MON)
    assert [task.task_id for task in result.tasks] == [leaf.id] and result.missed == ()
    assert (result.project_id, result.project_name) == (mine.id, "Biology")
    assert sorted(result.existing_titles) == ["Lab", "Read", "Write up"]
    assert result.days[1] == DayFact(THU, 380, 480)
    everything = read(db)
    assert everything.existing_titles == () and everything.project_name is None
    with pytest.raises(InvalidInput):
        read(db, project_id="missing")


def test_tasks_of_a_finished_project_are_left_out(db):
    over, going = create_project(db, "Biology"), create_project(db, "Chemistry")
    old = create_task(db, "Lab", project_id=over.id, deadline=FRI)
    create_placement(db, old.id, MON)
    kept = create_task(db, "Titration", project_id=going.id, deadline=FRI)
    create_placement(db, kept.id, MON)
    finish(db, over.id)
    result = read(db, missed_from=MON)
    assert [task.task_id for task in result.tasks] == [kept.id]
    assert [placement.task_id for placement in result.missed] == [kept.id]
    named = read(db, project_id=over.id, missed_from=MON)
    assert named.tasks == () and named.missed == () and named.project_name == "Biology"


def test_planned_work_uses_up_a_day_down_to_zero(db):
    for title, estimate, day in (("Long", 100, WED), ("Unknown", None, WED), ("Full", 200, THU)):
        create_placement(db, create_task(db, title, estimate_minutes=estimate).id, day)
    timed = create_placement(db, create_task(db, "Meeting", estimate_minutes=60).id, FRI)
    set_placement_time(db, timed.id, "10:00")
    done = create_task(db, "Done", estimate_minutes=60)
    create_placement(db, done.id, FRI)
    set_task_completion(db, done.id, True)
    result = read(db, free=150)
    # The caller's free time already leaves out timed work, so Friday is not reduced again.
    assert [fact.free_minutes for fact in result.days[:3]] == [20, 0, 150]
    assert [fact.open_minutes for fact in result.days[:3]] == [150, 150, 150]
    assert placed(schedule([item(minutes=30)], result.days, TODAY)) == [("a", FRI, False)]


def test_locked_work_is_taken_off_only_once(db):
    task = create_task(db, "Locked", estimate_minutes=60)
    lock(db, create_placement(db, task.id, THU).id)
    service = dayplan(db)
    result = facts(db, TODAY, end=THU, free_minutes_on=lambda day, after: service.free_minutes(day.isoformat(), after))
    assert [fact.free_minutes for fact in result.days] == [480, 420]


def test_only_the_rest_of_today_counts(db):
    service = dayplan(db)
    asked = []

    def free(day: date, after: int | None) -> int:
        asked.append((day, after))
        return service.free_minutes(day.isoformat(), after)

    result = facts(db, TODAY, end=FRI, free_minutes_on=free, now_minute=16 * 60)
    assert asked == [(WED, 960), (THU, None), (FRI, None)]
    assert [fact.free_minutes for fact in result.days] == [60, 480, 480]
    assert placed(schedule([item(minutes=480)], result.days, TODAY)) == [("a", THU, False)]


def test_days_of_a_closed_week_have_no_room(db):
    close(db, MON)
    result = read(db, end=date(2026, 3, 9))
    assert [fact.free_minutes for fact in result.days] == [0, 0, 0, 0, 0, 480]


def test_reading_facts_changes_nothing(db):
    create_placement(db, create_task(db, "Essay", deadline=FRI).id, MON)
    with db.read() as conn:
        before = list(conn.iterdump())
    read(db, missed_from=MON)
    with db.read() as conn:
        assert list(conn.iterdump()) == before


# --------------------------------------------------------------------------- goal A: the week


def test_week_takes_due_and_overdue_work_without_a_coming_day(db):
    due = create_task(db, "Due", deadline=SUN)
    overdue = create_task(db, "Overdue", deadline=MON)
    slipped = create_task(db, "Slipped", deadline=FRI)
    create_placement(db, slipped.id, MON)
    planned = create_task(db, "Planned", deadline=FRI)
    create_placement(db, planned.id, WED)
    create_task(db, "Next week", deadline=date(2026, 3, 9))
    create_task(db, "No deadline")
    found = items_for_week(read(db))
    assert {entry.key for entry in found} == {due.id, overdue.id, slipped.id}
    assert all(entry.placement_id is None and entry.no_estimate and not entry.suggested for entry in found)


def test_parked_and_snoozed_tasks_are_never_items(db):
    parked = create_task(db, "Parked", deadline=FRI)
    snoozed = create_task(db, "Snoozed", deadline=FRI)
    awake = create_task(db, "Awake", deadline=FRI)
    for task in (parked, snoozed, awake):
        create_placement(db, task.id, MON)
    preferences(db, parked=[parked.id], snoozed={snoozed.id: THU.isoformat(), awake.id: WED.isoformat()})
    result = read(db, missed_from=MON)
    assert {task.title: task.parked for task in result.tasks} == {"Parked": True, "Snoozed": True, "Awake": False}
    assert [entry.key for entry in items_for_week(result)] == [awake.id]
    items, left = items_for_missed(result)
    assert [entry.key for entry in items] == [awake.id] and left == []
    assert set(result.set_aside) == set(read(db).set_aside) == {"Parked", "Snoozed"}


def test_only_set_aside_work_that_would_be_planned_is_named(db):
    later, planned, missed = (create_task(db, title, deadline=deadline) for title, deadline in (
        ("Later", date(2026, 3, 20)), ("Planned", FRI), ("Missed", None)))
    create_placement(db, planned.id, THU)
    create_placement(db, missed.id, MON)
    preferences(db, parked=[later.id, planned.id, missed.id])
    assert read(db).set_aside == () and read(db, missed_from=MON).set_aside == ("Missed",)


# --------------------------------------------------------------------------- goal B: missed days


def test_missed_finds_monday_when_the_task_is_also_planned_on_friday(db):
    task = create_task(db, "Essay")
    monday = create_placement(db, task.id, MON)
    create_placement(db, task.id, FRI)
    create_placement(db, create_task(db, "Today").id, WED)
    create_placement(db, create_task(db, "Too old").id, date(2026, 3, 1))
    result = read(db, missed_from=MON)
    [missed] = result.missed
    assert (missed.placement_id, missed.day, missed.week_open, missed.revision) == (monday.id, MON, True, monday.revision)
    assert read(db).missed == ()
    items, [left] = items_for_missed(result)
    assert items == [] and (left.item.key, left.reason) == (task.id, "already_planned")
    assert left.item.taken == {FRI}  # Not Monday, which is the day that was missed.


@pytest.mark.parametrize("later", [WED, FRI])
def test_a_missed_task_with_a_coming_day_is_named_once_and_not_moved(db, later):
    task = create_task(db, "Essay")
    for day in (MON, TUE, later):
        create_placement(db, task.id, day)
    items, left = items_for_missed(read(db, missed_from=MON))
    assert items == [] and reasons(left) == [(task.id, "already_planned")]


def test_missed_day_of_a_closed_week_cannot_be_moved(db):
    task = create_task(db, "Reading")
    old = create_placement(db, task.id, LAST_TUE)
    gone = create_task(db, "Finished later")
    create_placement(db, gone.id, LAST_TUE)
    close(db, LAST_MON)
    set_task_completion(db, gone.id, True)
    result = read(db, missed_from=LAST_MON)
    [missed] = result.missed
    assert (missed.placement_id, missed.task_id, missed.day) == (old.id, task.id, LAST_TUE)
    assert missed.week_open is False and missed.revision == 0
    [found], left = items_for_missed(result)
    assert found.placement_id is None and left == []


@pytest.mark.parametrize("later, still_missed", [(WED, False), (FRI, False), (TUE, True), (None, True)])
def test_missed_day_of_a_closed_week_is_ignored_once_carried_over(db, later, still_missed):
    task = create_task(db, "Reading")
    old = create_placement(db, task.id, LAST_TUE)
    close(db, LAST_MON)
    if later:
        create_placement(db, task.id, later)
    result = read(db, missed_from=LAST_MON)
    assert (old.id in {placement.placement_id for placement in result.missed}) is still_missed
    items, _ = items_for_missed(result)
    assert [entry.key for entry in items] == ([task.id] if still_missed else [])


def test_timed_missed_days_are_left_in_open_and_closed_weeks(db):
    closed, current = create_task(db, "Seminar"), create_task(db, "Meeting")
    set_placement_time(db, create_placement(db, closed.id, LAST_TUE).id, "09:30")
    set_placement_time(db, create_placement(db, current.id, MON).id, "14:00")
    close(db, LAST_MON)
    items, left = items_for_missed(read(db, missed_from=LAST_MON))
    assert items == []
    assert sorted(reasons(left)) == sorted([(closed.id, "fixed_time"), (current.id, "fixed_time")])


def test_a_locked_missed_day_is_left(db):
    task = create_task(db, "Lab")
    monday = create_placement(db, task.id, MON)
    lock(db, monday.id)
    tuesday = create_placement(db, task.id, TUE)
    result = read(db, missed_from=MON)
    assert {p.placement_id: p.locked for p in result.missed} == {monday.id: True, tuesday.id: False}
    [found], left = items_for_missed(result)
    assert found.placement_id == tuesday.id and reasons(left) == [(task.id, "fixed_time")]


def test_two_missed_days_give_one_item(db):
    task = create_task(db, "Problem set")
    monday = create_placement(db, task.id, MON)
    tuesday = create_placement(db, task.id, TUE)
    [found], [extra] = items_for_missed(read(db, missed_from=MON))
    assert found.placement_id == monday.id
    assert extra.reason == "second_missed_day" and extra.item.placement_id == tuesday.id


def test_a_movable_missed_day_is_chosen_before_a_closed_one(db):
    task = create_task(db, "Problem set")
    create_placement(db, task.id, LAST_TUE)
    close(db, LAST_MON)
    tuesday = create_placement(db, task.id, TUE)
    [found], [extra] = items_for_missed(read(db, missed_from=LAST_MON))
    assert found.placement_id == tuesday.id
    assert extra.reason == "second_missed_day" and extra.item.placement_id is None


# --------------------------------------------------------------------------- scheduling


def test_overdue_work_goes_on_the_first_day_with_room_and_is_late():
    assert placed(schedule([item(deadline=MON)], days(10, 60), TODAY)) == [("a", THU, True)]


def test_overdue_is_only_a_deadline_before_today():
    draft = schedule([item("past", 60, TUE), item("today", 60, WED), item("none", 60)], days(0, 480), TODAY)
    assert [(row.item.key, row.late, row.overdue) for row in draft.rows] == [
        ("past", True, True), ("today", True, False), ("none", False, False)]


def test_work_is_placed_by_its_deadline_when_there_is_room():
    draft = schedule([item("b", 60, FRI), item("a", 60, THU)], days(20, 60, 60, 480), TODAY)
    assert placed(draft) == [("a", THU, False), ("b", FRI, False)]  # The day of the deadline still counts.


def test_no_room_before_the_deadline_means_late():
    assert placed(schedule([item(minutes=60, deadline=THU)], days(0, 30, 90), TODAY)) == [("a", FRI, True)]


def test_past_days_are_never_used_and_no_room_is_reported():
    assert placed(schedule([item()], [DayFact(TUE, 480), DayFact(WED, 30)], TODAY)) == [("a", WED, False)]
    draft = schedule([item("a"), item("b")], days(45, 0), TODAY)
    assert placed(draft) == [("a", WED, False)] and reasons(draft.left) == [("b", "did_not_fit")]
    for nothing in ([], days(0, 0)):
        assert reasons(schedule([item()], nothing, TODAY).left) == [("a", "did_not_fit")]


def test_work_longer_than_every_day_is_left():
    draft = schedule([item("a", 300), item("b", 240)], days(120, 240), TODAY)
    assert reasons(draft.left) == [("a", "longer_than_a_day")] and placed(draft) == [("b", THU, False)]


def test_work_that_only_existing_plans_keep_out_did_not_fit(db):
    assert DayFact(WED, 30).open_minutes == 30 and DayFact(WED, 30, 480).open_minutes == 480
    free = [DayFact(day, 30, 480) for day in (WED, THU, FRI)]
    assert reasons(schedule([item(minutes=60)], free, TODAY).left) == [("a", "did_not_fit")]
    assert reasons(schedule([item(minutes=481)], free, TODAY).left) == [("a", "longer_than_a_day")]
    for day in (WED, THU, FRI):
        create_placement(db, create_task(db, f"Planned {day}", estimate_minutes=60).id, day)
    result = read(db, free=90, end=FRI)
    assert result.days == tuple(DayFact(day, 30, 90) for day in (WED, THU, FRI))
    assert reasons(schedule([item(minutes=60)], result.days, TODAY).left) == [("a", "did_not_fit")]


def test_at_most_twenty_rows():
    draft = schedule([item(f"{n:02}") for n in range(23)], days(*[480] * 5), TODAY)
    assert len(draft.rows) == GOAL_ROWS == 20
    assert reasons(draft.left) == [(key, "over_limit") for key in ("20", "21", "22")]


def test_work_without_room_did_not_fit_even_when_the_rows_are_used_up():
    items = [item(f"{n:02}", 10) for n in range(GOAL_ROWS)] + [item("long", 60), item("short", 10)]
    assert reasons(schedule(items, days(215, 30), TODAY).left) == [("long", "did_not_fit"), ("short", "over_limit")]
    kept = schedule([item(f"{n:02}", 10) for n in range(GOAL_ROWS + 2)], days(480), TODAY, keep_order=True)
    assert reasons(kept.left) == [("20", "over_limit"), ("21", "over_limit")]


def test_order_is_by_deadline_then_title_unless_kept():
    items = [item("none"), item("z", deadline=FRI, title="Zoology"), item("a", deadline=FRI, title="algebra"),
             item("first", deadline=THU)]
    assert [row.item.key for row in schedule(items, days(480), TODAY).rows] == ["first", "a", "z", "none"]
    kept = schedule(items, days(480), TODAY, keep_order=True)
    assert [row.item.key for row in kept.rows] == ["none", "z", "a", "first"]


def test_kept_order_never_goes_back_to_an_earlier_day():
    items = [item("long", 120), item("short", 30), item("medium", 60), item("last", 30)]
    free = days(60, 150, 90)
    kept = schedule(items, free, TODAY, keep_order=True)
    assert placed(kept) == [("long", THU, False), ("short", THU, False), ("medium", FRI, False), ("last", FRI, False)]
    assert placed(schedule(items, free, TODAY))[0] == ("last", WED, False)  # Otherwise the first day with room is used.
    draft = schedule([item("long", 120), item("short", 30)], days(60, 120), TODAY, keep_order=True)
    assert placed(draft) == [("long", THU, False)] and reasons(draft.left) == [("short", "did_not_fit")]


def test_kept_order_goes_on_after_a_step_longer_than_any_day():
    items = [item("1", 30), item("2", 90), item("3", 10), item("4", 10)]
    draft = schedule(items, days(60, 40), TODAY, keep_order=True)
    assert placed(draft) == [("1", WED, False), ("3", WED, False), ("4", WED, False)]
    assert reasons(draft.left) == [("2", "longer_than_a_day")]


def test_kept_order_leaves_every_step_after_one_without_room():
    items = [item("1", 30), item("2", 50), item("3", 10), item("4", 10)]
    draft = schedule(items, days(60) + [DayFact(THU, 40)], TODAY, keep_order=True)
    assert placed(draft) == [("1", WED, False)]
    assert reasons(draft.left) == [("2", "did_not_fit"), ("3", "did_not_fit"), ("4", "did_not_fit")]
    assert [row.item.key for row in schedule(items, days(60), TODAY).rows] == ["1", "3", "4"]


def test_a_day_the_task_is_already_planned_on_is_skipped():
    draft = schedule([item("a", taken=frozenset({WED, THU})), item("b")], days(480, 480, 480), TODAY)
    assert placed(draft) == [("a", FRI, False), ("b", WED, False)]


def test_a_repeated_key_is_placed_once():
    draft = schedule([item(), item()], days(480), TODAY)
    assert len(draft.rows) == 1 and draft.left == ()


# --------------------------------------------------------------------------- checking


def task_fact(key: str, minutes=30, deadline=None, placements=()) -> TaskFact:
    return TaskFact(task_id=key, title=f"Task {key}", project_id="p", project_name="Biology", revision=1, deadline=deadline,
                    effective_deadline=deadline, deadline_from=None, estimate_minutes=minutes, minutes=minutes,
                    placements=tuple(placements), parked=False)


TASKS = (task_fact("a", placements=[PlacementFact("day-1", "a", MON, None, 1, True)]), task_fact("b", deadline=WED),
         task_fact("c", 40), task_fact("d", 40))
FACTS = Facts(today=TODAY, days=tuple(days(60, 700)), tasks=TASKS, missed=(), project_id="p", project_name="Biology",
              existing_titles=("Read chapter 1",))
NEW = item("new:1", title="Read chapter 2", suggested=True)


def problems(*rows: Row) -> list[str]:
    return check(Draft(rows, ()), FACTS, TODAY, known_ids=frozenset({"a", "b", "c", "d", "day-1"}))


def test_a_sound_draft_has_no_problems():
    assert problems(Row(item("a", placement_id="day-1"), WED, False), Row(item("b", deadline=WED), THU, True),
                    Row(NEW, THU, False)) == []
    assert problems() == []


@pytest.mark.parametrize("rows, words", [
    ([Row(item(), TUE, False)], "in the past"),
    ([Row(item("c", 40), WED, False), Row(item("d", 40), WED, False)], "60 free minutes, but the plan adds 80"),
    ([Row(item(), FRI, False)], "outside the days"),
    ([Row(item(taken=frozenset({THU})), THU, False)], "already planned on 2026-03-05"),
    ([Row(item("stranger"), WED, False)], "not one of the saved tasks"),
    ([Row(item(placement_id="stranger"), WED, False)], "not one of the saved ones"),
    ([Row(item(), WED, False), Row(item(), THU, False)], "in the plan 2 times"),
    ([Row(item("b", deadline=WED), THU, False)], "not marked late"),
    ([Row(item(minutes=1), THU, False)], "takes 30 minutes, but the plan counts 1"),
    ([Row(item("b"), THU, True)], "is due 2026-03-04, but the plan says no deadline"),
    ([Row(item(deadline=FRI), THU, False)], "has no deadline, but the plan says 2026-03-06"),
    ([Row(item("c", 40, placement_id="day-1"), THU, False)], "belongs to another task"),
    ([Row(replace(NEW, title="read  CHAPTER 1"), THU, False)], "already a task in this project"),
    ([Row(NEW, THU, False), Row(replace(NEW, key="new:2", title="Read Chapter 2 "), THU, False)], "suggested more than once"),
    ([Row(replace(NEW, title="  "), THU, False)], "1 to 200 characters"),
    ([Row(replace(NEW, title="\u200b \ufeff"), THU, False)], "1 to 200 characters"),
    ([Row(replace(NEW, title="Read\nchapter 2"), THU, False)], "one line"),
    ([Row(replace(NEW, title="Read\u2028chapter 2"), THU, False)], "one line"),
    ([Row(replace(NEW, title="Read \x07chapter 2"), THU, False)], "one line"),
    ([Row(replace(NEW, title="Read\u202egnp.exe sources"), THU, False)], "one line"),
    ([Row(replace(NEW, title="Read\u200bchapter 2"), THU, False)], "one line"),
    ([Row(replace(NEW, title="sur\ud800rogate"), THU, False)], "one line"),
    ([Row(replace(NEW, title="x" * 201), THU, False)], "1 to 200 characters"),
    ([Row(replace(NEW, key=f"new:{n}", title=f"Step {n}"), THU, False) for n in range(21)], "has 21 changes"),
])
def test_each_broken_draft_gets_one_sentence(rows, words):
    [sentence] = problems(*rows)
    assert words in sentence and sentence.endswith(".")


def test_joiners_in_ordinary_spelling_and_emoji_are_allowed():
    for title in ("Call \U0001f469\u200d\U0001f4bb about the site", "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645"):
        draft = Draft((Row(replace(NEW, title=title), THU, False),), ())
        assert check(draft, FACTS, TODAY, known_ids=frozenset()) == []


def test_suggested_titles_are_compared_in_one_unicode_form():
    known = replace(FACTS, existing_titles=("Caf\u00e9 notes",))
    for title, wrong in (("CAFE\u0301  notes", True), ("Cafe notes", False), ("Caf\u00e9notes", False)):
        draft = Draft((Row(replace(NEW, title=title), THU, False),), ())
        found = check(draft, known, TODAY, known_ids=frozenset())
        assert ["already a task" in sentence for sentence in found] == ([True] if wrong else [])


def test_the_check_uses_saved_facts_and_not_the_draft(db):
    task = create_task(db, "A", deadline=WED, estimate_minutes=600)
    other = create_task(db, "B")
    planned = create_placement(db, task.id, THU)
    foreign = create_placement(db, other.id, FRI)
    known = frozenset({task.id, other.id, planned.id, foreign.id})
    wrong = Item(task.id, "A", 1, False, None, None, foreign.id)

    def found(entry: Item, day: date, late: bool, free: int) -> str:
        draft = Draft((Row(entry, day, late),), ())
        return "\n".join(check(draft, read(db, free=free), TODAY, known_ids=known))

    sentences = found(wrong, THU, False, 1300)
    for words in ("takes 600 minutes", "is due 2026-03-04", "already planned on 2026-03-05", "belongs to another task",
                  "not marked late"):
        assert words in sentences
    assert "480 free minutes, but the plan adds 600" in found(wrong, WED, False, 480)  # The real minutes count.
    moved = replace(wrong, minutes=600, deadline=WED, placement_id=planned.id)
    assert found(moved, FRI, True, 1300) == ""


def test_a_missed_day_of_a_closed_week_belongs_to_its_task(db):
    task = create_task(db, "Reading")
    old = create_placement(db, task.id, LAST_TUE)
    close(db, LAST_MON)
    result = read(db, missed_from=LAST_MON)
    draft = Draft((Row(item(task.id, placement_id=old.id), THU, False),), ())
    assert check(draft, result, TODAY, known_ids=frozenset({task.id, old.id})) == []


def test_a_real_schedule_passes_the_check(db):
    for n in range(24):
        create_task(db, f"Task {n:02}", deadline=date(2026, 3, 1 + n % 8), estimate_minutes=40 + n * 5)
    result = read(db, free=200)
    draft = schedule(items_for_week(result), result.days, TODAY)
    assert draft.rows and draft.left and any(row.late for row in draft.rows)
    known = frozenset(task.task_id for task in result.tasks)
    assert check(draft, result, TODAY, known_ids=known) == []
    assert list_placements(db) == []


# --------------------------------------------------------------------------- DayPlanService.free_minutes


def test_free_minutes_of_an_empty_day_and_of_a_day_with_fixed_time(db):
    service = dayplan(db)
    assert service.free_minutes(THU.isoformat()) == 480
    flexible = create_task(db, "Flexible", estimate_minutes=60)
    create_placement(db, flexible.id, THU)
    assert service.free_minutes(THU.isoformat()) == 480  # Only fixed time counts here.
    meeting = create_placement(db, create_task(db, "Meeting", estimate_minutes=90).id, THU)
    set_placement_time(db, meeting.id, "10:00")
    assert service.free_minutes(THU.isoformat()) == 390 and service.free_minutes(FRI.isoformat()) == 480


def test_free_minutes_counts_overlapping_busy_and_protected_time_once(db):
    preferences(db, protected={THU.isoformat(): [[720, 780]]})
    # 8:00-10:00 is half outside the window; 12:30-13:30 overlaps the protected hour; the last span is empty.
    service = dayplan(db, busy=[(480, 600), (750, 810), (900, 900)])
    assert service.free_minutes(THU.isoformat()) == 480 - 60 - 90
    assert service.free_minutes(FRI.isoformat()) == 480 - 60 - 60


def test_free_minutes_after_a_minute_leaves_out_what_is_before_it(db):
    service = dayplan(db, busy=[(600, 660), (930, 990)])
    day = WED.isoformat()
    assert service.free_minutes(day) == service.free_minutes(day, 0) == service.free_minutes(day, 540) == 360
    assert service.free_minutes(day, 630) == 300  # Inside busy time.
    assert service.free_minutes(day, 960) == 30
    assert service.free_minutes(day, 1020) == service.free_minutes(day, 1300) == 0


def test_free_minutes_matches_the_day_plan_for_a_coming_day(db):
    meeting = create_placement(db, create_task(db, "Meeting", estimate_minutes=90).id, THU)
    set_placement_time(db, meeting.id, "10:00")
    preferences(db, protected={THU.isoformat(): [[720, 780]]})
    service = dayplan(db, busy=[(480, 600)])
    assert service.free_minutes(THU.isoformat()) == service.preview({"day": THU.isoformat()})["capacity_minutes"]


def test_spread_shares_the_work_between_the_days_before_each_deadline():
    items = [item(letter, 60, deadline=FRI) for letter in "abcd"]
    plan = schedule(items, days(480, 480, 480), TODAY, spread=True)
    assert [(row.item.key, row.day) for row in plan.rows] == [("a", WED), ("b", THU), ("c", FRI), ("d", WED)]
    assert not any(row.late for row in plan.rows)


def test_spread_counts_work_already_planned_and_keeps_to_the_deadline():
    busy = [DayFact(WED, 60, 480), DayFact(THU, 480, 480), DayFact(FRI, 480, 480)]
    assert [row.day for row in schedule([item("a", 60, deadline=WED)], busy, TODAY, spread=True).rows] == [WED]
    assert [row.day for row in schedule([item("a", 60, deadline=FRI)], busy, TODAY, spread=True).rows] == [THU]
    late = schedule([item("a", 120, deadline=WED)], busy, TODAY, spread=True).rows[0]
    assert (late.day, late.late) == (THU, True)  # No room in time: the first day with room, marked.


def test_without_spread_the_first_day_with_room_is_taken():
    plan = schedule([item(letter, 60, deadline=FRI) for letter in "abc"], days(480, 480, 480), TODAY)
    assert {row.day for row in plan.rows} == {WED}


def test_spread_gives_way_when_it_would_cost_a_deadline():
    # Shared: the short task takes Thursday's room and the long one no longer fits by Thursday.
    items = [item("short", 60, deadline=THU), item("long", 440, deadline=THU)]
    free = [DayFact(WED, 480), DayFact(THU, 480), DayFact(FRI, 480)]
    plan = schedule(items, free, TODAY, spread=True)
    assert not any(row.late for row in plan.rows) and not plan.left


def test_spread_avoids_a_day_the_item_would_more_than_half_fill():
    # Today has half an hour left; tomorrow is free.
    free = [DayFact(WED, 30, 480), DayFact(THU, 480, 480)]
    assert [row.day for row in schedule([item("a", 30, deadline=FRI)], free, TODAY, spread=True).rows] == [THU]


def test_spread_does_not_fill_one_very_free_day():
    free = [DayFact(date(2026, 3, 4 + n), minutes) for n, minutes in enumerate((120, 120, 120, 600, 120, 120, 120))]
    plan = schedule([item(letter, 90, deadline=date(2026, 3, 10)) for letter in "abcde"], free, TODAY, spread=True)
    assert len({row.day for row in plan.rows}) == 5


def test_spread_starts_early_when_the_days_are_alike():
    free = [DayFact(date(2026, 3, 4 + n), minutes) for n, minutes in enumerate((450, 450, 450, 480))]
    assert [row.day for row in schedule([item("a", 60, deadline=date(2026, 3, 7))], free, TODAY, spread=True).rows] == [WED]


@pytest.mark.parametrize("tasks, free", [
    ((("a", 120, 3), ("b", 120, 1), ("c", 240, 1)), (120, 240, 60, 0, 180)),
    ((("a", 120, 2), ("b", 180, 1), ("c", 240, 1)), (180, 240)),
    ((("a", 240, 4), ("b", 180, 4), ("c", 30, 2)), (180, 240)),
])
def test_spread_never_leaves_out_what_the_first_day_plan_places(tasks, free):
    items = [item(key, minutes, deadline=date(2026, 3, 4 + due)) for key, minutes, due in tasks]
    facts = [DayFact(date(2026, 3, 4 + n), minutes) for n, minutes in enumerate(free)]
    shared, packed = schedule(items, facts, TODAY, spread=True), schedule(items, facts, TODAY)
    out = lambda draft: {left.item.key for left in draft.left}  # noqa: E731
    assert out(shared) <= out(packed) and len(shared.left) <= len(packed.left)


def test_spread_never_has_more_late_rows_than_the_first_day_plan():
    tasks = (("a", 120, 1), ("b", 30, 4), ("c", 240, -1), ("d", 240, 1), ("e", 180, 1))
    items = [item(key, minutes, deadline=date(2026, 3, 4 + due)) for key, minutes, due in tasks]
    facts = [DayFact(date(2026, 3, 4 + n), minutes) for n, minutes in enumerate((480, 180, 120, 180))]
    late = lambda draft: sum(row.late for row in draft.rows)  # noqa: E731
    assert late(schedule(items, facts, TODAY, spread=True)) <= late(schedule(items, facts, TODAY))
