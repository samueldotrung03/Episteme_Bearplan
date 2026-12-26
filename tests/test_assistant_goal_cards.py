"""Goal cards: the ticked rows are saved once, together, with one receipt and one Undo."""
from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as StillWaiting
from datetime import date, timedelta

import pytest
from pydantic import ValidationError

from backend.domain.assistant_actions import GOAL_ROWS, ActionConflict, apply_action, apply_card, propose_action, propose_list, undo_action
from backend.domain.assistant_cards import CARD_KINDS, CARD_MINUTES, MAX_CARDS, CardStore
from backend.domain.errors import InvalidInput
from backend.domain.planning import create_placement, list_placements
from backend.domain.tasks import create_task, list_tasks, update_task
from backend.routes.assistant import ChatRequest
from tests.test_assistant import rows
from tests.test_assistant_actions import key

TODAY = date(2026, 12, 25)
KINDS = CARD_KINDS


@pytest.fixture
def store():
    return CardStore()


def day(offset):
    return (TODAY + timedelta(days=offset)).isoformat()


def plan(db, task, offset=1, **more):
    return propose_action(db, None, "assign_task_date", {"task_id": task.id, "date": day(offset), **more})


def new(db, title, offset=1):
    return propose_action(db, None, "create_task", {"title": title, "planned_date": day(offset)})


def put(store, proposals, *, kinds=KINDS, today=TODAY):
    made = [{**{name: item[name] for name in ("kind", "arguments", "expected", "summary")},
             "meta": {"day": day(1), "suggested": False, "no_estimate": False, "late": False, "moved_from": None}} for item in proposals]
    return store.put(made, kinds=kinds, today=today, notes={})


def press(db, store, card, ticked, operation=None, *, today=TODAY, **more):
    return apply_card(db, None, store, card, ticked, operation or key(), today=today, **more)


def planned(db):
    return sorted((item.task_id, str(item.planned_date), item.start_time) for item in list_placements(db))


def refused(db, store, card, ticked, match, operation=None, *, error=InvalidInput, **more):
    before = rows(db)
    with pytest.raises(error, match=match):
        press(db, store, card, ticked, operation, **more)
    assert rows(db) == before


def test_twelve_rows_are_saved_with_one_receipt_and_undone_together(db, store):
    tasks = [create_task(db, f"Task {number}") for number in range(12)]
    missed = create_placement(db, tasks[0].id, "2026-12-23")
    before = planned(db)
    proposals = [plan(db, tasks[0], 1, placement_id=missed.id), *[plan(db, task, 1 + number % 5) for number, task in enumerate(tasks[1:])]]
    card, operation = put(store, proposals), key()
    assert planned(db) == before, "a card saves nothing"
    receipt = press(db, store, card, list(range(12)), operation)
    assert receipt["kind"] == "change_list" and receipt["operation_id"] == operation and receipt["undoable"] and not receipt["replayed"]
    with db.read() as conn:
        assert [row["kind"] for row in conn.execute("SELECT kind FROM assistant_actions")] == ["change_list"]
    assert len(receipt["changes"]) == 12
    assert planned(db) == sorted((item["arguments"]["task_id"], item["arguments"]["date"], None) for item in proposals)
    undo_action(db, operation, key())
    assert planned(db) == before


def test_new_tasks_are_created_on_their_days_and_undone(db, store):
    card, operation = put(store, [new(db, "Outline", 1), new(db, "Draft", 2)]), key()
    assert list_tasks(db) == []
    press(db, store, card, [1, 0], operation)
    titles = {task.id: task.title for task in list_tasks(db)}
    assert {(titles[task], when) for task, when, _ in planned(db)} == {("Outline", day(1)), ("Draft", day(2))}
    undo_action(db, operation, key())
    assert list_tasks(db) == [] and planned(db) == []


def test_unticked_rows_are_not_saved(db, store):
    card = put(store, [new(db, "Keep"), new(db, "Skip"), new(db, "Also keep")])
    assert len(press(db, store, card, [0, 2])["changes"]) == 2
    assert {task.title for task in list_tasks(db)} == {"Keep", "Also keep"}


@pytest.mark.parametrize("ticked", [[], [0, 0], [1], [-1], [True], ["0"], None])
def test_ticked_rows_must_be_rows_of_the_card(db, store, ticked):
    refused(db, store, put(store, [new(db, "Only")]), ticked, "Nothing was changed|nothing was changed")


def test_unknown_and_cancelled_cards_are_refused(db, store):
    refused(db, store, key(), [0], "no longer open")
    card = put(store, [new(db, "Only")])
    assert store.discard(card) is True
    refused(db, store, card, [0], "no longer open")
    assert store.discard(card) is False and store.discard(key()) is False


def test_a_card_is_used_once_and_a_retry_gets_the_same_receipt(db, store):
    card, operation = put(store, [new(db, "Outline"), new(db, "Draft")]), key()
    receipt = press(db, store, card, [0, 1], operation)
    refused(db, store, card, [0, 1], "already saved", error=ActionConflict)
    assert store.discard(card) is False  # Closing a saved card must not lose its receipt.
    before = rows(db)
    # The reply was lost and midnight passed: the retry still says what was saved.
    late = press(db, store, card, [0, 1], operation, today=TODAY + timedelta(days=3), recheck=lambda *_: ["Never asked."])
    assert late == {**receipt, "replayed": True} and rows(db) == before
    refused(db, store, card, [0], "different change", operation, error=ActionConflict)
    assert len(list_tasks(db)) == 2


def test_a_retry_gets_its_receipt_after_the_card_left_memory(db, store):
    card, operation = put(store, [new(db, "Outline"), new(db, "Draft")]), key()
    receipt = press(db, store, card, [0, 1], operation)
    for _ in range(MAX_CARDS):
        put(store, [])
    assert store.get(card) is None
    before = rows(db)
    assert press(db, store, card, [0, 1], operation) == {**receipt, "replayed": True}
    assert rows(db) == before and len(list_tasks(db)) == 2
    refused(db, store, card, [0, 1], "no longer open")


def test_a_missing_card_does_not_return_another_kind_of_receipt(db, store):
    operation = key()
    apply_action(db, None, {name: value for name, value in new(db, "Outline").items() if name in ("kind", "arguments", "expected")}, operation)
    refused(db, store, key(), [0], "different change", operation, error=ActionConflict)


def test_cancelling_during_an_apply_waits_and_keeps_the_saved_card(db, store):
    card, operation, cancels = put(store, [new(db, "Outline")]), key(), []
    with ThreadPoolExecutor(1) as pool:

        def recheck(*_):  # Runs while Apply holds the card's lock.
            cancels.append(pool.submit(store.discard, card))
            with pytest.raises(StillWaiting):
                cancels[0].result(timeout=0.2)
            return []

        receipt = press(db, store, card, [0], operation, recheck=recheck)
        assert cancels[0].result(timeout=5) is False
    assert store.get(card) is not None
    assert press(db, store, card, [0], operation) == {**receipt, "replayed": True}
    assert [task.title for task in list_tasks(db)] == ["Outline"]


def test_two_presses_at_once_save_once(db, store):
    card = put(store, [new(db, "Outline")])

    def attempt(_):
        try:
            return press(db, store, card, [0])
        except ActionConflict:
            return None

    with ThreadPoolExecutor(4) as pool:
        saved = [receipt for receipt in pool.map(attempt, range(4)) if receipt]
    assert len(saved) == 1 and [task.title for task in list_tasks(db)] == ["Outline"]


def test_a_card_from_yesterday_is_refused(db, store):
    card = put(store, [new(db, "Outline", 3)], today=TODAY - timedelta(days=1))
    refused(db, store, card, [0], "earlier day.*[Aa]sk again")


@pytest.mark.parametrize("make", [lambda db: plan(db, create_task(db, "Essay"), -1), lambda db: new(db, "Outline", -1)])
def test_a_kept_row_on_a_past_day_is_refused(db, store, make):
    card = put(store, [make(db), new(db, "Fine")])
    refused(db, store, card, [0, 1], "already passed.*[Aa]sk again")
    press(db, store, card, [1])
    assert "Fine" in {task.title for task in list_tasks(db)}


def test_recheck_sees_the_kept_rows_and_can_refuse(db, store):
    card, seen = put(store, [new(db, "Outline"), new(db, "Draft")]), []

    def recheck(reviewed, kept):
        seen.append((reviewed.id, [row["arguments"]["title"] for row in kept]))
        return ["Saturday is full now. Ask again.", "Second."]

    refused(db, store, card, [1], "^Saturday is full now. Ask again.$", recheck=recheck)
    assert seen == [(card, ["Draft"])]
    press(db, store, card, [1], recheck=lambda *_: [])


def test_a_kind_outside_the_card_is_refused(db, store):
    refused(db, store, put(store, [new(db, "Outline")], kinds=frozenset({"assign_task_date"})), [0], "cannot hold that kind")


def test_the_store_refuses_kinds_a_goal_card_cannot_hold(db, store):
    finish = propose_action(db, None, "complete_task", {"task_id": create_task(db, "Essay").id})
    with pytest.raises(ValueError, match="complete_task"):
        put(store, [new(db, "Outline"), finish])
    with pytest.raises(ValueError, match="complete_task"):
        put(store, [new(db, "Outline")], kinds=KINDS | {"complete_task"})


def test_twenty_rows_are_the_most(db, store):
    card = put(store, [new(db, f"Task {number}") for number in range(GOAL_ROWS + 1)])
    refused(db, store, card, list(range(GOAL_ROWS + 1)), "between 1 and 20")
    assert len(press(db, store, card, list(range(GOAL_ROWS)))["changes"]) == GOAL_ROWS == 20


def test_an_old_card_is_refused_but_a_saved_one_still_replays(db):
    now = [0.0]
    store = CardStore(clock=lambda: now[0])
    saved, waiting, operation = put(store, [new(db, "Saved")]), put(store, [new(db, "Waiting")]), key()
    now[0] = CARD_MINUTES * 60.0
    press(db, store, saved, [0], operation)
    now[0] += 1
    refused(db, store, waiting, [0], "no longer open")
    assert press(db, store, saved, [0], operation)["replayed"]


def test_the_card_clock_is_wall_time_and_going_backwards_expires_a_card(db):
    now = [1_000_000.0]
    store = CardStore(clock=lambda: now[0])
    card = put(store, [new(db, "Outline")])
    now[0] -= 1
    refused(db, store, card, [0], "no longer open")
    assert store.discard(card) is False
    assert CardStore()._clock is time.time


def test_the_store_keeps_a_limited_number_of_its_own_copies():
    store, made = CardStore(), [{"kind": "create_task", "arguments": {"title": "A"}}]
    first = store.put(made, kinds=KINDS, today=TODAY, notes={})
    made[0]["arguments"]["title"] = "B"
    assert store.get(first).rows[0]["arguments"]["title"] == "A"
    for _ in range(MAX_CARDS):
        last = store.put(made, kinds=KINDS, today=TODAY, notes={})
    assert store.get(first) is None and store.get(last) is not None


def test_one_changed_task_refuses_the_whole_card(db, store):
    essay, lab = create_task(db, "Essay"), create_task(db, "Lab report")
    card = put(store, [plan(db, essay), plan(db, lab), new(db, "Outline")])
    update_task(db, lab.id, title="Lab report 2")
    refused(db, store, card, [0, 1, 2], "changed after this proposal", error=ActionConflict)


def test_normal_lists_still_hold_five_rows(db):
    proposals = [new(db, f"Task {number}") for number in range(6)]
    with pytest.raises(InvalidInput, match="between 1 and 5"):
        propose_list(db, proposals)
    assert len(propose_list(db, proposals[:5])["arguments"]["changes"]) == 5
    assert len(propose_list(db, proposals, limit=GOAL_ROWS, kinds=KINDS)["arguments"]["changes"]) == 6
    assert list_tasks(db) == []


def test_the_route_applies_replays_and_undoes(db, client, monkeypatch):
    import backend.domain.calendar as calendar
    monkeypatch.setattr(calendar, "application_today", lambda now=None: (TODAY, "America/Los_Angeles"))
    card, operation = put(client.app.state.assistant_cards, [new(db, "Outline"), new(db, "Draft")]), key()
    url, body = f"/api/assistant/cards/{card}/apply", {"rows": [0], "operation_id": operation}
    done = client.post(url, json=body)
    assert done.status_code == 200 and done.json()["kind"] == "change_list" and [task.title for task in list_tasks(db)] == ["Outline"]
    assert client.post(url, json=body).json() == {**done.json(), "replayed": True}
    again = client.post(url, json={**body, "operation_id": key()})
    assert again.status_code == 409 and again.json()["error"]["code"] == "assistant_action_conflict"
    unknown = client.post(f"/api/assistant/cards/{key()}/apply", json={**body, "operation_id": key()})
    assert unknown.status_code == 422 and unknown.json()["error"]["field"] == "card"
    assert client.post(url, json={**body, "extra": 1}).status_code == 422
    undone = client.post(f"/api/assistant/actions/{operation}/undo", json={"undo_operation_id": key()})
    assert undone.status_code == 200 and list_tasks(db) == []


def test_chat_accepts_a_goal():
    assert ChatRequest(model="fixture:local", prompt="Friday", goal={"run": "r", "answer": "a"}).goal == {"run": "r", "answer": "a"}
    assert ChatRequest(model="fixture:local").goal is None
    with pytest.raises(ValidationError):
        ChatRequest(model="fixture:local", goals={})
