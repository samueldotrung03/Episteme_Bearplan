"""Lists sent by ChatGPT and Claude: nothing is saved before Add, and Undo takes all of it back."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
import sqlite3
from uuid import uuid4

import pytest

from backend.domain.ai_proposals import (
    ProposalConflict, ProposalNotFound, add, dismiss, list_undoable, list_waiting, submit, undo,
)
from backend.domain.errors import InvalidInput
from backend.domain.planning import create_placement, list_placements
from backend.domain.projects import create_project, list_projects, rename_project
from backend.domain.tasks import create_task, list_tasks, set_task_completion, update_task
from backend.domain.weeks import close_week, preview_close
from backend.storage.db import Database
from backend.storage.migrations import Migration, MigrationError, current_version, load_migrations, migrate

TODAY = date(2026, 12, 23)
TASKS = [{"title": "Review chapters", "deadline": "2026-12-25", "estimate_minutes": 60, "notes": "1 to 4"},
         {"title": "Practice exam", "deadline": "2026-12-25", "planned_date": "2026-12-24"}]


def op():
    return str(uuid4())


def send(db, project="Biology Final", tasks=TASKS, **kwargs):
    return submit(db, kwargs.pop("client", "claude-ai"), project, tasks, today=TODAY, **kwargs)[0]


def press_add(db, proposal, selected=None, **kwargs):
    chosen = list(range(len(proposal.tasks))) if selected is None else selected
    return add(db, proposal.id, kwargs.pop("operation_id", op()), chosen, today=kwargs.pop("today", TODAY), **kwargs)


def saved(db):
    return ([p.model_dump() for p in list_projects(db)], [t.model_dump() for t in list_tasks(db)], list_placements(db))


def test_submit_saves_no_project_or_task(db):
    before = saved(db)
    proposal, repeated = submit(db, "claude-ai", " Biology Final ", TASKS, today=TODAY)
    assert not repeated and proposal.status == "waiting" and proposal.client == "Claude"
    assert proposal.project_name == "Biology Final" and proposal.project_matches == []
    assert [task.title for task in proposal.tasks] == ["Review chapters", "Practice exam"]
    assert saved(db) == before and list_waiting(db) == [proposal]


@pytest.mark.parametrize("name,label", [
    ("Sophia", "ChatGPT"), ("claude-code", "Claude Code"), ("codex-mcp-client", "Codex"),
    ("claude-ai", "Claude"), ("local-agent-mode-bearplans", "Claude"), ("local-agent-mode-other", "An AI app"),
    ("Your bank", "An AI app"), ("", "An AI app"), (None, "An AI app"), ("x" * 500, "An AI app"),
])
def test_only_known_apps_are_named(db, name, label):
    assert send(db, client=name).client == label


def test_repeat_while_waiting_returns_same_id(db):
    first = send(db)
    second, repeated = submit(db, "claude-ai", "Biology Final", TASKS, today=TODAY)
    assert repeated and second.id == first.id and len(list_waiting(db)) == 1


def test_repeat_after_add(db):
    first = send(db)
    added = press_add(db, first).proposal
    again, repeated = submit(db, "claude-ai", "Biology Final", TASKS, today=TODAY, now=_later(added.decided_at, 9))
    assert repeated and again.id == first.id and again.status == "added"
    later, repeated = submit(db, "claude-ai", "Biology Final", TASKS, today=TODAY, now=_later(added.decided_at, 11))
    assert not repeated and later.id != first.id


def _later(moment, minutes):
    return (moment + timedelta(minutes=minutes)).isoformat(timespec="microseconds").replace("+00:00", "Z")


@pytest.mark.parametrize("change,field", [
    ({"deadline": "2026-12-22"}, "tasks[1].deadline"), ({"title": "  "}, "tasks[1].title"),
    ({"title": "x" * 201}, "tasks[1].title"), ({"estimate_minutes": 0}, "tasks[1].estimate_minutes"),
    ({"planned_date": "Friday"}, "tasks[1].planned_date"), ({"owner": "me"}, "tasks[1].owner"),
])
def test_bad_task_refuses_whole_list_and_names_it(db, change, field):
    with pytest.raises(InvalidInput, match="Task 2") as caught:
        send(db, tasks=[TASKS[0], {**TASKS[1], **change}])
    assert caught.value.field == field and list_waiting(db) == []


def test_limits(db):
    for tasks in ([], [{"title": "Same"}] * 51, "text", [3]):
        with pytest.raises(InvalidInput):
            send(db, tasks=tasks)
    with pytest.raises(InvalidInput):
        send(db, project="x" * 101)
    for number in range(20):
        send(db, tasks=[{"title": f"Task {number}"}])
    with pytest.raises(InvalidInput, match="20 lists"):
        send(db)
    assert len(list_waiting(db)) == 20


def test_add_selected_only(db):
    result = press_add(db, send(db), [1])
    assert result.project.name == "Biology Final" and result.proposal.status == "added"
    [task] = list_tasks(db)
    assert (task.title, task.project_id, str(task.deadline)) == ("Practice exam", result.project.id, "2026-12-25")
    assert [str(p.planned_date) for p in list_placements(db)] == ["2026-12-24"]
    assert list_waiting(db) == []


@pytest.mark.parametrize("selected", [[], [0, 0], [2], [-1], [True], "0"])
def test_bad_selection_is_refused(db, selected):
    proposal = send(db)
    with pytest.raises(InvalidInput):
        press_add(db, proposal, selected)
    assert list_tasks(db) == [] and len(list_waiting(db)) == 1


def test_add_matches_project_ignoring_case(db):
    project = create_project(db, "BIOLOGY final")
    proposal = send(db)
    assert [match.id for match in proposal.project_matches] == [project.id]
    assert press_add(db, proposal).project.id == project.id


def test_project_created_while_waiting_is_reused(db):
    proposal = send(db)
    project = create_project(db, "Biology Final")
    assert press_add(db, proposal).project.id == project.id


def test_renamed_project_creates_new_one(db):
    project = create_project(db, "Biology Final")
    proposal = send(db)
    rename_project(db, project.id, "Old biology")
    assert press_add(db, proposal).project.id != project.id


def test_two_matches_need_project_id(db):
    first, second = create_project(db, "Biology Final"), create_project(db, "biology final")
    other = create_project(db, "Other")
    proposal = send(db)
    for choice in (None, other.id):
        with pytest.raises(InvalidInput) as caught:
            press_add(db, proposal, project_id=choice)
        assert caught.value.field == "project_id"
    assert press_add(db, proposal, project_id=second.id).project.id == second.id and first.id != second.id


def test_no_name_uses_default_project(db):
    assert press_add(db, send(db, project=None)).project.is_default


def test_deadline_passed_while_waiting_refuses_add_and_keeps_list_waiting(db):
    proposal = send(db, tasks=[{"title": "Late", "deadline": "2026-12-23"}, {"title": "Fine"}])
    before = saved(db)
    with pytest.raises(InvalidInput, match="Task 1"):
        press_add(db, proposal, today=date(2026, 12, 24))
    assert saved(db) == before and len(list_waiting(db)) == 1
    assert len(press_add(db, proposal, [1], today=date(2026, 12, 24)).tasks) == 1


def test_failure_on_last_task_leaves_nothing(db):
    proposal = send(db)
    review = preview_close(db, "2026-12-21")
    close_week(db, "2026-12-21", review.preview_token)
    before = saved(db)
    with pytest.raises(InvalidInput, match="Task 2"):
        press_add(db, proposal)
    assert saved(db) == before and len(list_waiting(db)) == 1
    with pytest.raises(InvalidInput, match="closed"):
        send(db, project="Another")


def test_add_replays_same_operation_and_refuses_changed_one(db):
    proposal, key = send(db), op()
    first = press_add(db, proposal, operation_id=key)
    assert press_add(db, proposal, operation_id=key) == first and len(list_tasks(db)) == 2
    with pytest.raises(ProposalConflict):
        press_add(db, proposal, [0], operation_id=key)
    with pytest.raises(ProposalConflict, match="already added"):
        press_add(db, proposal)
    assert len(list_tasks(db)) == 2


def test_two_simultaneous_adds_save_once(db):
    proposal = send(db)

    def press(_):
        try:
            return press_add(db, proposal).proposal.status
        except ProposalConflict:
            return "refused"
    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(press, range(2))) == ["added", "refused"]
    assert len(list_tasks(db)) == 2


def test_dismiss_saves_nothing_and_is_final(db):
    proposal, key, before = send(db), op(), saved(db)
    assert dismiss(db, proposal.id, key).status == "dismissed" == dismiss(db, proposal.id, key).status
    with pytest.raises(ProposalConflict):
        press_add(db, proposal)
    assert saved(db) == before and list_waiting(db) == []
    assert send(db).id != proposal.id


def test_undo_restores_counts_and_removes_created_project(db):
    keep = create_task(db, "Mine", deadline="2026-12-30")
    create_placement(db, keep.id, "2026-12-24")
    before = saved(db)
    proposal, key = send(db), op()
    press_add(db, proposal)
    assert undo(db, proposal.id, key).status == "undone" == undo(db, proposal.id, key).status
    assert saved(db) == before
    with pytest.raises(ProposalConflict):
        undo(db, proposal.id, op())


def test_undo_keeps_existing_project(db):
    project = create_project(db, "Biology Final")
    proposal = send(db)
    press_add(db, proposal)
    undo(db, proposal.id, op())
    assert project in list_projects(db) and list_tasks(db) == []


def test_undo_refused_after_any_use(db):
    changes = [
        lambda r: update_task(db, r.tasks[1].id, title="Changed"),
        lambda r: set_task_completion(db, r.tasks[0].id, True),
        lambda r: create_task(db, "Step", parent_id=r.tasks[0].id),
        lambda r: create_task(db, "Extra", project_id=r.project.id),
        lambda r: rename_project(db, r.project.id, "Renamed"),
        lambda r: create_placement(db, r.tasks[0].id, "2026-12-26"),
    ]
    for number, change in enumerate(changes):
        proposal = send(db, project=f"Project {number}")
        change(press_add(db, proposal))
        before = saved(db)
        assert list_undoable(db) == [], number
        with pytest.raises(InvalidInput):
            undo(db, proposal.id, op())
        assert saved(db) == before


def test_undo_refused_after_a_time_was_planned(db):
    proposal = send(db)
    result = press_add(db, proposal)
    with db.write() as conn:
        row = conn.execute("SELECT id FROM planned_items WHERE task_id IN (SELECT id FROM tasks WHERE project_id = ?)", (result.project.id,)).fetchone()
        conn.execute("INSERT INTO dayplan_blocks (placement_id, start_minute, end_minute, locked) VALUES (?, 540, 570, 1)", (row["id"],))
    assert list_undoable(db) == []
    before = saved(db)
    with pytest.raises(ProposalConflict, match="no longer available"):
        undo(db, proposal.id, op())
    assert saved(db) == before


def test_undo_waits_while_google_is_saving_one_of_the_tasks(db):
    from backend.domain.google_create_intents import begin, publish
    owner = "a" * 32
    proposal = send(db)
    result = press_add(db, proposal)
    with db.write() as conn:
        conn.execute("INSERT INTO google_sync (id, account_key) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET account_key = excluded.account_key", (owner,))
    for kind, local in (("task", result.tasks[0].id), ("task_list", result.project.id)):
        intent = begin(db, owner, kind, local)
        with pytest.raises(ProposalConflict, match="review it there"):
            undo(db, proposal.id, op())
        publish(db, intent, lambda conn: None)
    assert undo(db, proposal.id, op()).status == "undone"


def test_assistant_says_lists_are_waiting(db):
    from backend.domain.assistant_inbox import inbox_reply
    ask = lambda: inbox_reply(db, "what's in my inbox?", None, [], TODAY).answer
    assert "ChatGPT" not in ask()
    send(db)
    assert ask().startswith("Your Inbox has no open notes. 1 list from ChatGPT or Claude is waiting")
    send(db, project="Two")
    assert "2 lists from ChatGPT or Claude are waiting" in ask()


def test_every_recent_unused_list_can_be_undone(db):
    first, second = send(db, project="One"), send(db, project="Two")
    press_add(db, first, [0])
    press_add(db, second)
    dismiss(db, send(db, project="Three").id, op())
    assert [(item.id, item.project_name, item.task_count) for item in list_undoable(db)] == [(second.id, "Two", 2), (first.id, "One", 1)]
    undo(db, second.id, op())
    assert [item.id for item in list_undoable(db)] == [first.id]
    assert list_undoable(db, now=(datetime.now(timezone.utc) + timedelta(minutes=61)).isoformat()) == []


def test_broken_text_is_refused_with_text_that_can_be_sent(db):
    for task in ({"title": "Buy \ud83d milk"}, {"title": "Fine", "\ud83d": 1}):
        with pytest.raises(InvalidInput) as caught:
            send(db, tasks=[task])
        f"{caught.value.field} {caught.value.message}".encode()


def test_undo_refused_when_timed(db):
    from backend.domain.timer import TimerService
    from tests.test_timer import FakeClock
    proposal = send(db)
    task = press_add(db, proposal).tasks[0]
    assert len(list_undoable(db)) == 1
    TimerService(db, FakeClock()).start(task.id, 60, op())
    assert list_undoable(db) == []
    with pytest.raises(InvalidInput, match="countdown"):
        undo(db, proposal.id, op())
    assert len(list_tasks(db)) == 2


def test_unknown_ids(db):
    for call in (lambda: press_add(db, send(db).model_copy(update={"id": op()})), lambda: dismiss(db, op(), op()), lambda: undo(db, op(), op())):
        with pytest.raises(ProposalNotFound):
            call()
    with pytest.raises(InvalidInput):
        dismiss(db, send(db).id, "not-an-id")


def test_upgrade_from_34_keeps_rows_and_failed_35_is_retryable(tmp_path):
    db, migrations = Database(tmp_path / "old.sqlite3"), load_migrations()
    migrate(db, migrations[:34])
    create_task(db, "Kept")
    before = saved(db)
    broken = Migration(35, migrations[34].name, migrations[34].sql + "\nINSERT INTO missing_table VALUES (1);")
    with pytest.raises(MigrationError, match="rolled back"):
        migrate(db, [*migrations[:34], broken])
    assert current_version(db) == 34 and saved(db) == before
    with pytest.raises(sqlite3.OperationalError), db.read() as conn:
        conn.execute("SELECT 1 FROM ai_proposals")
    migrate(db)
    assert current_version(db) == len(migrations) and saved(db) == before
    press_add(db, send(db))
