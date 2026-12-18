"""Display preference only: real browser and local, synthetic timer/ledger data."""

from datetime import UTC, datetime, time, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest

from backend.domain.planning import application_today
from backend.domain.tasks import create_task
from backend.domain.timer import TimerService
from backend.platform.paths import DATABASE_FILENAME
from backend.storage.db import open_database
from tests.conftest import Service, free_port, http_json
from tests.test_e2e_browser import browser, evidence, no_horizontal_overflow, open_screen, open_track_panel, playwright_sync
from tests.test_forest import all_rows
from tests.test_timer import FakeClock, observed

pytestmark = pytest.mark.e2e


@pytest.mark.parametrize("width,theme", [(390, "dark"), (1280, "light")])
def test_rewards_preference_persists_and_keeps_focus_and_audited_rewards(browser, evidence, tmp_path, monkeypatch, width, theme):
    expect = playwright_sync.expect
    zone_name = "America/Los_Angeles"
    monkeypatch.setenv("BEARPLANS_TIMEZONE", zone_name)
    day, _ = application_today()
    zone = ZoneInfo(zone_name)
    data = tmp_path / "only-synthetic-data"
    data.mkdir()
    db = open_database(data / DATABASE_FILENAME)
    task = create_task(db, "Synthetic reading")
    clock = FakeClock()
    timer = TimerService(db, clock)
    for days_ago in (2, 0):
        clock.wall = datetime.combine(day - timedelta(days=days_ago), time(0), zone).astimezone(UTC)
        timer.start(task.id, 2, str(uuid4()))
        assert observed(timer, clock, 120).last_session.coin_award == 2

    service = Service(data, free_port()).start()
    context = browser.new_context(viewport={"width": width, "height": 920}, color_scheme=theme)
    errors, external, writes = [], [], []
    context.on("request", lambda req: (external if not req.url.startswith(service.url + "/") else writes if req.method != "GET" else []).append(req.url))
    try:
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(service.url + "/#track")
        track = page.get_by_role("region", name="Track", exact=True)
        expect(track.get_by_text("Earned 2 coins", exact=False)).to_be_visible()
        open_track_panel(page, "Tree shop")
        expect(track.get_by_role("region", name="Tree shop")).to_contain_text("Your coins: 4")
        before = all_rows(db)
        original_streak = http_json("GET", service.url + "/api/streaks")[1]
        assert original_streak["current_streak"] == 0

        page.goto(service.url + "/#settings/appearance")
        switch = page.get_by_role("switch", name="Hide rewards", exact=False)
        expect(switch).to_be_visible()
        expect(switch).not_to_be_checked()
        switch.focus()
        page.keyboard.press("Space")
        expect(switch).to_be_checked()
        page.reload()
        expect(switch).to_be_checked()
        assert no_horizontal_overflow(page)
        page.screenshot(path=evidence / f"hide-rewards-settings-{width}-{theme}.png", full_page=True)

        page.goto(service.url + "/#track")
        expect(track.get_by_role("region", name="Saved session outcome")).to_be_visible()
        expect(track.get_by_text("Countdown completed", exact=False)).to_be_visible()
        expect(track.get_by_text("Earned 2 coins", exact=False)).to_have_count(0)
        expect(track.get_by_role("button", name="Tree shop")).to_have_count(0)
        expect(track.locator(".dial-tree")).to_have_count(0)
        open_track_panel(page, "Focus activity")
        expect(track.get_by_role("region", name="Saved focus activity")).to_contain_text("2 days focused")

        page.goto(service.url + "/#plan")
        activity = page.get_by_role("region", name="Saved focus activity")
        expect(activity).to_contain_text("2 days focused")
        expect(activity).to_contain_text("Last 7 days · 2 min today")
        expect(activity.locator(".today-streak-dot.qualified")).to_have_count(2)
        page.screenshot(path=evidence / f"focus-activity-plan-{width}-{theme}.png", full_page=True)

        open_screen(page, "Stats")
        stats = page.get_by_role("region", name="Statistics")
        expect(stats.get_by_role("region", name="Summary")).to_contain_text("Days with saved focus")
        expect(stats.get_by_role("radiogroup", name="Stats view")).to_have_count(0)

        page.goto(service.url + "/#settings/appearance")
        expect(switch).to_be_checked()
        switch.focus()
        page.keyboard.press("Space")
        expect(switch).not_to_be_checked()
        page.reload()
        expect(switch).not_to_be_checked()
        page.goto(service.url + "/#track")
        expect(track.get_by_text("Earned 2 coins", exact=False)).to_be_visible()
        open_track_panel(page, "Tree shop")
        expect(track.get_by_role("region", name="Tree shop")).to_contain_text("Your coins: 4")

        open_screen(page, "Stats")
        expect(stats.get_by_role("radio", name="Forest", exact=True)).to_be_visible()
        assert http_json("GET", service.url + "/api/streaks")[1] == original_streak
        assert all_rows(db) == before
        assert not errors and not external and not writes, (errors, external, writes)
    finally:
        context.close()
        service.stop()


def test_quiet_mode_keeps_active_timer_and_a_pending_purchase_recoverable(browser, tmp_path, monkeypatch):
    expect = playwright_sync.expect
    monkeypatch.setenv("BEARPLANS_COINS_PER_MINUTE", "40")
    data = tmp_path / "synthetic-timer-and-recovery"
    data.mkdir()
    db = open_database(data / DATABASE_FILENAME)
    task = create_task(db, "Synthetic working session")
    clock = FakeClock()
    timer = TimerService(db, clock)
    timer.start(task.id, 1, str(uuid4()))
    saved = observed(timer, clock, 60).last_session
    assert saved.coin_award == 40

    service = Service(data, free_port()).start()
    context = browser.new_context(viewport={"width": 1280, "height": 900}, reduced_motion="no-preference")
    try:
        page = context.new_page()
        page.goto(service.url + "/#track")
        open_track_panel(page, "Tree shop")
        shop = page.get_by_role("region", name="Tree shop", exact=True)
        expect(shop).to_contain_text("Your coins: 40")

        attempted = []
        settled = []

        def interrupt(route):
            attempted.append(route.request.post_data_json)
            route.abort()  # No server write. The browser must keep the request ID.

        def allow_retry(route):
            settled.append(route.request.post_data_json)
            route.continue_()

        page.route("**/api/shop/purchases", interrupt)
        shop.get_by_role("button", name="Buy Birch for 30 coins", exact=True).click()
        retry = shop.get_by_role("button", name="Retry Birch purchase for 30 coins", exact=True)
        expect(retry).to_be_enabled()
        assert len(attempted) == 1
        assert http_json("GET", service.url + "/api/shop")[1]["balance"] == 40
        page.unroute("**/api/shop/purchases", interrupt)

        page.get_by_role("combobox", name="Task to track", exact=True).click()
        page.get_by_role("option").filter(has_text=task.title).click()
        page.get_by_role("button", name="Start focus", exact=True).click()
        current = page.get_by_role("region", name="Current session", exact=True)
        pause = current.get_by_role("button", name="Pause", exact=True)
        resume = current.get_by_role("button", name="Resume", exact=True)
        expect(pause).to_be_enabled()
        session_id = http_json("GET", service.url + "/api/timer")[1]["active_session"]["id"]

        page.goto(service.url + "/#settings/appearance")
        quiet = page.get_by_role("switch", name="Hide rewards", exact=False)
        expect(quiet).not_to_be_checked()
        quiet.focus()
        page.keyboard.press("Space")
        expect(quiet).to_be_checked()
        live = page.get_by_role("complementary", name="Active countdown")
        expect(live).to_be_visible()

        page.goto(service.url + "/#track")
        expect(current.get_by_role("timer")).to_be_visible()
        expect(current.locator(".dial-tree")).to_have_count(0)
        pause.click()
        expect(resume).to_be_enabled()
        assert http_json("GET", service.url + "/api/timer")[1]["active_session"]["id"] == session_id
        resume.click()
        expect(pause).to_be_enabled()
        view = http_json("GET", service.url + "/api/timer")[1]
        assert view["active_session"]["id"] == session_id and view["active_session"]["state"] == "running"
        assert view["last_session"]["id"] == saved.id
        assert http_json("GET", service.url + "/api/shop")[1]["balance"] == 40

        # A deliberately unresolved operation remains actionable even when rewards are hidden.
        expect(retry).to_be_enabled()
        page.route("**/api/shop/purchases", allow_retry)
        retry.click()
        expect(shop).to_have_count(0)
        assert settled == attempted
        result = http_json("GET", service.url + "/api/shop")[1]
        assert result["balance"] == 10
        assert sum(row["kind"] == "purchase" for row in result["recent_entries"]) == 1
        assert page.evaluate("sessionStorage.getItem('bearplans.shop.pending')") is None

        # Finish from the live bar's owner tab through the normal service route.
        # New celebration must not play in quiet mode, even with motion allowed.
        page.goto(service.url + "/#plan")
        expect(live).to_be_visible()
        view = http_json("GET", service.url + "/api/timer")[1]
        status, _ = http_json("POST", service.url + f"/api/timer/{session_id}/finish", {
            "operation_id": str(uuid4()), "expected_revision": view["active_session"]["revision"],
        })
        assert status == 200
        expect(live).to_have_count(0, timeout=5000)
        expect(page.locator(".celebrate")).to_have_count(0)
    finally:
        context.close()
        service.stop()
