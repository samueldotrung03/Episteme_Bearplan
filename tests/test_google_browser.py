"""Google tab and calendar events in real Chrome, with fake Google clients.

Flow: connected tab → choose calendars → event shown beside its day → Add as task →
give it a start time → sync puts it in the BearPlans calendar with a 30-minute
reminder → a tick made in Google appears without reloading → narrow layout.
No network or real token is involved.
"""
from __future__ import annotations

import re
import threading
import time
from datetime import date

import pytest
import uvicorn

from backend.app import create_app
from backend.domain.tasks import list_tasks
from backend.platform.google import GoogleUnavailable
from backend.platform.paths import FRONTEND_DIST
from backend.storage.db import open_database
from tests.conftest import free_port
from tests.row_actions import row_action
from tests.test_e2e_browser import browser, evidence, frontend_dist, no_horizontal_overflow, playwright_sync
from tests.test_google_calendar import FakeCalendar
from tests.test_google_controls import _signed_in
from tests.test_google_tasks import FakeTasks

pytestmark = [pytest.mark.e2e, pytest.mark.skipif(not (FRONTEND_DIST / "index.html").is_file(), reason="frontend not built")]

TODAY = date.today().isoformat()


class FakeGoogleCalendar(FakeCalendar):
    """Writes like FakeCalendar; reads the user's calendars like Google's calendarList."""

    def __init__(self) -> None:
        super().__init__()
        self.lock = threading.Lock()
        self.fail_event_read = False
        self.user_calendars = [{"id": "me@example.com", "summary": "Me", "primary": True, "backgroundColor": "#9fc6e7"},
                               {"id": "club@group", "summary": "Climbing club"}]
        self.user_events = {"me@example.com": [{
            "id": "oh", "summary": "Office hours", "location": "Soda 283",
            "start": {"dateTime": f"{TODAY}T23:00:00-08:00"}, "end": {"dateTime": f"{TODAY}T23:45:00-08:00"}}]}

    def calendar_list(self):
        return self.user_calendars

    def list_events(self, calendar_id, time_min, time_max):
        if self.fail_event_read:
            raise GoogleUnavailable("google_unreachable", "Could not read Google events.")
        return self.user_events.get(calendar_id, [])


@pytest.fixture
def served(tmp_path, monkeypatch):
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")
    _signed_in()
    db = open_database(tmp_path / "bearplans.sqlite3")
    tasks, calendar = FakeTasks(), FakeGoogleCalendar()
    port = free_port()
    app = create_app(db, frontend_dist(), google_tasks_client=tasks, google_calendar_client=calendar)
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.05)
    yield f"http://127.0.0.1:{port}", db, tasks, calendar
    server.should_exit = True
    thread.join(10)


def test_calendars_events_start_time_and_ticks_from_google(browser, evidence, served):
    from datetime import datetime
    from zoneinfo import ZoneInfo
    if datetime.now(ZoneInfo("America/Los_Angeles")).hour >= 23:
        pytest.skip("the test plans an event at 23:15 today; too late to be upcoming")
    expect = playwright_sync.expect
    url, db, tasks, calendar = served
    page = browser.new_page(viewport={"width": 1440, "height": 1000}, locale="en-US", timezone_id="America/Los_Angeles")
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        page.goto(url + "/#google")
        tab = page.get_by_role("region", name="Google Calendar")
        expect(tab.get_by_text("Sign-in saved")).to_be_visible()
        for width, scheme in ((1440, "light"), (800, "dark"), (640, "light")):
            page.set_viewport_size({"width": width, "height": 900})
            page.emulate_media(color_scheme=scheme)
            assert no_horizontal_overflow(page)
            section = page.locator("section.google").evaluate("el => el.getBoundingClientRect().width")
            client = page.evaluate("document.documentElement.clientWidth")
            assert section <= client + 1
            if width >= 1440:
                # Inside the 1080px page column since the Atelier frame (Dec 11), beside the Settings list.
                assert section > 700
        page.set_viewport_size({"width": 1440, "height": 1000})
        page.emulate_media(color_scheme="light")
        tab.get_by_role("checkbox", name=re.compile(r"^Me ")).check()
        page.screenshot(path=str(evidence / "google-01-calendars.png"), full_page=True)
        tab.get_by_role("button", name="Save calendars").click()
        expect(tab.get_by_role("status")).to_contain_text("Saved your calendars")

        page.get_by_role("link", name="Plan", exact=True).click()
        page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Week", exact=True).click()
        events = page.locator(".wk-events")
        expect(events).to_have_count(1)
        expect(events.get_by_text("Office hours")).not_to_be_visible()  # closed until opened
        events.get_by_text("1 event", exact=True).click()
        expect(events).to_contain_text("Office hours")
        expect(events).to_contain_text("Me · Soda 283")
        assert no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / "google-02-day-event.png"), full_page=True)
        events.get_by_role("button", name="Add as task").click()
        expect(events).to_contain_text("Added as a task")
        card = page.locator(".wk-task", has_text="Office hours")
        expect(card).to_have_count(1)
        [task] = [t for t in list_tasks(db) if t.title == "Office hours"]
        assert task.estimate_minutes == 45 and "Where: Soda 283" in task.notes

        row_action(page, card, "Move or remove…")
        reel = card.get_by_role("group", name=re.compile("Start time on"))
        reel.get_by_role("spinbutton", name="hour").press_sequentially("11")
        minute = reel.get_by_role("spinbutton", name="minute")
        for _ in range(4):
            minute.press("ArrowUp")
        reel.get_by_role("spinbutton", name="AM/PM").press("p")
        card.get_by_role("button", name="Save time").click()
        expect(page.locator(".wk-task", has_text="Office hours")).to_contain_text("11:15 PM")

        page.evaluate("window.location.hash = '#google'")  # Google moved into Settings (Atelier app bar)
        tab.get_by_role("button", name="Sync now").click()
        expect(tab.get_by_role("status")).to_contain_text("Google sync finished.")
        expect(tab).to_contain_text("BearPlans calendar")
        expect(tab).to_contain_text("1 upcoming event")
        [event] = calendar.live()
        assert event["summary"] == "Office hours"
        assert event["reminders"] == {"useDefault": False, "overrides": [{"method": "popup", "minutes": 30}]}
        page.screenshot(path=str(evidence / "google-03-synced.png"), full_page=True)

        # Tick it in Google; the open page picks it up when the window regains focus.
        page.get_by_role("link", name="Plan", exact=True).click()
        page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Week", exact=True).click()
        page.evaluate("window.dispatchEvent(new Event('focus'))")  # learn the current version
        page.wait_for_timeout(300)
        google_task = next(item for items in tasks.items.values() for item in items.values() if item.get("title") == "Office hours")
        google_task["status"] = "completed"
        assert page.request.post(url + "/api/google/tasks/sync").ok
        page.evaluate("window.dispatchEvent(new Event('focus'))")
        expect(page.locator(".wk-task", has_text="Office hours").get_by_role("checkbox")).to_be_checked()

        # A later failure still leaves the completion imported by Google Tasks.
        previous = page.request.get(url + "/api/google").json()["tasks"]["last_success_at"]
        google_task["status"] = "needsAction"
        calendar.fail_event_read = True
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Projects", exact=True).click()
        page.get_by_role("button", name="+ Add task", exact=True).click()
        draft = page.get_by_label("Title", exact=True)
        draft.fill("Draft kept during Google sync")
        page.get_by_role("button", name="Keep draft while this page is open").click()
        expect(page.get_by_role("dialog")).to_have_count(0)
        page.get_by_role("link", name="Settings").click()
        settings = page.get_by_role("region", name="Settings")
        # Pause and Sync once live on the Google Calendar pane, not the connections list.
        # The tabs fold into a list on narrow screens, so open the pane by its address.
        page.evaluate("location.hash = '#google'")
        settings.get_by_role("button", name="Pause automatic sync").click()
        once = settings.get_by_role("button", name="Sync once")
        once.click()
        expect(settings.get_by_role("alert")).to_contain_text(
            "Google Tasks and calendar publishing finished, but reading selected calendars did not finish."
        )
        failed = page.request.get(url + "/api/google").json()["tasks"]
        assert failed["paused_at"] and failed["last_success_at"] == previous
        expect(settings.get_by_text("Google sync finished.")).to_have_count(0)
        expect(settings.get_by_text("Last synced", exact=False)).to_be_visible()
        page.screenshot(path=evidence / "google-partial-sync.png")
        page.get_by_role("button", name="Back to work").click()
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Projects", exact=True).click()
        page.get_by_role("button", name="Continue task draft").click()
        expect(draft).to_have_value("Draft kept during Google sync")
        page.get_by_role("button", name="Keep draft while this page is open").click()
        expect(page.get_by_role("dialog")).to_have_count(0)
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Plan", exact=True).click()
        page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Week", exact=True).click()
        expect(page.locator(".wk-task", has_text="Office hours").get_by_role("checkbox")).not_to_be_checked()

        calendar.fail_event_read = False
        page.get_by_role("link", name="Settings").click()
        # The tabs fold into a list on narrow screens, so open the pane by its address.
        page.evaluate("location.hash = '#google'")
        once.click()
        expect(settings.get_by_text("Google sync finished.")).to_be_visible()
        recovered = page.request.get(url + "/api/google").json()["tasks"]
        assert recovered["paused_at"] == failed["paused_at"]
        assert recovered["last_success_at"] > previous and recovered["last_error"] is None
        assert [item["id"] for group in tasks.items.values() for item in group.values()
                if item.get("title") == "Office hours"] == [google_task["id"]]

        page.evaluate("window.location.hash = '#google'")  # Google moved into Settings (Atelier app bar)
        tab.get_by_role("checkbox", name=re.compile(r"^Me ")).uncheck()
        tab.get_by_role("button", name="Save calendars").click()
        expect(tab.get_by_role("status")).to_contain_text("Plan now shows events from your selection")
        page.get_by_role("link", name="Plan", exact=True).click()
        page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Week", exact=True).click()
        expect(events).to_have_count(0)
        expect(card).to_have_count(1)
        assert [t.id for t in list_tasks(db) if t.title == "Office hours"] == [task.id]
        assert calendar.user_events["me@example.com"][0]["id"] == "oh"
        assert not google_task.get("deleted")

        page.set_viewport_size({"width": 375, "height": 850})
        page.evaluate("window.location.hash = '#google'")  # Google moved into Settings (Atelier app bar)
        assert no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / "google-04-narrow.png"), full_page=True)
        assert errors == []
    finally:
        page.close()


def test_settings_pause_sync_once_and_resume(browser, evidence, served):
    expect = playwright_sync.expect
    url, _, _, _ = served
    page = browser.new_page(viewport={"width": 640, "height": 800}, color_scheme="dark")
    try:
        page.goto(url + "/#google")
        settings = page.get_by_role("region", name="Settings")
        pause = settings.get_by_role("button", name="Pause automatic sync")
        resume = settings.get_by_role("button", name="Resume automatic sync")
        expect(settings.get_by_text("Sign-in saved")).to_be_visible()
        pause.click()
        expect(resume).to_be_enabled()
        paused_at = page.request.get(url + "/api/google").json()["tasks"]["paused_at"]
        assert paused_at
        page.reload()
        expect(settings.get_by_text("Automatic sync is paused.")).to_be_visible()
        settings.get_by_role("button", name="Sync once").click()
        expect(settings.get_by_text("Google sync finished.")).to_be_visible()
        assert page.request.get(url + "/api/google").json()["tasks"]["paused_at"] == paused_at
        assert no_horizontal_overflow(page)
        page.screenshot(path=evidence / "settings-640-dark-paused.png")
        resume.click()
        expect(settings.get_by_text("Syncs every two minutes and shortly after a change")).to_be_visible()
        assert page.request.get(url + "/api/google").json()["tasks"]["paused_at"] is None
    finally:
        page.close()


def test_google_sharing_review_precedes_browser_sign_in(browser, evidence, served):
    expect = playwright_sync.expect
    url, *_ = served
    page = browser.new_page(viewport={"width": 640, "height": 800}, color_scheme="dark")
    attempts = []
    missing_permissions = []
    auth_url = "https://accounts.google.com/o/oauth2/auth?fixture=sharing-review"
    page.add_init_script("window.open = () => null")

    def route_abandoned(caught: playwright_sync.Error) -> bool:
        # Reload and browser close can abort a status request after this handler starts.
        message = str(caught).lower()
        return "disposed" in message or "closed" in message or "already handled" in message

    def state(route):
        try:
            current = route.fetch().json()
        except playwright_sync.Error as caught:
            if not route_abandoned(caught):
                raise
            return
        current.update(connected=False, sign_in_pending=bool(attempts),
                       sign_in_attempt_id="fixture" if attempts else None, missing_permissions=missing_permissions)
        try:
            route.fulfill(json=current)
        except playwright_sync.Error as caught:
            if not route_abandoned(caught):
                raise

    def connect(route):
        attempts.append(route.request.method)
        try:
            route.fulfill(json={"url": auth_url, "attempt_id": "fixture"})
        except playwright_sync.Error as caught:
            if not route_abandoned(caught):
                raise

    page.route("**/api/google", state)
    page.route("**/api/google/connect", connect)
    try:
        page.goto(url + "/#settings")
        # The tabs fold into a list on narrow screens, so open the pane by its address.
        page.evaluate("location.hash = '#google'")
        trigger = page.get_by_role("button", name="Sign in with Google", exact=True)
        trigger.focus()
        page.keyboard.press("Enter")
        review = page.get_by_role("dialog", name="What BearPlans shares with Google")
        expect(review.get_by_role("button", name="Cancel")).to_be_focused()
        expect(review).to_contain_text("Google calendars you select")
        expect(review).to_contain_text("30-minute reminder")
        expect(review).to_contain_text("including bCourses assignments you added")
        assert not attempts
        assert no_horizontal_overflow(page)
        page.screenshot(path=evidence / "google-sharing-640-dark.png")
        page.keyboard.press("Escape")
        expect(review).to_have_count(0)
        expect(trigger).to_be_focused()
        assert not attempts
        missing_permissions.append("tasks")
        page.reload()
        page.get_by_role("button", name="Reconnect Google", exact=True).click()
        expect(review).to_be_visible()
        assert not attempts
        review.get_by_role("button", name="Continue with Google").click()
        expect(review).to_have_count(0)
        expect(page.get_by_role("link", name="Open Google sign-in")).to_have_attribute("href", auth_url)
        assert attempts == ["POST"]
    finally:
        for pattern, handler in (("**/api/google", state), ("**/api/google/connect", connect)):
            try:
                page.unroute(pattern, handler)
            except playwright_sync.Error:
                pass
        page.close()


def test_reviewed_account_recovery_and_offline_disconnect(browser, served, monkeypatch):
    from backend.domain.google_tasks import sync
    from backend.domain.tasks import create_task
    from backend.platform import google
    from tests.test_google_account import Account

    expect = playwright_sync.expect
    url, db, tasks, calendar = served
    original = Account("previous@example.com")
    local_task = create_task(db, "Keep this task")
    sync(db, original.tasks, GoogleUnavailable, original)
    local_ids = {task.id for task in list_tasks(db)}
    original_ids = [item["id"] for group in original.tasks.items.values() for item in group.values()]
    revocations = []

    def cannot_revoke(refresh):
        revocations.append(True)
        return False

    monkeypatch.setattr(google, "revoke_token", cannot_revoke)
    page = browser.new_page(viewport={"width": 640, "height": 800})
    try:
        page.goto(url + "/#settings")
        settings = page.get_by_role("region", name="Settings")
        # The tabs fold into a list on narrow screens, so open the pane by its address.
        page.evaluate("location.hash = '#google'")
        tab = page.get_by_role("region", name="Google Calendar")
        tab.get_by_role("button", name="Pause automatic sync").click()
        expect(tab.get_by_text("Automatic sync is paused.", exact=True)).to_be_visible()
        # Account review hides calendar tools, so Refresh cannot contact Google yet.
        expect(tab.get_by_role("button", name="Refresh calendars")).to_have_count(0)
        review = tab.get_by_role("button", name="Review using this account…")
        expect(review).to_be_enabled()
        expect(tab.get_by_role("button", name="Sync once")).to_be_disabled()
        assert tasks.calls == calendar.calls == []

        review.click()
        dialog = page.get_by_role("dialog", name="Use this Google account?")
        expect(dialog).to_contain_text("Automatic sync stays paused.")
        expect(dialog.get_by_role("button", name="Cancel")).to_be_focused()
        page.keyboard.press("Tab")
        expect(dialog.get_by_role("button", name="Use this account", exact=True)).to_be_focused()
        page.keyboard.press("Shift+Tab")
        expect(dialog.get_by_role("button", name="Cancel")).to_be_focused()
        tree = page.context.new_cdp_session(page).send("Accessibility.getFullAXTree")["nodes"]
        assert any(node.get("role", {}).get("value") == "dialog"
                   and node.get("name", {}).get("value") == "Use this Google account?" for node in tree)
        assert any(node.get("role", {}).get("value") == "button"
                   and node.get("name", {}).get("value") == "Use this account" for node in tree)
        page.keyboard.press("Escape")
        expect(review).to_be_focused()
        assert page.request.get(url + "/api/google").json()["tasks"]["account_status"] == "different_account"

        review.click()
        with page.expect_response(lambda response: response.url.endswith("/use-this-account")) as adoption:
            dialog.get_by_role("button", name="Use this account", exact=True).click()
        assert adoption.value.ok
        expect(dialog).to_have_count(0)
        expect(tab.get_by_text("Automatic sync is paused.", exact=True)).to_be_visible()
        assert tasks.calls == calendar.calls == []

        tab.get_by_role("button", name="Sync once").click()
        expect(tab.get_by_text("Google sync finished.")).to_be_visible()
        [item] = [item for group in tasks.items.values() for item in group.values()
                  if item.get("title") == local_task.title and not item.get("deleted")]
        assert [item["id"] for group in original.tasks.items.values() for item in group.values()] == original_ids
        assert "delete_task" not in original.tasks.calls

        trigger = tab.get_by_role("button", name="Disconnect Google Calendar…")
        trigger.click()
        dialog = page.get_by_role("dialog", name="Disconnect Google Calendar?")
        assert "atelier-dialog" in (dialog.get_attribute("class") or "")
        assert "settings-danger" in (dialog.get_by_role("button", name="Disconnect", exact=True).get_attribute("class") or "")
        cancel = dialog.get_by_role("button", name="Cancel")
        # Dialog autofocus matches :focus, not :focus-visible, until a key moves focus.
        expect(cancel).to_be_focused()
        page.keyboard.press("Tab")
        page.keyboard.press("Shift+Tab")
        expect(cancel).to_be_focused()
        assert cancel.evaluate("el => getComputedStyle(el).outlineWidth") == "2px"
        expect(dialog).to_contain_text("Your local work, setup file and cached calendar events stay here.")
        dialog.get_by_role("button", name="Cancel").click()
        expect(trigger).to_be_focused()
        assert not revocations

        trigger.click()
        dialog.get_by_role("button", name="Disconnect", exact=True).click()
        expect(tab.get_by_role("status")).to_contain_text("could not confirm that Google revoked access")
        tree = page.context.new_cdp_session(page).send("Accessibility.getFullAXTree")["nodes"]
        assert any(node.get("role", {}).get("value") == "status" for node in tree)
        state = page.request.get(url + "/api/google").json()
        assert state["configured"] and not state["connected"] and state["tasks"]["paused_at"]
        assert revocations == [True]
        assert {task.id for task in list_tasks(db)} == local_ids
        assert not item.get("deleted")
        assert no_horizontal_overflow(page)
    finally:
        page.close()


def test_uncertain_create_review_after_restart_while_paused(browser, served):
    from backend.domain.google_account import account_key, check_account
    from backend.domain.google_create_intents import begin, pending_for
    from backend.domain.google_tasks import set_paused
    from backend.domain.tasks import create_task

    expect = playwright_sync.expect
    url, db, tasks, calendar = served
    set_paused(db, True)
    check_account(db, calendar, GoogleUnavailable)
    owner = account_key(calendar)
    task = create_task(db, "Read synthetic source")
    intent = begin(db, owner, "task", task.id)
    page = browser.new_page(viewport={"width": 640, "height": 800})
    try:
        page.goto(url + "/#google")
        tab = page.get_by_role("region", name="Google Calendar")
        expect(tab.get_by_text("A saved Google connection needs review. Verify this account to see the details.")).to_be_visible()
        expect(tab.get_by_role("button", name="Sync once")).to_be_disabled()
        tab.get_by_role("button", name="Verify Google account").click()
        trigger = tab.get_by_role("button", name="Review uncertain Google create…")
        expect(trigger).to_be_visible()
        trigger.click()
        dialog = page.get_by_role("dialog", name="Review uncertain Google create")
        expect(dialog).to_contain_text("Read synthetic source")
        expect(dialog).to_contain_text("a future sync may create a duplicate")
        expect(dialog.get_by_role("button", name="Cancel")).to_be_focused()
        page.keyboard.press("Escape")
        expect(trigger).to_be_focused()
        assert pending_for(db, owner) == intent
        trigger.click()
        dialog.get_by_role("button", name="Continue after review").click()
        expect(dialog).to_have_count(0)
        assert pending_for(db, owner) is None
        assert tasks.calls == [] and calendar.calls == []
        assert no_horizontal_overflow(page)
    finally:
        page.close()


def test_lost_google_create_response_reaches_review_without_repeating(browser, served, monkeypatch):
    from backend.domain.google_tasks import set_paused
    from backend.domain.tasks import create_task

    expect = playwright_sync.expect
    url, db, tasks, calendar = served
    set_paused(db, True)
    create_task(db, "Lost response sample")
    insert = tasks.insert_task
    def lose_response(*args, **kwargs):
        insert(*args, **kwargs)
        raise GoogleUnavailable("google_unreachable", "Lost simulated response")
    monkeypatch.setattr(tasks, "insert_task", lose_response)
    page = browser.new_page(viewport={"width": 640, "height": 800})
    try:
        page.goto(url + "/#google")
        tab = page.get_by_role("region", name="Google Calendar")
        expect(tab.get_by_role("button", name="Sync once")).to_be_enabled()
        tab.get_by_role("button", name="Sync once").click()
        trigger = tab.get_by_role("button", name="Review uncertain Google create…")
        expect(trigger).to_be_visible()
        expect(tab.get_by_role("button", name="Sync once")).to_be_disabled()
        assert tasks.calls.count("insert_task") == 1
        trigger.click()
        dialog = page.get_by_role("dialog", name="Review uncertain Google create")
        expect(dialog).to_contain_text("Lost response sample")
        expect(dialog).to_contain_text("a future sync may create a duplicate")
        dialog.get_by_role("button", name="Cancel").click()
        expect(trigger).to_be_focused()
        assert tasks.calls.count("insert_task") == 1
        trigger.click()
        dialog.get_by_role("button", name="Continue after review").click()
        expect(dialog).to_have_count(0)
        expect(tab.get_by_text("Automatic sync is paused.", exact=True)).to_be_visible()
        assert tasks.calls.count("insert_task") == 1
    finally:
        page.close()
