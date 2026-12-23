"""Inbox questions and changes from chat: recognised by code, saved only on Apply."""
import asyncio
from datetime import date, timedelta
from uuid import uuid4

import pytest

from backend.domain.assistant import AssistantService
from backend.domain.assistant_actions import apply_action
from backend.domain.calendar import application_today
from backend.domain.errors import InvalidInput
from backend.domain.inbox import create_item, decide_item, list_items
from backend.domain.projects import create_project
from backend.domain.tasks import create_task, list_tasks
from backend.domain.timer import TimerService
from tests.test_assistant import FakeProvider, rows
from tests.test_assistant_track import NoModel


@pytest.fixture
def today():
    return application_today()[0]


@pytest.fixture
def items(db, today):
    """Newest first in the Inbox: Lab note, then Reading list."""
    reading = create_item(db, str(uuid4()), "Reading list for History", today=today)
    lab = create_item(db, str(uuid4()), "Lab note: bring goggles", today=today)
    return {"reading": reading, "lab": lab}


def ask(db, message, focus=None, provider=None, **extra):
    before = rows(db)
    reply = asyncio.run(AssistantService(db, provider or NoModel()).ask("fixture:local", message, focus=focus, **extra))
    assert rows(db) == before, "asking must not change anything"
    return reply


def on(*items):
    return {"area": "inbox", "ids": [item.id for item in items]}


def card(reply, kind):
    assert [p["kind"] for p in reply["proposals"]] == [kind], reply["answer"]
    return reply["proposals"][0]


def apply(db, proposal, key=None):
    return apply_action(db, None, proposal, key or str(uuid4()))


def status(db, item, today):
    return next(row for row in list_items(db, today=today).items if row.id == item.id)


@pytest.mark.parametrize("message", ["What's in my inbox?", "show my inbox", "is there anything new in my inbox", "how many items are in my inbox", "inbox"])
def test_list_shows_open_items_in_order(db, items, message):
    reply = ask(db, message)
    assert reply["kind"] == "answer" and "2 items" in reply["answer"]
    assert reply["answer"].index("1. Lab note") < reply["answer"].index("2. Reading list")
    assert reply["focus"] == on(items["lab"], items["reading"]) and reply["recent"] == []


def test_empty_inbox_and_set_aside_items_are_counted(db, items, today):
    for item in items.values():
        decide_item(db, item.id, str(uuid4()), 1, "park", today=today)
    reply = ask(db, "what's in my inbox")
    assert "nothing open" in reply["answer"] and "2 items are set aside" in reply["answer"] and reply["focus"] is None


@pytest.mark.parametrize("message, text", [
    ("save buy goggles to my inbox", "buy goggles"),
    ("Save this to Inbox: Email Prof. Lee about lab 3, due Friday", "Email Prof. Lee about lab 3, due Friday"),
    ("add “call the dentist” to my inbox", "call the dentist"),
    ("inbox: idea for the essay / intro", "idea for the essay / intro"),
    ("can you put milk in my inbox please", "milk"),
])
def test_save_waits_for_apply_and_replays(db, today, message, text):
    proposal = card(ask(db, message), "inbox_save")
    assert proposal["summary"] == f'Save to Inbox: "{text}"' and proposal["undoable"] is False
    key = str(uuid4())
    first, again = apply(db, proposal, key), apply(db, proposal, key)
    assert [item.text for item in list_items(db, today=today).items] == [text]
    assert first["focus"] == again["focus"] and first["operation_id"] == key


def test_save_without_text_asks(db):
    for message in ("put this in my inbox", "save this to inbox", "add something to my inbox"):
        reply = ask(db, message)
        assert not reply["proposals"] and "What should I save" in reply["answer"]


@pytest.mark.parametrize("message", ["add a task Milk in Inbox", "add milk in Inbox", "move Essay to inbox", "what tasks are in Inbox", "what is due in inbox"])
def test_the_project_named_inbox_still_belongs_to_tasks(db, message):
    from backend.domain.assistant_inbox import inbox_reply
    assert inbox_reply(db, message, None, [], date(2026, 12, 22)) is None


def test_make_it_a_task_with_days(db, items, today):
    plan, due = today + timedelta(days=2), today + timedelta(days=5)
    history = create_project(db, "History")
    reply = ask(db, f"make it a task called Pack goggles in History due {due} for {plan}", on(items["lab"]))
    proposal = card(reply, "inbox_task")
    assert proposal["arguments"] == {"item_id": items["lab"].id, "title": "Pack goggles", "project_id": history.id,
                                     "deadline": due.isoformat(), "planned_date": plan.isoformat()}
    assert "Pack goggles" in proposal["summary"] and "in History" in proposal["summary"] and str(due) in proposal["summary"]
    result = apply(db, proposal)
    task = next(task for task in list_tasks(db) if task.title == "Pack goggles")
    assert result["task"]["id"] == task.id and status(db, items["lab"], today).status == "linked"


@pytest.mark.parametrize("message", ["make it a task", "turn that into a task", "make the lab note a task", "add it as a task"])
def test_make_a_task_uses_the_item_text(db, items, message):
    proposal = card(ask(db, message, on(items["lab"])), "inbox_task")
    assert proposal["arguments"] == {"item_id": items["lab"].id, "title": "Lab note: bring goggles"}


@pytest.mark.parametrize("words, which", [("2", "reading"), ("the second one", "reading"), ("item 1", "lab"), ("the last one", "reading"), ("#2", "reading")])
def test_numbers_mean_the_list_just_shown(db, items, words, which):
    both = on(items["lab"], items["reading"])
    assert card(ask(db, f"dismiss {words}", both), "inbox_dismiss")["arguments"] == {"item_id": items[which].id}


def test_it_after_a_list_asks_which(db, items):
    reply = ask(db, "make it a task", on(items["lab"], items["reading"]))
    assert not reply["proposals"] and "Which one" in reply["answer"] and "2. Reading list" in reply["answer"]
    reply = ask(db, "dismiss 7", on(items["lab"]))
    assert not reply["proposals"] and "no item 7" in reply["answer"]


def test_bring_back_on_a_day_and_reopen(db, items, today):
    later = today + timedelta(days=3)
    proposal = card(ask(db, f"bring it back on {later}", on(items["lab"])), "inbox_defer")
    assert proposal["arguments"] == {"item_id": items["lab"].id, "until": later.isoformat()}
    apply(db, proposal)
    assert status(db, items["lab"], today).status == "deferred"
    apply(db, card(ask(db, "bring back the lab note"), "inbox_reopen"))
    assert status(db, items["lab"], today).status == "open"


def test_bring_back_needs_a_later_day(db, items):
    for message, words in (("bring it back", "Which day"), ("bring it back today", "after today"), ("snooze it until someday", "Which day")):
        reply = ask(db, message, on(items["lab"]))
        assert not reply["proposals"] and words in reply["answer"], reply["answer"]


@pytest.mark.parametrize("message, kind, after", [
    ("dismiss the reading list", "inbox_dismiss", "dismissed"), ("park the reading list", "inbox_park", "parked"),
    ("remove the reading list from my inbox", "inbox_dismiss", "dismissed")])
def test_dismiss_and_park(db, items, today, message, kind, after):
    apply(db, card(ask(db, message), kind))
    assert status(db, items["reading"], today).status == after


def test_a_changed_item_refuses_the_old_card(db, items, today):
    proposal = card(ask(db, "dismiss it", on(items["lab"])), "inbox_dismiss")
    decide_item(db, items["lab"].id, str(uuid4()), 1, "edit", text="Something else", today=today)
    before = rows(db)
    with pytest.raises(InvalidInput):
        apply(db, proposal)
    assert rows(db) == before


def test_tampered_cards_are_refused(db, items):
    proposal = card(ask(db, "dismiss it", on(items["lab"])), "inbox_dismiss")
    for bad in ({**proposal, "expected": {"items": {}}}, {**proposal, "arguments": {"item_id": items["lab"].id, "extra": 1}},
                {**proposal, "arguments": {}}, {**proposal, "expected": {"items": {items["reading"].id: 1}}}):
        before = rows(db)
        with pytest.raises(InvalidInput):
            apply(db, bad)
        assert rows(db) == before


def test_a_used_or_past_item_is_blocked_before_a_card(db, items, today):
    decide_item(db, items["lab"].id, str(uuid4()), 1, "create", title="Goggles", today=today)
    reply = ask(db, "make it a task", on(items["lab"]))
    assert reply["kind"] == "blocked" and "final decision" in reply["answer"]
    reply = ask(db, "make the reading list a task due 2020-01-01")
    assert reply["kind"] == "blocked" and not reply["proposals"]


def test_two_matches_are_listed_and_unknown_words_are_said(db, items, today):
    create_item(db, str(uuid4()), "Lab note about safety", today=today)
    reply = ask(db, "dismiss lab note")
    assert not reply["proposals"] and "1. " in reply["answer"] and len(reply["focus"]["ids"]) == 2
    assert "no Inbox item called “zebra”" in ask(db, "dismiss zebra")["answer"]


def test_leftover_words_are_not_dropped(db, items):
    reply = ask(db, "make it a task and email Ana", on(items["lab"]))
    assert not reply["proposals"] and "and email Ana" in reply["answer"]


@pytest.mark.parametrize("message", ["bring back essay on friday", "reopen essay", "snooze essay until friday"])
def test_a_named_task_wins_when_the_wording_fits_both(db, today, message):
    from backend.domain.assistant_inbox import inbox_reply
    create_item(db, str(uuid4()), "Essay ideas", today=today)
    create_task(db, "Essay")
    assert inbox_reply(db, message, None, list_tasks(db), today) is None


def test_hostile_focus_from_the_page(db, items):
    from backend.domain.assistant import AssistantError
    reply = ask(db, "dismiss it", {"area": "inbox", "ids": ["nope"]}, FakeProvider(routes=[{"intent": "other"}]))
    assert not reply["proposals"]
    with pytest.raises(AssistantError):
        ask(db, "dismiss it", {"area": "secrets", "ids": ["x"]})


def test_focus_ends_when_the_chat_moves_on(db, items):
    create_task(db, "Quiz prep")
    assert ask(db, "thanks", on(items["lab"]))["focus"] == on(items["lab"])
    service = AssistantService(db, NoModel(), TimerService(db))
    moved = asyncio.run(service.ask("fixture:local", "what am I tracking?", focus=on(items["lab"])))
    assert moved["focus"] is None


@pytest.mark.parametrize("message", ["dismiss all", "dismiss 1 and 2", "clear my inbox", "delete everything in my inbox", "dismiss 1, 2", "remove both"])
def test_only_one_item_changes_at_a_time(db, items, message):
    reply = ask(db, message, on(items["lab"], items["reading"]))
    assert not reply["proposals"] and "one Inbox item at a time" in reply["answer"] and "1. Lab note" in reply["answer"]
