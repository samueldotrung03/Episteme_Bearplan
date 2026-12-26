"""Whole-message goals end in one goal card without any model call, and save nothing before Apply."""
from __future__ import annotations

import asyncio
from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient

import backend.domain.calendar as calendar
from backend.app import create_app
from backend.domain import assistant_goals as module
from backend.domain.assistant import AssistantError, AssistantService
from backend.domain.assistant_actions import GOAL_ROWS, ActionConflict, apply_card, undo_action
from backend.domain.assistant_cards import CardStore
from backend.domain.assistant_goals import Goal, parse_days, recheck, recognise
from backend.domain.dayplan import DayPlanService
from backend.domain.errors import InvalidInput
from backend.domain.planning import create_placement, list_placements, set_placement_time
from backend.domain.tasks import create_task, set_task_completion
from backend.domain.timer import TimerService
from tests.test_assistant import rows
from tests.test_assistant_actions import key
from tests.test_assistant_planner import close

LAST_MON, LAST_SUN = date(2026, 2, 23), date(2026, 3, 1)
MON, TUE, WED, THU, FRI, SAT, SUN = (date(2026, 3, day) for day in range(2, 9))
TODAY = WED
WEEK = "Plan my week around my deadlines."
MISSED = "I missed two days. Fix my plan."


class NoModel:
    """Any model call fails the test."""

    async def models(self):
        raise AssertionError("The model was asked.")

    async def check_model(self, model):
        raise AssertionError("The model was asked.")

    async def classify(self, model, messages, schema):
        raise AssertionError("The model was asked.")

    async def chat(self, model, messages, tools):
        raise AssertionError("The model was asked.")


class Unavailable(NoModel):
    """The normal pipeline stops here, which shows that a message was not taken as a goal."""

    async def check_model(self, model):
        raise AssistantError("model_missing", "Missing model", 422)


@pytest.fixture(autouse=True)
def clock(monkeypatch):
    """The calendar's clock: 8:00 on Wednesday, March 4, 2026, until a test sets another time."""
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")
    now = {"at": datetime(2026, 3, 4, 16, tzinfo=UTC)}

    class Fixed(datetime):
        @classmethod
        def now(cls, tz=None):
            return now["at"].astimezone(tz)

    monkeypatch.setattr(calendar, "datetime", Fixed)
    return now


@pytest.fixture
def store():
    return CardStore()


@pytest.fixture
def service(db, store):
    return AssistantService(db, NoModel(), None, cards=store, dayplan=DayPlanService(db))


def ask(service, message, **state):
    """One message. Nothing may be saved by it."""
    before = rows(service.db)
    try:
        return asyncio.run(service.ask("fixture:local", message, {}, **state))
    finally:
        assert rows(service.db) == before


def not_a_goal(service, message, **state):
    service.provider = Unavailable()
    with pytest.raises(AssistantError) as stopped:
        ask(service, message, **state)
    assert stopped.value.code == "model_missing"


def press(service, store, reply, ticked=None, operation=None):
    card = reply["card"]
    return apply_card(service.db, None, store, card["id"], ticked or [row["index"] for row in card["rows"]], operation or key(), today=TODAY,
                      recheck=lambda saved, kept: recheck(service.db, service.dayplan, saved, kept, TODAY))


def planned(db):
    return sorted((item.task_id, str(item.planned_date)) for item in list_placements(db))


def by_title(reply, *titles):
    """The card's rows for these titles, in the order given."""
    return [next(row for row in reply["card"]["rows"] if f'"{title}"' in row["summary"]) for title in titles]


# --------------------------------------------------------------------------- what counts as a goal


@pytest.mark.parametrize("message", [
    WEEK, "plan my week", "Can you organize my week please?", "Sort out my week by due dates", "Plan my deadlines this week",
    "Schedule my week around my deadlines", "Make me a plan for my week"])
def test_a_week_goal(message):
    assert recognise(message, TODAY) == Goal("plan_week")


@pytest.mark.parametrize("message,days", [
    (MISSED, (MON, TUE)), ("I’ve missed 2 days", (MON, TUE)), ("I missed yesterday, redo my plan", (TUE,)),
    ("I skipped the weekend. Help me catch up", (date(2026, 2, 28), LAST_SUN)), ("I lost Monday and Tuesday", (MON, TUE)),
    ("I missed Thursday", (date(2026, 2, 26),)), ("Fix my plan, I missed three days", (LAST_SUN, MON, TUE)),
    ("Fix my plan", None), ("I fell behind. Can you replan my plan?", None), ("I missed a few days. Fix my schedule", None),
    ("I missed 90 days", None)])
def test_a_catch_up_goal(message, days):
    assert recognise(message, TODAY) == Goal("catch_up", days)


@pytest.mark.parametrize("message", [
    "Plan Essay for Tuesday", "Plan my next week", "Plan my week for Biology", "What is planned this week?", "Fix my essay",
    "what did I miss", "what did I miss yesterday?", "I missed the lecture", "I missed yesterday's lecture",
    "I missed two days, move everything to next week", "I missed Monday, move it to Friday", "Carry over the rest of last week",
    "I missed two days, carry over the unfinished work to next week"])
def test_other_messages_go_through_the_normal_pipeline(db, service, message):
    create_task(db, "Essay")
    assert recognise(message, TODAY) is None


@pytest.mark.parametrize("message", ["Plan Essay for Tuesday", "what did I miss yesterday?", "I missed two days, move everything to next week"])
def test_the_service_does_not_start_a_goal_for_them(db, service, message):
    create_task(db, "Essay")
    not_a_goal(service, message)


def test_every_button_answer_is_understood():
    assert [parse_days(answer, TODAY) for _, answer in module.DAYS_CHOICES] == [(TUE,), (MON, TUE), (LAST_SUN, MON, TUE), (MON, TUE)]
    assert parse_days("This week so far", MON) == ()
    assert parse_days("last weekend", SUN) == (date(2026, 2, 28), LAST_SUN) and parse_days("the weekend", SUN) == (SAT,)
    assert parse_days("what is due yesterday", TODAY) is None and parse_days("0 days", TODAY) is None


# --------------------------------------------------------------------------- plan my week


def week_of_work(db):
    full = create_task(db, "Reading", estimate_minutes=470)
    create_placement(db, full.id, WED)  # Ten minutes are left today.
    thesis = create_task(db, "Thesis", deadline=THU)
    return {"report": create_task(db, "Report", deadline=MON, estimate_minutes=45),
            "draft": create_task(db, "Draft", parent_id=thesis.id),
            "essay": create_task(db, "Essay", deadline=FRI, estimate_minutes=60),
            "lab": create_task(db, "Lab", deadline=FRI, estimate_minutes=440),
            "later": create_task(db, "Later", deadline=date(2026, 3, 20))}


def test_a_week_plan_respects_deadlines_and_free_time(db, service, store):
    tasks = week_of_work(db)
    reply = ask(service, WEEK)
    card = reply["card"]
    assert reply["answer"] == "Ready to review: 4 changes. Nothing has changed yet."
    assert reply["proposals"] == [] and reply["replaces"] is False and reply["route"] == {"intent": "plan_week", "agents": ["goals"]}
    assert reply["goal"]["kind"] == "plan_week" and set(reply["goal"]) == {"run", "kind"}
    assert (card["kind"], card["title"], card["undoable"]) == ("goal_card", "Plan for Mar 4 – Mar 10", True)
    assert [row["index"] for row in card["rows"]] == [0, 1, 2, 3]
    report, draft, essay, lab = by_title(reply, "Report", "Draft", "Essay", "Lab")
    assert [row["day"] for row in (report, draft, essay, lab)] == ["2026-03-05", "2026-03-05", "2026-03-05", "2026-03-06"]
    assert [row["late"] for row in (report, draft, essay, lab)] == [True, False, False, False]
    assert draft["no_estimate"] and not essay["no_estimate"] and draft["project_name"]
    assert all(row["moved_from"] is None and row["suggested"] is False for row in card["rows"])
    assert len(card["notes"]["late"]) == 1 and "“Report” is due Mon, Mar 2" in card["notes"]["late"][0]
    assert card["notes"]["did_not_fit"] == card["notes"]["left"] == [] and card["notes"]["google"] is False
    assert set(card["notes"]) == {"late", "did_not_fit", "left", "google", "undo"}
    saved = store.get(card["id"])
    assert {row["kind"] for row in saved.rows} == {"assign_task_date"} == saved.kinds and saved.today == TODAY
    assert tasks["later"].id not in {row["arguments"]["task_id"] for row in saved.rows}


def test_a_late_task_names_where_its_deadline_comes_from(db, service):
    thesis = create_task(db, "Thesis", deadline=MON)
    create_task(db, "Draft", parent_id=thesis.id)
    [note] = ask(service, WEEK)["card"]["notes"]["late"]
    assert "“Draft”" in note and "from “Thesis”" in note


def test_a_week_plan_works_without_a_model(db, service):
    create_task(db, "Essay", deadline=FRI)
    service.provider = Unavailable()
    assert len(ask(service, WEEK)["card"]["rows"]) == 1


def test_nothing_to_plan_gives_no_card(db, service):
    create_task(db, "Someday")
    reply = ask(service, WEEK)
    assert reply["answer"].startswith("There is nothing to plan") and "card" not in reply and "goal" not in reply


def test_work_longer_than_a_day_is_named_without_a_card(db, service):
    create_task(db, "Marathon", deadline=FRI, estimate_minutes=600)
    reply = ask(service, WEEK)
    assert "card" not in reply and "“Marathon” takes 600 minutes" in reply["answer"]


def test_at_most_twenty_rows_and_the_rest_is_named(db, service):
    for number in range(GOAL_ROWS + 2):
        create_task(db, f"Task {number:02}", deadline=FRI, estimate_minutes=5)
    card = ask(service, WEEK)["card"]
    assert len(card["rows"]) == GOAL_ROWS and len(card["notes"]["did_not_fit"]) == 2


def test_only_the_rest_of_today_is_used(db, service, clock):
    create_task(db, "Essay", deadline=THU, estimate_minutes=60)
    clock["at"] = datetime(2026, 3, 5, 0, 30, tzinfo=UTC)  # 16:30 on Wednesday: half an hour is left.
    assert ask(service, WEEK)["card"]["rows"][0]["day"] == "2026-03-05"


def test_a_row_that_cannot_be_prepared_is_left_and_named(db, service, monkeypatch):
    create_task(db, "Essay", deadline=FRI)
    create_task(db, "Lab", deadline=FRI)
    real = module._proposal

    def failing(database, row):
        if row.item.title == "Lab":
            raise InvalidInput("task_id", "It cannot be planned.")
        return real(database, row)

    monkeypatch.setattr(module, "_proposal", failing)
    card = ask(service, WEEK)["card"]
    assert len(card["rows"]) == 1 and card["notes"]["left"] == ["“Lab” could not be prepared: It cannot be planned."]


def test_a_plan_that_fails_its_check_is_not_offered(db, service, monkeypatch):
    create_task(db, "Essay", deadline=FRI)
    monkeypatch.setattr(module, "check", lambda *_, **__: ["Friday is too full.", "Second."])
    reply = ask(service, WEEK)
    assert reply["answer"].startswith("The plan could not be built: Friday is too full.") and "card" not in reply


# --------------------------------------------------------------------------- catching up


def test_missed_work_of_the_open_week_is_moved(db, service, store):
    task = create_task(db, "Reading")
    placement = create_placement(db, task.id, MON)
    reply = ask(service, MISSED)
    [row] = reply["card"]["rows"]
    assert reply["card"]["title"] == "Catch-up plan" and reply["goal"]["kind"] == "catch_up"
    assert (row["day"], row["moved_from"]) == ("2026-03-04", "2026-03-02")
    assert reply["answer"].startswith("Ready to review: 1 change. Nothing has changed yet.") and "takes it off the day" in reply["answer"]
    assert store.get(reply["card"]["id"]).rows[0]["arguments"]["placement_id"] == placement.id


def test_missed_work_of_a_closed_week_gets_a_new_day(db, service, store):
    task = create_task(db, "Reading")
    create_placement(db, task.id, LAST_SUN)
    close(db, LAST_MON)
    reply = ask(service, "I missed three days. Fix my plan.")
    [row] = reply["card"]["rows"]
    assert row["moved_from"] is None and row["day"] == "2026-03-04" and "takes it off" not in reply["answer"]
    assert store.get(reply["card"]["id"]).rows[0]["arguments"].get("placement_id") is None


def test_only_the_named_days_are_caught_up(db, service):
    for title, day in (("Reading", MON), ("Essay", TUE)):
        create_placement(db, create_task(db, title).id, day)
    [row] = ask(service, "I missed Monday. Fix my plan.")["card"]["rows"]
    assert row["moved_from"] == "2026-03-02"


def test_a_missed_task_with_a_start_time_stays_and_is_named(db, service):
    timed, plain = create_task(db, "Lecture"), create_task(db, "Reading")
    set_placement_time(db, create_placement(db, timed.id, MON).id, "10:00")
    reply = ask(service, MISSED)
    assert "card" not in reply and "“Lecture” has a fixed start time" in reply["answer"]
    create_placement(db, plain.id, TUE)
    card = ask(service, MISSED)["card"]
    assert len(card["rows"]) == 1
    assert card["notes"]["left"] == ["“Lecture” has a fixed start time or is locked, so it stays on Mon, Mar 2."]


def test_a_second_missed_day_stays_on_its_day(db, service):
    task = create_task(db, "Reading")
    create_placement(db, task.id, MON)
    create_placement(db, task.id, TUE)
    card = ask(service, MISSED)["card"]
    assert [row["moved_from"] for row in card["rows"]] == ["2026-03-02"]
    assert "stays on Tue, Mar 3" in card["notes"]["left"][0]


def test_nothing_missed_gives_no_card(service):
    reply = ask(service, MISSED)
    assert reply["answer"].startswith("There is nothing to catch up") and "card" not in reply


# --------------------------------------------------------------------------- the question


def question(service, message="Fix my plan"):
    reply = ask(service, message)
    assert reply["goal"]["asks"] == "days" and reply["goal"]["kind"] == "catch_up" and "card" not in reply
    return reply


def test_a_button_answer_continues_the_run_from_its_answer_and_not_the_label(db, service):
    create_placement(db, create_task(db, "Reading").id, MON)
    asked = question(service)
    assert [choice["label"] for choice in asked["choices"]] == ["Yesterday", "The last 2 days", "The last 3 days", "This week so far"]
    state = {"run": asked["goal"]["run"], "answer": asked["choices"][1]["goal_answer"]}
    # The label is ignored: "Yesterday" alone would find nothing on Monday.
    reply = ask(service, "Yesterday", goal=state)
    assert reply["card"]["rows"][0]["moved_from"] == "2026-03-02"
    assert "no longer open" in ask(service, "The last 2 days", goal=state)["answer"]


def test_a_typed_answer_continues_the_last_question(db, service):
    create_placement(db, create_task(db, "Reading").id, MON)
    question(service)
    assert len(ask(service, "the last two days")["card"]["rows"]) == 1


def test_another_message_drops_the_question(db, service):
    asked = question(service)
    not_a_goal(service, "Which books should I read?")
    not_a_goal(service, "the last two days")
    assert "no longer open" in ask(service, "Yesterday", goal={"run": asked["goal"]["run"], "answer": "yesterday"})["answer"]


def test_an_unclear_button_answer_asks_again(service):
    asked = question(service)
    again = ask(service, "?", goal={"run": asked["goal"]["run"], "answer": "whenever"})
    assert again["goal"]["asks"] == "days" and again["goal"]["run"] != asked["goal"]["run"]


def test_open_questions_are_limited(service):
    first = question(service)["goal"]["run"]
    service._goals._last = None  # As if the first question belonged to another chat.
    for _ in range(module.MAX_RUNS + 5):
        service._goals._begin(Goal("catch_up"), TODAY)
    assert len(service._goals._runs) == module.MAX_RUNS and first not in service._goals._runs


# --------------------------------------------------------------------------- an open card


def test_cancel_discards_the_open_card(db, service, store):
    create_task(db, "Essay", deadline=FRI)
    made = ask(service, WEEK)
    reply = ask(service, "never mind", goal={"card": made["card"]["id"]})
    assert reply["answer"] == "OK, cancelled. Nothing was changed." and reply["replaces"] is True
    with pytest.raises(InvalidInput, match="no longer open"):
        press(service, store, made)


def test_cancel_after_apply_does_not_claim_that_nothing_changed(db, service, store):
    create_task(db, "Essay", deadline=FRI)
    made, operation = ask(service, WEEK), key()
    press(service, store, made, operation=operation)
    reply = ask(service, "cancel", goal={"card": made["card"]["id"]})
    assert "already saved" in reply["answer"] and reply["replaces"] is False
    assert press(service, store, made, operation=operation)["replayed"]


def test_a_new_goal_replaces_the_open_card(db, service, store):
    create_task(db, "Essay", deadline=FRI)
    first = ask(service, WEEK)
    second = ask(service, WEEK, goal={"card": first["card"]["id"]})
    assert second["replaces"] is True and store.get(first["card"]["id"]) is None and store.get(second["card"]["id"]) is not None
    third = question_with_card(service, second)
    assert third["replaces"] is True and store.get(second["card"]["id"]) is None


def question_with_card(service, reply):
    return ask(service, "Fix my plan", goal={"card": reply["card"]["id"]})


def test_another_message_leaves_the_card_open(db, service, store):
    create_task(db, "Essay", deadline=FRI)
    card = ask(service, WEEK)["card"]["id"]
    not_a_goal(service, "Which books should I read?", goal={"card": card})
    assert store.get(card) is not None


# --------------------------------------------------------------------------- apply


def test_apply_saves_the_rows_and_one_undo_restores_them(db, service, store):
    missed, due = create_task(db, "Reading"), create_task(db, "Essay")
    create_placement(db, missed.id, MON)
    create_placement(db, due.id, TUE)
    before, operation = planned(db), key()
    receipt = press(service, store, ask(service, MISSED), operation=operation)
    assert receipt["kind"] == "change_list" and len(receipt["changes"]) == 2
    assert planned(db) == sorted([(missed.id, "2026-03-04"), (due.id, "2026-03-04")])
    undo_action(db, operation, key())
    assert planned(db) == before


def refused(service, store, reply, match):
    before = rows(service.db)
    with pytest.raises(ActionConflict, match=match):
        press(service, store, reply)
    assert rows(service.db) == before


def test_recheck_refuses_a_day_that_filled_up(db, service, store):
    create_task(db, "Essay", deadline=FRI, estimate_minutes=60)
    reply = ask(service, WEEK)
    create_placement(db, create_task(db, "Exam", estimate_minutes=450).id, WED)
    refused(service, store, reply, "Wed, Mar 4 no longer has room")


def test_recheck_refuses_a_finished_task_and_a_day_it_is_already_planned_on(db, service, store):
    essay, lab = create_task(db, "Essay", deadline=FRI), create_task(db, "Lab", deadline=FRI)
    first = ask(service, WEEK)
    create_placement(db, lab.id, WED)
    refused(service, store, first, "“Lab” is already planned on Wed, Mar 4")
    second = ask(service, WEEK)
    set_task_completion(db, essay.id, True)
    refused(service, store, second, "no longer an open task")


def test_time_spent_reading_the_card_does_not_use_up_today(db, service, store, clock):
    create_task(db, "Essay", deadline=WED, estimate_minutes=60)
    clock["at"] = datetime(2026, 3, 5, 0, 0, tzinfo=UTC)  # 16:00: exactly an hour is left.
    reply = ask(service, WEEK)
    assert reply["card"]["rows"][0]["day"] == "2026-03-04"
    clock["at"] = datetime(2026, 3, 5, 0, 10, tzinfo=UTC)
    assert len(press(service, store, reply)["changes"]) == 1


# --------------------------------------------------------------------------- the rest of the assistant


def test_one_part_of_a_list_never_starts_a_goal(db, service):
    create_task(db, "Essay", deadline=FRI)
    service.provider = Unavailable()
    for part in ("Plan my week", MISSED):
        with pytest.raises(AssistantError) as stopped:  # Called as _several calls it for each part.
            asyncio.run(service._pipeline("fixture:local", part, {}, None, None, None, new_title=None))
        assert stopped.value.code == "model_missing"


def test_goals_are_off_without_the_day_plan(db):
    create_task(db, "Essay", deadline=FRI)
    not_a_goal(AssistantService(db, NoModel()), WEEK)


@pytest.mark.parametrize("message,agent", [("What am I tracking?", "track"), ("What's in my inbox?", "inbox"), ("Quiz me", "study")])
def test_other_direct_answers_still_get_their_messages(db, store, message, agent):
    service = AssistantService(db, NoModel(), TimerService(db), cards=store, dayplan=DayPlanService(db))
    assert ask(service, message)["route"]["agents"] == [agent]


def test_a_malformed_goal_is_refused(service):
    with pytest.raises(AssistantError) as refusal:
        ask(service, WEEK, goal={"run": 5})
    assert refusal.value.status == 422


def test_the_routes_plan_check_again_and_apply(db):
    client = TestClient(create_app(db, assistant_provider=NoModel()), base_url="http://127.0.0.1:8765")
    essay = create_task(db, "Essay", deadline=FRI, estimate_minutes=60)

    def chat(**body):
        answer = client.post("/api/assistant/chat", json={"model": "fixture:local", **body})
        assert answer.status_code == 200, answer.text
        return answer.json()

    def apply(card):
        return client.post(f"/api/assistant/cards/{card}/apply", json={"rows": [0], "operation_id": key()})

    first = chat(prompt=WEEK)["card"]["id"]
    create_placement(db, create_task(db, "Exam", estimate_minutes=450).id, WED)
    full = apply(first)
    assert full.status_code == 409 and "no longer has room" in full.json()["error"]["message"]
    second = chat(prompt=WEEK, goal={"card": first})
    assert second["replaces"] is True and second["card"]["rows"][0]["day"] == "2026-03-05"
    assert apply(second["card"]["id"]).status_code == 200
    assert (essay.id, "2026-03-05") in planned(db)
