"""Each notification is handed out once: a morning summary, and reminders of due dates."""

from __future__ import annotations

import sqlite3
import threading
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.domain import notifications
from backend.domain.errors import InvalidInput
from backend.domain.notifications import NotificationConflict, collect, get_preferences, set_preferences
from backend.domain.planning import create_placement
from backend.domain.projects import _set_finished_tx, create_project
from backend.domain.tasks import create_task, set_task_completion, update_task
from backend.storage.db import Database, open_database
from backend.storage.migrations import Migration, MigrationError, current_version, load_migrations, migrate

TODAY = "2026-03-04"
TOMORROW = "2026-03-05"
FIVE = datetime(2026, 3, 4, 13, tzinfo=UTC)  # 05:00 in Los Angeles.
DAY = timedelta(days=1)


@pytest.fixture(autouse=True)
def _zone(monkeypatch) -> None:
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")


def choose(db: Database, **changes) -> None:
    set_preferences(db, **changes, revision=get_preferences(db).revision)


@pytest.fixture
def due_only(db: Database) -> Database:
    choose(db, morning_summary=False)
    return db


@pytest.fixture
def morning_only(db: Database) -> Database:
    choose(db, due_reminders="off")
    return db


def titles(found: list) -> list[str]:
    return [item.title for item in found]


def claims(db: Database) -> list[tuple]:
    with db.read() as conn:
        return [tuple(row) for row in conn.execute("SELECT kind, key FROM notifications_sent ORDER BY kind, key")]


# --------------------------------------------------------------------------- preferences


def test_everything_is_on_by_default(db: Database) -> None:
    assert get_preferences(db).model_dump() == {"morning_summary": True, "due_reminders": "both", "revision": 1}


def test_a_change_keeps_the_other_choice_and_moves_the_revision(db: Database) -> None:
    first = set_preferences(db, morning_summary=False, revision=1)
    assert first.model_dump() == {"morning_summary": False, "due_reminders": "both", "revision": 2}
    second = set_preferences(db, due_reminders="same_day", revision=2)
    assert second.model_dump() == {"morning_summary": False, "due_reminders": "same_day", "revision": 3}
    assert get_preferences(db) == second


def test_a_change_from_an_old_revision_saves_nothing(db: Database) -> None:
    saved = set_preferences(db, due_reminders="off", revision=1)
    with pytest.raises(NotificationConflict) as excinfo:
        set_preferences(db, morning_summary=False, revision=1)
    assert excinfo.value.field == "revision"
    assert get_preferences(db) == saved


@pytest.mark.parametrize(("changes", "field"), [
    ({}, "preferences"), ({"due_reminders": "weekly"}, "due_reminders"), ({"due_reminders": ""}, "due_reminders"),
    ({"morning_summary": 1}, "morning_summary"), ({"morning_summary": "yes"}, "morning_summary"),
])
def test_invalid_choices_are_refused(db: Database, changes: dict, field: str) -> None:
    before = get_preferences(db)
    with pytest.raises(InvalidInput) as excinfo:
        set_preferences(db, **changes, revision=1)
    assert excinfo.value.field == field
    assert get_preferences(db) == before


@pytest.mark.parametrize("sql", [
    "UPDATE notification_preferences SET due_reminders = 'weekly'",
    "UPDATE notification_preferences SET morning_summary = 2",
    "INSERT INTO notification_preferences (id, updated_at) VALUES (2, 'now')",
    "INSERT INTO notifications_sent VALUES ('other', 'key', 'now')",
])
def test_the_database_itself_refuses_unknown_values(db: Database, sql: str) -> None:
    with pytest.raises(sqlite3.IntegrityError), db.write() as conn:
        conn.execute(sql)


# --------------------------------------------------------------------------- morning summary


def test_morning_summary_comes_once_a_day_from_five(morning_only: Database) -> None:
    assert collect(morning_only, FIVE - timedelta(seconds=1)) == [] and claims(morning_only) == []
    [first] = collect(morning_only, FIVE)
    assert first.model_dump() == {
        "id": f"morning:{TODAY}", "kind": "morning", "title": "Good morning",
        "body": "Nothing planned for today.", "task_ids": [], "open": "today",
    }
    assert collect(morning_only, FIVE + timedelta(hours=12)) == []
    # 04:59 the next day is still too early, although the date has changed.
    assert collect(morning_only, FIVE + DAY - timedelta(minutes=1)) == []
    assert [item.id for item in collect(morning_only, FIVE + DAY)] == [f"morning:{TOMORROW}"]


def test_the_day_follows_the_users_timezone(morning_only: Database, monkeypatch) -> None:
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "Asia/Tokyo")
    # 20:00 UTC on 4 March is 05:00 on 5 March in Tokyo.
    assert [item.id for item in collect(morning_only, datetime(2026, 3, 4, 20, tzinfo=UTC))] == [f"morning:{TOMORROW}"]


def test_no_morning_summary_when_it_is_off(due_only: Database) -> None:
    assert collect(due_only, FIVE) == [] and claims(due_only) == []


@pytest.mark.parametrize(("planned", "due", "body"), [
    (1, 0, "1 task planned for today. Next: Planned 1"),
    (3, 0, "3 tasks planned for today. Next: Planned 1"),
    (3, 2, "3 tasks planned for today, 2 due today. Next: Planned 1"),
    (0, 1, "Nothing planned for today, 1 task due today."),
    (0, 2, "Nothing planned for today, 2 tasks due today."),
])
def test_morning_wording(morning_only: Database, planned: int, due: int, body: str) -> None:
    ids = []
    for number in range(1, planned + 1):
        task = create_task(morning_only, f"Planned {number}")
        create_placement(morning_only, task.id, TODAY)
        ids.append(task.id)
    ids += [create_task(morning_only, f"Due {number}", deadline=TODAY).id for number in range(due)]
    [summary] = collect(morning_only, FIVE)
    assert summary.body == body and summary.task_ids == ids


def test_morning_counts_only_unfinished_work_of_today(morning_only: Database) -> None:
    done = create_task(morning_only, "Done", deadline=TODAY)
    create_placement(morning_only, done.id, TODAY)
    set_task_completion(morning_only, done.id, True)
    later = create_task(morning_only, "Later", deadline=TOMORROW)
    create_placement(morning_only, later.id, TOMORROW)
    both = create_task(morning_only, "Read", deadline=TODAY)
    create_placement(morning_only, both.id, TODAY)
    [summary] = collect(morning_only, FIVE)
    assert summary.body == "1 task planned for today, 1 due today. Next: Read"
    assert summary.task_ids == [both.id]


# --------------------------------------------------------------------------- due reminders


@pytest.mark.parametrize(("choice", "expected"), [
    ("off", []), ("same_day", ["Due today: Essay"]), ("day_before", ["Due tomorrow: Lab"]),
    ("both", ["Due today: Essay", "Due tomorrow: Lab"]),
])
def test_due_reminders_follow_the_preference(due_only: Database, choice: str, expected: list[str]) -> None:
    choose(due_only, due_reminders=choice)
    for title, deadline in (("Late", "2026-03-03"), ("Essay", TODAY), ("Lab", TOMORROW), ("Far", "2026-03-06"), ("Someday", None)):
        create_task(due_only, title, deadline=deadline)
    assert collect(due_only, FIVE - timedelta(minutes=1)) == []
    assert titles(collect(due_only, FIVE)) == expected
    assert collect(due_only, FIVE) == []


def test_a_reminder_names_its_project_and_task(due_only: Database) -> None:
    project = create_project(due_only, "Math 55")
    task = create_task(due_only, "Problem set", project_id=project.id, deadline=TOMORROW)
    [reminder] = collect(due_only, FIVE)
    assert reminder.model_dump() == {
        "id": f"due_day_before:{task.id}:{TOMORROW}", "kind": "due_day_before", "title": "Due tomorrow: Problem set",
        "body": "Math 55", "task_ids": [task.id], "open": "projects",
    }
    # The day before and the day itself are separate reminders.
    assert titles(collect(due_only, FIVE + DAY)) == ["Due today: Problem set"]


def test_three_stay_separate_and_four_become_one(due_only: Database) -> None:
    for number in range(1, 4):
        create_task(due_only, f"Today {number}", deadline=TODAY)
    ids = [create_task(due_only, f"Task {number}", deadline=TOMORROW).id for number in range(1, 5)]
    *separate, group = collect(due_only, FIVE)
    assert titles(separate) == ["Due today: Today 1", "Due today: Today 2", "Due today: Today 3"]
    assert (group.title, group.body, group.task_ids) == ("4 tasks due tomorrow", "Task 1, Task 2, Task 3 and 1 more", ids)
    assert len(claims(due_only)) == 7
    assert collect(due_only, FIVE) == []


def test_a_task_added_after_a_group_is_reminded_alone(due_only: Database) -> None:
    for number in range(4):
        create_task(due_only, f"Task {number}", deadline=TODAY)
    [group] = collect(due_only, FIVE)
    create_task(due_only, "Late addition", deadline=TODAY)
    [alone] = collect(due_only, FIVE + timedelta(hours=1))
    assert alone.title == "Due today: Late addition" and alone.id != group.id


def test_completed_tasks_and_finished_projects_are_left_out(db: Database) -> None:
    done = create_task(db, "Done", deadline=TODAY)
    set_task_completion(db, done.id, True)
    project = create_project(db, "Old course")
    create_task(db, "Forgotten", project_id=project.id, deadline=TODAY)
    planned = create_task(db, "Planned", project_id=project.id)
    create_placement(db, planned.id, TODAY)
    # A finish normally completes the tasks too; the project alone must be enough.
    with db.write() as conn:
        _set_finished_tx(conn, project.id, "2026-03-01T00:00:00.000000Z")
    [summary] = collect(db, FIVE)
    assert summary.kind == "morning" and summary.body == "Nothing planned for today."


def test_a_parent_is_unfinished_until_all_its_subtasks_are(due_only: Database) -> None:
    open_parent = create_task(due_only, "Report", deadline=TODAY)
    first = create_task(due_only, "Draft", parent_id=open_parent.id)
    create_task(due_only, "Review", parent_id=open_parent.id)
    set_task_completion(due_only, first.id, True)
    done_parent = create_task(due_only, "Slides", deadline=TODAY)
    only = create_task(due_only, "Outline", parent_id=done_parent.id)
    set_task_completion(due_only, only.id, True)
    assert titles(collect(due_only, FIVE)) == ["Due today: Report"]


def test_a_changed_deadline_reminds_again(due_only: Database) -> None:
    task = create_task(due_only, "Essay", deadline=TODAY)
    assert titles(collect(due_only, FIVE)) == ["Due today: Essay"]
    update_task(due_only, task.id, deadline=TOMORROW)
    assert titles(collect(due_only, FIVE)) == ["Due tomorrow: Essay"]
    assert titles(collect(due_only, FIVE + DAY)) == ["Due today: Essay"]


def test_long_titles_are_trimmed_and_markup_stays_text(due_only: Database) -> None:
    create_task(due_only, "x" * 121, deadline=TODAY)
    create_task(due_only, "y" * 120, deadline=TODAY)
    create_task(due_only, "<b>Bold</b>", deadline=TODAY)
    assert titles(collect(due_only, FIVE)) == [
        "Due today: " + "x" * 119 + "…", "Due today: " + "y" * 120, "Due today: <b>Bold</b>"]


def test_control_characters_never_reach_a_notification(db: Database) -> None:
    messy = "a\x00b\nc\u202e d"
    project = create_project(db, messy)
    task = create_task(db, messy, project_id=project.id, deadline=TODAY)
    create_placement(db, task.id, TODAY)
    morning, due = collect(db, FIVE)
    assert morning.body == "1 task planned for today, 1 due today. Next: a b c d"
    assert (due.title, due.body) == ("Due today: a b c d", "a b c d")


@pytest.mark.parametrize(("text", "expected"), [
    ("a\x00b\nc\u202e d", "a b c d"), ("  a\u2028\u2029\t b\u200b ", "a b"),
    ("\x00\n\u202e\u200b", "Untitled task"), ("", "Untitled task"),
    ("\u200d \u200d", "Untitled task"), ("a\u202eb\u202c", "a b"),
])
def test_user_text_becomes_one_plain_line(text: str, expected: str) -> None:
    # Called directly: creating a task already refuses a title with nothing visible in it.
    assert notifications._plain(text, "Untitled task") == expected


def test_a_joined_emoji_in_a_title_survives(due_only: Database) -> None:
    family = "\U0001f468\u200d\U0001f469\u200d\U0001f467"  # Man, woman and girl, joined into one emoji.
    create_task(due_only, f"Call {family}\u202e", deadline=TODAY)
    assert titles(collect(due_only, FIVE)) == [f"Due today: Call {family}"]


def test_a_group_of_long_titles_keeps_its_count_in_view(due_only: Database) -> None:
    for letter in "abcd":
        create_task(due_only, letter * 120, deadline=TODAY)
    [group] = collect(due_only, FIVE)
    assert group.body == ", ".join(letter * 39 + "…" for letter in "abc") + " and 1 more"
    assert len(group.body) < 150


# --------------------------------------------------------------------------- once only


def test_two_calls_together_hand_out_each_item_once(db: Database) -> None:
    for number in range(3):
        create_task(db, f"Task {number}", deadline=TODAY)
    # Separate Database objects share no lock, so only the database keeps them apart.
    callers = [Database(db.path), Database(db.path)]
    barrier, results, errors = threading.Barrier(2), [], []

    def call(own: Database) -> None:
        try:
            barrier.wait(timeout=10)
            results.append(collect(own, FIVE))
        except Exception as exc:  # A failure in a thread must fail the test.
            errors.append(exc)

    threads = [threading.Thread(target=call, args=(own,)) for own in callers]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=20)
    assert errors == [] and len(results) == 2
    ids = [item.id for found in results for item in found]
    assert len(ids) == len(set(ids)) == 4


def test_a_restart_keeps_what_was_handed_out(db: Database) -> None:
    create_task(db, "Essay", deadline=TODAY)
    assert len(collect(db, FIVE)) == 2
    assert collect(open_database(db.path), FIVE) == []


def test_a_failure_claims_nothing(db: Database, monkeypatch) -> None:
    create_task(db, "Essay", deadline=TODAY)
    with monkeypatch.context() as patch:
        patch.setattr(notifications, "_due", lambda *args: 1 / 0)
        with pytest.raises(ZeroDivisionError):
            collect(db, FIVE)
    assert claims(db) == [] and len(collect(db, FIVE)) == 2


def test_claims_older_than_sixty_days_are_removed(morning_only: Database) -> None:
    collect(morning_only, FIVE)
    collect(morning_only, FIVE + 60 * DAY)
    assert claims(morning_only) == [("morning", TODAY), ("morning", "2026-05-03")]
    collect(morning_only, FIVE + 60 * DAY + timedelta(seconds=1))
    assert claims(morning_only) == [("morning", "2026-05-03")]


# --------------------------------------------------------------------------- routes


def test_preference_routes(client: TestClient) -> None:
    path = "/api/notifications/preferences"
    assert client.get(path).json() == {"morning_summary": True, "due_reminders": "both", "revision": 1}
    saved = client.put(path, json={"morning_summary": False, "revision": 1})
    assert saved.status_code == 200
    assert saved.json() == client.get(path).json() == {"morning_summary": False, "due_reminders": "both", "revision": 2}
    stale = client.put(path, json={"due_reminders": "off", "revision": 1})
    assert stale.status_code == 409
    assert (stale.json()["error"]["code"], stale.json()["error"]["field"]) == ("notifications_conflict", "revision")
    assert client.get(path).json() == saved.json()


@pytest.mark.parametrize("body", [
    {}, {"revision": 1}, {"morning_summary": False}, {"morning_summary": 1, "revision": 1},
    {"morning_summary": None, "revision": 1}, {"due_reminders": None, "morning_summary": False, "revision": 1},
    {"due_reminders": "weekly", "revision": 1}, {"due_reminders": "off", "revision": 0},
    {"due_reminders": "off", "revision": "1"}, {"due_reminders": "off", "revision": 1, "extra": 1},
])
def test_preference_route_refuses_bad_bodies(client: TestClient, body: dict) -> None:
    path = "/api/notifications/preferences"
    before = client.get(path).json()
    assert client.put(path, json=body).status_code == 422
    assert client.get(path).json() == before


def test_collect_route_hands_out_once(client: TestClient, db: Database, monkeypatch) -> None:
    monkeypatch.setattr(notifications, "_now", lambda: FIVE)
    project = create_project(db, "Math 55")
    task = create_task(db, "Essay", project_id=project.id, deadline=TODAY)
    response = client.post("/api/notifications/collect")
    assert response.status_code == 200
    morning, due = response.json()["notifications"]
    assert morning["body"] == "Nothing planned for today, 1 task due today."
    assert due == {
        "id": f"due_same_day:{task.id}:{TODAY}", "kind": "due_same_day", "title": "Due today: Essay",
        "body": "Math 55", "task_ids": [task.id], "open": "projects",
    }
    assert claims(db) == [("due_same_day", f"{task.id}:{TODAY}"), ("morning", TODAY)]
    assert client.post("/api/notifications/collect").json() == {"notifications": []}


def test_another_site_cannot_collect(client: TestClient, db: Database, monkeypatch) -> None:
    monkeypatch.setattr(notifications, "_now", lambda: FIVE)
    foreign = client.post("/api/notifications/collect", headers={"Origin": "https://example.com"})
    assert foreign.status_code >= 400 and claims(db) == []


# --------------------------------------------------------------------------- migration


def test_upgrade_from_37_keeps_every_row_and_retries_after_a_failure(tmp_path: Path) -> None:
    db = Database(tmp_path / "upgrade.sqlite3")
    migrations = load_migrations()
    migrate(db, migrations[:37])
    create_task(db, "Essay", deadline=TODAY)

    def rows() -> dict[str, list[tuple]]:
        with db.read() as conn:
            names = [name for (name,) in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")]
            return {name: [tuple(row) for row in conn.execute(f'SELECT * FROM "{name}" ORDER BY rowid')] for name in names}

    before = rows()
    new = migrations[37]
    broken = Migration(new.version, new.name, new.sql + "\nINSERT INTO missing_table VALUES (1);")
    with pytest.raises(MigrationError, match="rolled back"):
        migrate(db, [*migrations[:37], broken])
    assert current_version(db) == 37 and rows() == before
    migrate(db)
    after = rows()
    receipts = {"schema_migrations", "migration_fingerprints"}
    assert {name: after[name] for name in before if name not in receipts} == {
        name: saved for name, saved in before.items() if name not in receipts}
    assert get_preferences(db).revision == 1 and after["notifications_sent"] == []
