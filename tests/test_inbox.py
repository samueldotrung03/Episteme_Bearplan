"""Inbox decisions, opportunities and resume context on disposable databases."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from uuid import uuid4

import pytest

from backend.domain import inbox
from backend.domain.errors import InvalidInput
from backend.domain.inbox import (
    create_item, decide_item, get_resume, list_items, save_opportunity, save_resume,
)
from backend.domain.planning import WeekConflict, create_placement, list_placements
from backend.domain.tasks import (
    _delete_unused_task_tx, create_task, get_task, list_tasks, remove_subtask, update_task,
)
from backend.domain.timer import TimerService
from backend.domain.weeks import close_week, preview_close
from backend.storage.db import Database, open_database
from backend.storage.migrations import Migration, MigrationError, current_version, load_migrations, migrate
from tests.conftest import after_schema_36
from tests.test_timer import FakeClock, observed

TODAY = date(2026, 12, 21)
PROFILE = {"kind": "internship", "name": "Synthetic Lab", "stage": "saved"}


def op():
    return str(uuid4())


def rows(db, *, skip=()):
    """Every saved row, so a refused change can be shown to have changed nothing."""
    with db.read() as conn:
        names = [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")]
        return {n: sorted((tuple(r) for r in conn.execute(f'SELECT * FROM "{n}"')), key=repr)
                for n in names if n not in skip}


def add(db, text="Read the synthetic brief", **fields):
    return create_item(db, op(), text, today=TODAY, **fields)


def decide(db, item, action, **fields):
    return decide_item(db, item.id, op(), item.revision, action, today=TODAY, **fields)


def only(db, item_id, today=TODAY):
    return next(item for item in list_items(db, today=today).items if item.id == item_id)


def evidence(revision=1, **changes):
    return {"id": "ev-1", "revision": revision, "title": "Synthetic", "excerpt": "Synthetic excerpt",
            "source": "test", "link": None, "account_id": None, "kind": "message", "triage": None,
            "linked_id": None, "stale": False, "last_success": None, **changes}


@pytest.fixture
def source(monkeypatch):
    """A replaceable source record; set source["ev-1"] to None to expire it."""
    records = {"ev-1": evidence()}
    monkeypatch.setattr(inbox, "_evidence", lambda conn, evidence_id: records.get(evidence_id))
    return records


# --------------------------------------------------------------------------- replay


def test_create_replays_after_reopen_and_after_the_item_and_task_change(tmp_path):
    path = tmp_path / "inbox.sqlite3"
    db = open_database(path)
    lead = save_opportunity(db, add(db).id, op(), 1, PROFILE, today=TODAY)
    key = op()
    fields = {"title": " Draft outline ", "deadline": "2026-12-22", "estimate_minutes": 30, "planned_date": "2026-12-22"}
    first = decide_item(db, lead.id, key, lead.revision, "create", today=TODAY, **fields)
    assert first.task.title == "Draft outline" and first.placement.task_id == first.task.id
    update_task(db, first.task.id, title="Renamed")
    decide(db, first.item, "park")
    before = rows(db)

    reopened = open_database(path)
    # The deadline has passed by now; a retry still returns the original receipt.
    replay = decide_item(reopened, lead.id, key, lead.revision, "create", today=date(2027, 1, 5), **fields)
    assert replay == first
    assert rows(reopened) == before
    assert len(list_tasks(reopened)) == len(list_placements(reopened)) == 1


def test_concurrent_create_retries_leave_one_task(db):
    item, key = add(db), op()
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: decide_item(
            db, item.id, key, 1, "create", today=TODAY, title="Once", planned_date="2026-12-22"), range(2)))
    assert results[0] == results[1]
    assert len(list_tasks(db)) == len(list_placements(db)) == 1


def test_item_defer_and_resume_receipts_replay_before_state_and_date_checks(db):
    key = op()
    item = create_item(db, key, "Later", today=TODAY)
    defer_key = op()
    deferred = decide_item(db, item.id, defer_key, 1, "defer", today=TODAY, until="2026-12-23")
    assert create_item(db, key, "Later", today=TODAY) == item
    assert decide_item(db, item.id, defer_key, 1, "defer", today=date(2027, 1, 5), until="2026-12-23") == deferred
    task, resume_key = create_task(db, "Leaf"), op()
    saved = save_resume(db, task.id, resume_key, 1, 0, "Start here", "")
    update_task(db, task.id, title="Changed")
    assert save_resume(db, task.id, resume_key, 1, 0, "Start here", "") == saved
    assert len(list_items(db, today=TODAY).items) == 1


# --------------------------------------------------------------------------- conflicts


def test_reused_key_conflicts_for_other_input_item_or_action(db):
    first, second, key = add(db), add(db, "Another"), op()
    decide_item(db, first.id, key, 1, "park", today=TODAY)
    before = rows(db)
    attempts = [
        lambda: decide_item(db, second.id, key, 1, "park", today=TODAY),
        lambda: decide_item(db, first.id, key, 1, "dismiss", today=TODAY),
        lambda: decide_item(db, first.id, key, 2, "park", today=TODAY),
        lambda: create_item(db, key, "New", today=TODAY),
        lambda: save_opportunity(db, first.id, key, 1, PROFILE, today=TODAY),
    ]
    for attempt in attempts:
        with pytest.raises(WeekConflict) as caught:
            attempt()
        assert caught.value.field == "operation_id"
    assert rows(db) == before


def test_stale_item_and_task_revisions_change_nothing(db):
    task = create_task(db, "Existing")
    update_task(db, task.id, notes="Newer")
    item = decide(db, add(db), "edit", text="Edited").item
    before = rows(db)
    for field, revision, action, fields in [
        ("expected_revision", 1, "create", {"title": "No"}),
        ("expected_revision", 1, "park", {}),
        ("task_revision", 2, "link", {"task_id": task.id, "task_revision": 1}),
    ]:
        with pytest.raises(WeekConflict) as caught:
            decide_item(db, item.id, op(), revision, action, today=TODAY, **fields)
        assert caught.value.field == field
    with pytest.raises(WeekConflict):
        save_opportunity(db, item.id, op(), 1, PROFILE, today=TODAY)
    assert rows(db) == before


def test_source_must_be_current_and_can_have_one_item(db, source):
    for revision, record, field in [(2, evidence(1), "evidence_revision"), (1, None, "evidence_id")]:
        source["ev-1"] = record
        with pytest.raises(WeekConflict) as caught:
            add(db, evidence_id="ev-1", evidence_revision=revision)
        assert caught.value.field == field
    assert list_items(db, today=TODAY).items == []
    source["ev-1"] = evidence()
    item = add(db, evidence_id="ev-1", evidence_revision=1)
    assert item.source_status == "current"
    with pytest.raises(WeekConflict) as caught:
        add(db, "Second", evidence_id="ev-1", evidence_revision=1)
    assert caught.value.field == "evidence_id"
    assert [i.id for i in list_items(db, today=TODAY).items] == [item.id]
    with pytest.raises(InvalidInput):
        add(db, evidence_id="ev-2")


def test_changed_source_needs_refresh_before_a_task(db, source):
    item = add(db, evidence_id="ev-1", evidence_revision=1)
    task = create_task(db, "Existing")
    source["ev-1"] = evidence(2)
    changed = only(db, item.id)
    assert (changed.source_status, changed.source_revision) == ("changed", 2)
    before = rows(db)
    for action, fields in [("create", {"title": "No"}), ("link", {"task_id": task.id, "task_revision": 1}),
                           ("split", {"parts": ["One", "Two"]}), ("refresh", {"evidence_revision": 3})]:
        with pytest.raises(WeekConflict) as caught:
            decide(db, item, action, **fields)
        assert caught.value.field == "evidence_revision"
    assert rows(db) == before
    refreshed = decide(db, item, "refresh", evidence_revision=2).item
    assert refreshed.source_status == "current" and refreshed.text == item.text
    assert decide(db, refreshed, "create", title="Now").task is not None


def test_item_keeps_working_after_its_source_expires(db, source):
    item = add(db, evidence_id="ev-1", evidence_revision=1)
    source["ev-1"] = None
    assert only(db, item.id).source_status == "unavailable"
    with pytest.raises(WeekConflict):
        decide(db, item, "refresh", evidence_revision=1)
    edited = decide(db, item, "edit", text="Still mine").item
    assert decide(db, edited, "create", title="Still works").item.status == "linked"


def test_an_expired_source_does_not_block_a_split(db, source):
    item = add(db, evidence_id="ev-1", evidence_revision=1)
    source["ev-1"] = None
    assert decide(db, item, "split", parts=["One", "Two"]).item.status == "split"


def test_without_the_intake_table_there_is_no_evidence(tmp_path):
    db = Database(tmp_path / "no-intake.sqlite3")
    migrate(db, load_migrations()[:29])
    with db.read() as conn:
        assert inbox._evidence(conn, "ev-1") is None


# --------------------------------------------------------------------------- rollback


def test_failed_create_rolls_back_and_the_same_key_can_be_retried(db, monkeypatch):
    close_week(db, "2026-11-09", preview_close(db, "2026-11-09").preview_token)
    item, key = add(db), op()
    before = rows(db)
    for fields in ({"deadline": "2026-12-20"}, {"planned_date": "2026-11-11"},
                   {"project_id": "missing"}, {"estimate_minutes": 0}, {"deadline": "2026-02-30"}):
        with pytest.raises(InvalidInput):
            decide(db, item, "create", title="No", **fields)
        assert rows(db) == before

    original = inbox._create_placement_tx

    def fail(*args):
        raise RuntimeError("simulated storage failure")

    monkeypatch.setattr(inbox, "_create_placement_tx", fail)
    with pytest.raises(RuntimeError):
        decide_item(db, item.id, key, 1, "create", today=TODAY, title="Retry", planned_date="2026-12-29")
    assert rows(db) == before
    monkeypatch.setattr(inbox, "_create_placement_tx", original)
    saved = decide_item(db, item.id, key, 1, "create", today=TODAY, title="Retry", planned_date="2026-12-29")
    assert saved.placement.planned_date == date(2026, 12, 29)
    assert len(list_tasks(db)) == 1


def test_bad_or_failed_split_keeps_the_original(db, monkeypatch):
    item = add(db, "Two things")
    before = rows(db)
    for parts in (["One"], ["One", " "], ["One", "x" * 2001], ["One"] * 21, ["One", 2], "One, two"):
        with pytest.raises(InvalidInput):
            decide(db, item, "split", parts=parts)
        assert rows(db) == before
    original, calls = inbox._insert, []

    def fail_second(*args, **kwargs):
        calls.append(1)
        if len(calls) == 2:
            raise RuntimeError("simulated storage failure")
        return original(*args, **kwargs)

    monkeypatch.setattr(inbox, "_insert", fail_second)
    with pytest.raises(RuntimeError):
        decide(db, item, "split", parts=["One", "Two"])
    assert rows(db) == before


# --------------------------------------------------------------------------- decisions


def test_only_create_writes_a_task(db, source):
    task = create_task(db, "Existing", notes="Keep", deadline="2026-12-30")
    before = rows(db, skip={"inbox_items", "inbox_operations"})
    item = add(db, evidence_id="ev-1", evidence_revision=1)
    item = decide(db, item, "edit", text="Edited").item
    for action, fields in [("park", {}), ("reopen", {}), ("dismiss", {}), ("reopen", {}),
                           ("defer", {"until": "2026-12-23"}), ("reopen", {}),
                           ("refresh", {"evidence_revision": 1})]:
        item = decide(db, item, action, **fields).item
    lead = save_opportunity(db, item.id, op(), item.revision, {**PROFILE, "deadline": "2026-12-28"}, today=TODAY)
    lead = decide(db, lead, "save").item
    assert lead.opportunity.stage == "saved" and lead.task_id is None
    decide(db, add(db, "Pair"), "split", parts=["One", "Two"])
    linked = decide(db, add(db, "Link me"), "link", task_id=task.id, task_revision=1)
    assert linked.item.task_id == task.id and linked.item.status == "linked"
    assert linked.task is None and linked.placement is None
    assert rows(db, skip={"inbox_items", "inbox_operations"}) == before
    assert list_tasks(db) == [task]


def test_split_keeps_original_text_and_part_order(db):
    item = decide(db, add(db, "First wording"), "edit", text="Second wording").item
    result = decide(db, item, "split", parts=["One", "Two", "Three"])
    assert result.item.status == "split"
    assert (result.item.original, result.item.text) == ("First wording", "Second wording")
    assert [part.text for part in result.parts] == ["One", "Two", "Three"]
    assert {part.parent_id for part in result.parts} == {item.id}
    assert [i for i in list_items(db, today=TODAY).items if i.parent_id] == result.parts


def test_split_create_and_link_are_final(db):
    task = create_task(db, "Existing")
    finals = [
        decide(db, add(db), "split", parts=["One", "Two"]).item,
        decide(db, add(db), "create", title="Made").item,
        decide(db, add(db), "link", task_id=task.id, task_revision=1).item,
    ]
    before = rows(db)
    every_action = {"edit": {"text": "x"}, "split": {"parts": ["a", "b"]}, "park": {}, "dismiss": {},
                    "defer": {"until": "2026-12-25"}, "reopen": {}, "create": {"title": "Again"},
                    "link": {"task_id": task.id, "task_revision": 1}, "refresh": {"evidence_revision": 1}, "save": {}}
    for item in finals:
        for action, fields in every_action.items():
            with pytest.raises(InvalidInput) as caught:
                decide(db, item, action, **fields)
            assert caught.value.field == "action"
        with pytest.raises(InvalidInput):
            save_opportunity(db, item.id, op(), item.revision, PROFILE, today=TODAY)
    assert rows(db) == before


@pytest.mark.parametrize(("action", "fields", "status"), [
    ("park", {}, "parked"), ("dismiss", {}, "dismissed"), ("defer", {"until": "2026-12-23"}, "deferred"),
])
def test_set_aside_items_can_be_reopened(db, action, fields, status):
    aside = decide(db, add(db), action, **fields).item
    assert aside.status == status
    with pytest.raises(InvalidInput):
        decide(db, aside, "create", title="Not yet")
    reopened = decide(db, aside, "reopen").item
    assert reopened.status == "open" and reopened.until is None
    with pytest.raises(InvalidInput):
        decide(db, reopened, "reopen")


def test_deferred_item_resurfaces_on_its_date(db):
    item = add(db)
    for until in ("2026-12-20", "2026-12-21", "2026-02-30"):
        with pytest.raises(InvalidInput) as caught:
            decide(db, item, "defer", until=until)
        assert caught.value.field == "until"
    deferred = decide(db, item, "defer", until="2026-12-23").item
    assert only(db, item.id, date(2026, 12, 22)).status == "deferred"
    due = only(db, item.id, date(2026, 12, 23))
    assert due.status == "open" and due.revision == deferred.revision
    edited = decide_item(db, item.id, op(), due.revision, "edit", today=date(2026, 12, 23), text="Now").item
    assert edited.status == "open" and edited.until is None


def test_actions_refuse_missing_or_unrelated_fields(db):
    item = add(db)
    before = rows(db)
    for action, fields, field in [("edit", {}, "text"), ("park", {"text": "x"}, "text"), ("create", {}, "title"),
                                  ("link", {"task_id": "x"}, "task_revision"), ("explode", {}, "action"),
                                  ("save", {}, "action"), ("refresh", {"evidence_revision": 1}, "action"),
                                  ("link", {"task_id": "missing", "task_revision": 1}, "task_id")]:
        with pytest.raises(InvalidInput) as caught:
            decide(db, item, action, **fields)
        assert caught.value.field == field
    with pytest.raises(InvalidInput) as caught:
        decide_item(db, "missing", op(), 1, "park", today=TODAY)
    assert caught.value.field == "item_id"
    with pytest.raises(InvalidInput):
        create_item(db, "bad key", "Text", today=TODAY)
    assert rows(db) == before


# --------------------------------------------------------------------------- removed tasks


@pytest.mark.parametrize("use", ["link", "next_step", "materials"])
def test_undo_cannot_delete_a_task_the_inbox_uses(db, use):
    task = create_task(db, "Assistant made")
    if use == "link":
        decide(db, add(db), "link", task_id=task.id, task_revision=1)
    else:
        save_resume(db, task.id, op(), 1, 0, **{"next_step": "", "materials": "", use: "Keep me"})
    before = rows(db)
    with pytest.raises(InvalidInput, match="can no longer be removed because") as caught:
        with db.write() as conn:
            _delete_unused_task_tx(conn, task.id)
    assert caught.value.field == "task_id"
    assert rows(db) == before


def test_undo_ignores_cleared_resume_notes_and_databases_without_an_inbox(db, tmp_path):
    task = create_task(db, "Cleared")
    save_resume(db, task.id, op(), 1, 0, "Something", "")
    save_resume(db, task.id, op(), 1, 1, "", "")
    legacy = Database(tmp_path / "no-inbox.sqlite3")
    migrate(legacy, load_migrations()[:28])
    for database, task_id in [(db, task.id), (legacy, create_task(legacy, "Old").id)]:
        with database.write() as conn:
            _delete_unused_task_tx(conn, task_id)
        assert list_tasks(database) == []


def test_item_can_be_reopened_after_its_linked_subtask_is_removed(db):
    parent = create_task(db, "Parent")
    child = create_task(db, "Child", parent_id=parent.id)
    linked = decide(db, add(db), "link", task_id=child.id, task_revision=child.revision).item
    remove_subtask(db, child.id)
    orphan = only(db, linked.id)
    assert (orphan.status, orphan.task_id) == ("linked", None)
    with pytest.raises(InvalidInput, match="Reopen this item first"):
        decide(db, orphan, "create", title="Not yet")
    reopened = decide(db, orphan, "reopen").item
    assert reopened.status == "open"
    assert decide(db, reopened, "create", title="Again").item.status == "linked"


@pytest.mark.parametrize("action", ["create", "link"])
def test_opportunity_accepts_new_prep_after_its_subtask_is_removed(db, action):
    parent = create_task(db, "Parent")
    child = create_task(db, "Child", parent_id=parent.id)
    other = create_task(db, "Other")
    lead = save_opportunity(db, add(db).id, op(), 1, PROFILE, today=TODAY)
    lead = decide(db, lead, "link", task_id=child.id, task_revision=child.revision).item
    remove_subtask(db, child.id)
    lead = only(db, lead.id)
    assert (lead.status, lead.task_id) == ("opportunity", None)
    fields = {"title": "New prep"} if action == "create" else {"task_id": other.id, "task_revision": other.revision}
    again = decide(db, lead, action, **fields).item
    assert again.status == "opportunity" and again.task_id is not None


# --------------------------------------------------------------------------- opportunities


def test_opportunity_starts_saved_and_stage_changes_are_manual(db):
    item = add(db)
    with pytest.raises(InvalidInput) as caught:
        save_opportunity(db, item.id, op(), 1, {**PROFILE, "stage": "applied"}, today=TODAY)
    assert caught.value.field == "stage"
    full = {**PROFILE, "organization": "Synthetic Org", "next_step": "Read a paper", "skills": ["Python"],
            "interview_at": "2027-01-05T10:00:00-08:00"}
    lead = save_opportunity(db, item.id, op(), 1, full, today=TODAY)
    assert lead.status == "opportunity" and lead.opportunity.deadline is None
    assert lead.opportunity.interview_at.isoformat() == "2027-01-05T10:00:00-08:00"
    assert lead.next_action == "Read a paper"
    replaced = save_opportunity(db, item.id, op(), 2, {**PROFILE, "stage": "declined"}, today=TODAY)
    assert replaced.opportunity.organization == "" and replaced.opportunity.skills == []
    assert decide(db, replaced, "save").item.opportunity.stage == "saved"


def test_opportunity_survives_being_set_aside_and_linking_prep(db):
    lead = save_opportunity(db, add(db).id, op(), 1, PROFILE, today=TODAY)
    lead = decide(db, decide(db, lead, "park").item, "reopen").item
    assert lead.status == "opportunity" and lead.opportunity.name == "Synthetic Lab"
    with pytest.raises(InvalidInput):
        decide(db, lead, "split", parts=["One", "Two"])
    prep = decide(db, lead, "create", title="Prep")
    assert prep.item.status == "opportunity" and prep.item.opportunity.stage == "saved"
    with pytest.raises(InvalidInput):
        decide(db, prep.item, "create", title="Second prep")
    applied = save_opportunity(db, lead.id, op(), prep.item.revision, {**PROFILE, "stage": "applied"}, today=TODAY)
    assert applied.task_id == prep.task.id and applied.opportunity.stage == "applied"
    assert len(list_tasks(db)) == 1


@pytest.mark.parametrize("change", [
    {"kind": "job"}, {"name": " "}, {"stage": ""}, {"interview_at": "2027-01-05T10:00:00"},
    {"interview_at": "2027-01-05"}, {"interview_at": "2027-01-05T10:00:00+08:00:30"}, {"deadline": "soon"}, {"skills": "Python"}, {"skills": [" "]},
    {"papers": ["p"] * 31}, {"notes": "x" * 2001}, {"unknown": "x"},
])
def test_invalid_profile_changes_nothing(db, change):
    item = add(db)
    before = rows(db)
    with pytest.raises(InvalidInput) as caught:
        save_opportunity(db, item.id, op(), 1, {**PROFILE, **change}, today=TODAY)
    assert caught.value.field == next(iter(change))
    assert rows(db) == before


# --------------------------------------------------------------------------- resume context


def test_resume_context_checks_both_revisions_and_clears(db):
    task = create_task(db, "Leaf")
    assert get_resume(db, task.id).model_dump() == {
        "task_id": task.id, "revision": 0, "next_step": "", "materials": ""}
    first = save_resume(db, task.id, op(), 1, 0, " Open section 2 ", "Notebook")
    assert (first.revision, first.next_step) == (1, "Open section 2")
    before = rows(db)
    for task_revision, expected, field in [(2, 1, "task_revision"), (1, 0, "expected_revision")]:
        with pytest.raises(WeekConflict) as caught:
            save_resume(db, task.id, op(), task_revision, expected, "Other", "")
        assert caught.value.field == field
    assert rows(db) == before
    cleared = save_resume(db, task.id, op(), 1, 1, "", " ")
    assert (cleared.revision, cleared.next_step, cleared.materials) == (2, "", "")
    assert get_resume(db, task.id) == cleared
    with pytest.raises(WeekConflict):
        save_resume(db, task.id, op(), 1, 0, "Old tab", "")


def test_resume_context_is_for_leaf_tasks(db):
    parent = create_task(db, "Parent")
    child = create_task(db, "Child", parent_id=parent.id)
    parent = get_task(db, parent.id)
    with pytest.raises(InvalidInput):
        save_resume(db, parent.id, op(), parent.revision, 0, "No", "")
    with pytest.raises(InvalidInput):
        get_resume(db, parent.id)
    with pytest.raises(InvalidInput):
        get_resume(db, "missing")
    assert save_resume(db, child.id, op(), child.revision, 0, "Yes", "").revision == 1


@pytest.mark.parametrize("finish", [True, False])
def test_resume_context_never_touches_timers_or_finalized_time(db, finish):
    task = create_task(db, "Tracked work")
    clock = FakeClock()
    timer = TimerService(db, clock)
    timer.start(task.id, 1, op())
    if finish:
        assert observed(timer, clock, 60).last_session is not None
    before = rows(db, skip={"task_resume", "inbox_operations"})
    save_resume(db, task.id, op(), get_task(db, task.id).revision, 0, "Continue", "Notes")
    assert rows(db, skip={"task_resume", "inbox_operations"}) == before


# --------------------------------------------------------------------------- upgrade


def test_upgrade_from_28_is_atomic_and_preserves_tasks(tmp_path):
    migrations = load_migrations()
    assert migrations[28].name == "inbox"
    db = Database(tmp_path / "upgrade.sqlite3")
    migrate(db, migrations[:28])
    task = create_task(db, "Existing synthetic task", deadline="2026-12-30")
    create_placement(db, task.id, "2026-12-22")
    original = rows(db)
    broken = migrations[28].sql + "\nINSERT INTO missing_inbox_table VALUES (1);"
    with pytest.raises(MigrationError):
        migrate(db, [*migrations[:28], Migration(29, "inbox", broken)])
    assert current_version(db) == 28
    assert rows(db) == original

    upgraded = open_database(db.path)
    assert current_version(upgraded) == len(migrations)
    current = rows(upgraded)
    for name, saved in after_schema_36(original).items():
        if name not in {"schema_migrations", "migration_fingerprints"}:
            assert current[name] == saved, name
    assert list_items(upgraded, today=TODAY).items == []
    assert decide(upgraded, add(upgraded), "link", task_id=task.id, task_revision=1).item.task_id == task.id
    with upgraded.read() as conn:
        assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
