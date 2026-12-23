"""Morning email end to end against a pretend Gmail and a pretend model."""
import json
import threading
import time
from datetime import UTC, date, datetime, timedelta
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import urlopen
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.domain.assistant import AssistantError
from backend.domain.inbox import decide_item, list_items
from backend.domain.tasks import list_tasks
from backend.platform import gmail, google
from tests.fake_mail import CLIENT, FakeGoogle, FakeModel, exchange, sign_in

EIGHT = datetime(2026, 12, 23, 16, 0, tzinfo=UTC)  # 8:00 in Berkeley
LAB = {"title": "Submit the lab report", "quote": "Submit the lab report by Friday", "date_text": "Friday"}
TEXT = "Hello all. Submit the lab report by Friday. BODY-CANARY"
ORIGIN = {"Origin": "http://127.0.0.1:8765"}


class World:
    def __init__(self, db, monkeypatch):
        self.db, self.google, self.model, self.now = db, FakeGoogle(), FakeModel({"lab report": [LAB]}), EIGHT
        monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")
        monkeypatch.setattr(google, "_OPENER", self.google)
        monkeypatch.setattr(google, "_post_form", exchange)
        self.restart()

    def restart(self):
        self.app = create_app(self.db, assistant_provider=self.model)
        self.mail = self.app.state.mail
        self.mail._now = lambda: self.now
        self.client = TestClient(self.app, base_url="http://127.0.0.1:8765")

    @property
    def berkeley(self):
        return self.google.boxes["berkeley"]

    @property
    def personal(self):
        return self.google.boxes["personal"]

    def items(self):
        return list_items(self.db, today=self.now.date()).items

    def box(self, name="berkeley"):
        return next(box for box in self.client.get("/api/mail/state").json()["mailboxes"] if box["mailbox"] == name)

    def stored(self):
        with self.db.read() as conn:
            return "\n".join(conn.iterdump())


@pytest.fixture
def world(db, monkeypatch):
    return World(db, monkeypatch)


def test_a_morning_check_fills_the_inbox_and_writes_no_task(world):
    sign_in("berkeley")
    world.berkeley.add("m1", "Lab 3", TEXT)
    world.mail.check_due()
    (item,) = world.items()
    assert item.text == "Submit the lab report" and item.status == "open"
    assert item.mail.model_dump() == {
        "mailbox": "berkeley", "subject": "Lab 3", "sender": "berkeley.edu", "received": date(2026, 12, 23),
        "quote": "Submit the lab report by Friday", "due": date(2026, 12, 25),
        "link": "https://mail.google.com/mail/?authuser=student%40berkeley.edu#all/m1"}
    assert list_tasks(world.db) == []
    assert "BODY-CANARY" not in world.stored() and "prof@" not in world.stored()
    assert world.box()["last_success_at"] and world.box()["error"] is None


def test_it_waits_for_seven_and_reads_once_a_day(world):
    sign_in("berkeley")
    world.now = EIGHT - timedelta(hours=1, minutes=1)
    world.mail.check_due()
    assert world.berkeley.requests == []
    world.now = EIGHT - timedelta(hours=1)
    world.mail.check_due()
    first = len(world.berkeley.requests)
    assert first
    world.restart()
    world.now = EIGHT + timedelta(hours=9)
    world.mail.check_due()
    assert len(world.berkeley.requests) == first
    world.now = EIGHT + timedelta(days=1)
    world.mail.check_due()
    assert len(world.berkeley.requests) > first


def test_a_check_before_seven_does_not_replace_the_morning_one(world):
    sign_in("berkeley")
    world.now = EIGHT - timedelta(hours=3)
    world.mail.request_check(["berkeley"])
    world.mail.check_due()
    first = len(world.berkeley.requests)
    world.now = EIGHT
    world.mail.check_due()
    assert first and len(world.berkeley.requests) > first


def test_nothing_is_requested_without_a_sign_in(world):
    world.mail.request_check()
    world.mail.check_due()
    assert world.berkeley.requests == world.personal.requests == []


def test_an_email_is_suggested_once_even_after_it_is_dismissed(world):
    sign_in("berkeley")
    world.berkeley.add("m1", "Lab 3", TEXT)
    world.mail.check_due()
    item = world.items()[0]
    decide_item(world.db, item.id, str(uuid4()), item.revision, "dismiss", today=world.now.date())
    world.now += timedelta(days=1)
    world.mail.check_due()
    assert [entry.status for entry in world.items()] == ["dismissed"] and len(world.model.seen) == 1


@pytest.mark.parametrize("header", ["<same@list>", None])
def test_the_same_email_in_both_mailboxes_is_shown_once(world, header):
    for name, box in world.google.boxes.items():
        sign_in(name)
        box.add(f"m-{name}", "Lab 3", TEXT, header_id=header)
    world.mail.check_due()
    assert len(world.items()) == 1


def test_a_weekly_reminder_with_the_same_words_is_new_each_week(world):
    sign_in("berkeley")
    world.berkeley.add("m1", "Lab", TEXT, when=EIGHT - timedelta(days=7))
    world.berkeley.add("m2", "Lab", TEXT, when=EIGHT)
    world.mail.check_due()
    assert {item.mail.due for item in world.items()} == {date(2026, 12, 25), date(2026, 12, 18)}


def test_a_missing_label_says_how_to_make_one_and_is_found_later(world):
    sign_in("berkeley")
    world.berkeley.labels = {}
    world.mail.check_due()
    assert "no label called BearPlans" in world.box()["error"]
    before = len(world.berkeley.requests)
    world.mail.check_due()
    assert len(world.berkeley.requests) == before  # not hammered
    world.berkeley.labels = {"BearPlans": "Label_7"}
    world.now += timedelta(minutes=15)
    world.mail.check_due()
    assert world.box()["error"] is None and world.box()["last_success_at"]


def test_an_ended_sign_in_asks_for_a_new_one_and_stops_asking_google(world):
    sign_in("berkeley")
    world.berkeley.fail = (401, "authError")
    world.mail.check_due()
    assert world.box()["needs_sign_in"] and "Sign in again" in world.box()["error"]
    before = len(world.berkeley.requests)
    world.now += timedelta(days=1)
    world.mail.check_due()
    assert len(world.berkeley.requests) == before


def test_without_the_model_nothing_is_marked_read(world):
    sign_in("berkeley")
    world.berkeley.add("m1", "Lab 3", TEXT)
    world.model.error = AssistantError("ollama_unavailable", "x")
    world.mail.check_due()
    assert "Open Ollama" in world.box()["error"] and world.items() == []
    world.model.error, world.model.names = None, ["llama3:8b"]
    world.now += timedelta(minutes=16)
    world.mail.check_due()
    assert "qwen3:8b" in world.box()["error"]
    world.model.names = ["qwen3:8b"]
    world.now += timedelta(minutes=16)
    world.mail.check_due()
    assert len(world.items()) == 1 and world.box()["error"] is None


def test_an_email_the_model_cannot_handle_is_still_shown(world):
    sign_in("berkeley")
    world.model.answers = {"ODD": AssistantError("ollama_response", "x"), "lab report": [LAB]}
    world.berkeley.add("m1", "Strange", "ODD")
    world.berkeley.add("m2", "Lab 3", TEXT)
    world.mail.check_due()
    assert {item.text for item in world.items()} == {"Check this email: Strange", "Submit the lab report"}
    assert next(item for item in world.items() if item.text.startswith("Check")).mail.quote == ""


def test_three_timeouts_end_in_a_plain_reminder(world):
    sign_in("berkeley")
    world.model.answers = {"slow": AssistantError("assistant_timeout", "x")}
    world.berkeley.add("m1", "Slow one", "slow")
    for turn in range(3):
        assert world.items() == []
        world.mail.check_due()
        world.now += timedelta(minutes=16)
    assert [item.text for item in world.items()] == ["Check this email: Slow one"] and world.box()["error"] is None


def test_a_malformed_email_does_not_hold_up_the_rest(world):
    sign_in("berkeley")
    world.berkeley.add("m1", "x", "x")
    world.berkeley.messages["m1"]["internalDate"] = "never"
    world.berkeley.add("m2", "Lab 3", TEXT)
    world.mail.check_due()
    assert {item.text for item in world.items()} == {"Check this email: no subject", "Submit the lab report"}


def test_a_disconnect_during_a_check_saves_nothing_more(world):
    sign_in("berkeley")
    world.berkeley.add("m1", "Lab 3", TEXT)
    classify = world.model.classify

    async def slow(*args, **limits):
        world.mail.disconnect("berkeley", delete=False)
        return await classify(*args, **limits)

    world.model.classify = slow
    world.mail.check_due()
    assert world.items() == [] and not world.box()["connected"] and world.box()["address"] is None


def test_closing_during_a_check_saves_nothing_more(world):
    sign_in("berkeley")
    world.berkeley.add("m1", "Lab 3", TEXT)
    classify = world.model.classify

    async def closing(*args, **limits):
        world.mail._stop.set()
        return await classify(*args, **limits)

    world.model.classify = closing
    world.mail.check_due()
    assert world.items() == []
    world.model.classify = classify
    world.restart()
    world.mail.check_due()
    assert len(world.items()) == 1


def disconnect(world, delete, name="berkeley"):
    return world.client.post(f"/api/mail/{name}/disconnect", json={"delete_suggestions": delete}, headers=ORIGIN)


def test_disconnect_cancels_access_and_keeps_suggestions_without_a_link(world, revoked_tokens):
    sign_in("berkeley")
    sign_in("personal")
    world.berkeley.add("m1", "Lab 3", TEXT)
    world.mail.check_due()
    reply = disconnect(world, False)
    assert reply.json()["revoked"] is True and revoked_tokens == ["refresh-berkeley"]
    assert not gmail.mail_token_file("berkeley").exists() and world.box("personal")["connected"]
    (item,) = world.items()
    assert item.mail.quote and item.mail.link is None
    sign_in("berkeley")
    world.mail.check_due()
    assert len(world.items()) == 1  # Reconnecting does not repeat it.


def test_disconnect_can_delete_what_the_user_has_not_used(world):
    sign_in("berkeley")
    names = ["Used", "Reworded", "Dismissed", "Untouched"]
    world.model.answers = {name: [{"title": f"{name} task", "quote": name, "date_text": ""}] for name in names}
    for name in names:
        world.berkeley.add(name, f"Subject {name}", name)
    world.mail.check_due()
    by_text = {item.text: item for item in world.items()}

    def decide(name, action, **fields):
        item = by_text[f"{name} task"]
        decide_item(world.db, item.id, str(uuid4()), item.revision, action, today=world.now.date(), **fields)

    decide("Used", "create", title="Mine")
    decide("Reworded", "edit", text="My own words")
    decide("Dismissed", "dismiss")
    assert disconnect(world, True).status_code == 200
    assert {item.text for item in world.items()} == {"Used task", "My own words"}
    assert all(item.mail is None for item in world.items()) and len(list_tasks(world.db)) == 1
    stored = world.stored()
    assert "Subject " not in stored and "Dismissed task" not in stored and "Untouched task" not in stored


def test_making_the_task_keeps_the_email_beside_it_but_not_in_the_receipt(world):
    sign_in("berkeley")
    world.berkeley.add("m1", "SUBJECT-CANARY", TEXT)
    world.mail.check_due()
    item = world.items()[0]
    body = {"operation_id": str(uuid4()), "expected_revision": item.revision, "action": "create", "title": item.text, "deadline": "2099-12-25"}
    first = world.client.post(f"/api/inbox/items/{item.id}/decide", json=body, headers=ORIGIN).json()
    again = world.client.post(f"/api/inbox/items/{item.id}/decide", json=body, headers=ORIGIN).json()
    assert first == again and first["item"]["mail"]["subject"] == "SUBJECT-CANARY"
    with world.db.read() as conn:
        assert "SUBJECT-CANARY" not in "".join(row[0] for row in conn.execute("SELECT receipt FROM inbox_operations"))


def test_old_email_details_are_removed_and_the_item_stays(world):
    sign_in("berkeley")
    world.berkeley.add("m1", "Lab 3", TEXT)
    world.mail.check_due()
    world.berkeley.messages.clear()
    world.now += timedelta(days=121)
    world.mail.check_due()
    assert [item.mail for item in world.items()] == [None]
    with world.db.read() as conn:
        assert conn.execute("SELECT count(*) FROM mail_messages").fetchone()[0] == 0


# ---- sign-in through the app


def save_client(world, client_id="1-a"):
    data = {"installed": {**CLIENT["installed"], "client_id": f"{client_id}.apps.googleusercontent.com"}}
    return world.client.put("/api/mail/client", json={"client_file": json.dumps(data)}, headers=ORIGIN)


def finish(world, name, chosen):
    link = world.client.post(f"/api/mail/{name}/connect", headers=ORIGIN).json()
    query = parse_qs(urlsplit(link["url"]).query)
    assert query["scope"] == [gmail.SCOPE]
    with urlopen(f"{query['redirect_uri'][0]}/?{urlencode({'state': query['state'][0], 'code': chosen})}", timeout=3):
        pass
    deadline = time.monotonic() + 5
    while world.box(name)["sign_in_attempt_id"]:
        assert time.monotonic() < deadline
        time.sleep(0.02)
    return world.box(name)


def test_connecting_runs_the_first_check_and_reveals_no_secret(world):
    assert world.client.get("/api/mail/state").json()["setup"] == "missing"
    assert world.client.post("/api/mail/berkeley/connect", headers=ORIGIN).status_code == 422
    assert "fake-secret" not in save_client(world).text
    box = finish(world, "berkeley", "berkeley")
    assert box["connected"] and box["address"] == "student@berkeley.edu" and box["sign_in_error"] is None
    assert world.client.get("/api/mail/state").json()["checking"]
    world.berkeley.add("m1", "Lab 3", TEXT)
    world.now = EIGHT - timedelta(hours=4)
    world.mail.check_due()
    assert len(world.items()) == 1
    assert "refresh" not in world.client.get("/api/mail/state").text
    assert gmail.mail_token_file("berkeley").stat().st_mode & 0o077 == 0


def test_the_wrong_mailbox_is_refused_and_nothing_is_saved(world):
    save_client(world)
    box = finish(world, "berkeley", "personal")
    assert not box["connected"] and "not a berkeley.edu mailbox" in box["sign_in_error"]
    assert not gmail.mail_token_file("berkeley").exists()


def test_a_new_sign_in_clears_the_ended_one(world):
    save_client(world)
    sign_in("berkeley")
    world.berkeley.fail = (401, "authError")
    world.mail.check_due()
    assert world.box()["needs_sign_in"]
    world.berkeley.fail = None
    gmail.mail_client_file().unlink()
    save_client(world)
    box = finish(world, "berkeley", "berkeley")
    assert box["connected"] and not box["needs_sign_in"] and box["error"] is None


def test_a_new_secret_keeps_both_sign_ins_and_another_app_ends_them(world, revoked_tokens):
    sign_in("berkeley")
    sign_in("personal")
    save_client(world)
    assert world.box()["connected"] and world.box("personal")["connected"] and revoked_tokens == []
    save_client(world, "2-b")
    assert not world.box()["connected"] and not world.box("personal")["connected"]
    assert sorted(revoked_tokens) == ["refresh-berkeley", "refresh-personal"]


def test_a_bad_file_and_another_website_are_refused(world):
    bad = world.client.put("/api/mail/client", json={"client_file": "{}"}, headers=ORIGIN)
    assert bad.status_code == 422 and "previous sign-in file was kept" in bad.json()["error"]["message"]
    for method, path in (("GET", "state"), ("POST", "check"), ("POST", "berkeley/disconnect")):
        assert world.client.request(method, f"/api/mail/{path}", headers={"Origin": "https://evil.example"}).status_code == 403
    assert world.client.get("/api/mail/state", headers={"Sec-Fetch-Site": "same-site"}).status_code == 403
    assert world.client.get("/api/mail/state").headers["Cache-Control"] == "no-store"


def test_mail_never_wakes_calendar_sync(world):
    nudged = []
    world.app.state.google_sync.nudge = lambda: nudged.append(1)
    sign_in("berkeley")
    world.client.post("/api/mail/check", headers=ORIGIN)
    disconnect(world, False)
    assert nudged == []


def test_the_background_check_runs_and_stops_with_the_app(world):
    sign_in("berkeley")
    world.berkeley.add("m1", "Lab 3", TEXT)
    with world.client:
        deadline = time.monotonic() + 5
        while not world.items():
            assert time.monotonic() < deadline
            time.sleep(0.02)
    assert not any(thread.name == "bearplans-mail" for thread in threading.enumerate())
