"""Feed is the landing screen: today summary, needs-review order, and on-demand Sync."""
from datetime import date, timedelta
from pathlib import Path
import os
import re
import textwrap

import pytest

from backend.domain.calendar import application_today
from backend.domain.planning import create_placement
from backend.domain.projects import create_project
from backend.domain.tasks import create_task
from backend.platform.paths import DATABASE_FILENAME
from backend.storage.db import open_database
from tests.conftest import Service, free_port
from tests.test_e2e_browser import browser, evidence, playwright_sync

pytestmark = pytest.mark.e2e

# Saturday, so Monday of this week is always an earlier day. 20:00 UTC is noon in Los Angeles.
PINNED_TODAY = date(2026, 12, 5)


def _week_bounds(today: date | None = None):
    if today is None:
        today, _zone = application_today()
    monday = today - timedelta(days=today.weekday())
    sunday = monday + timedelta(days=6)
    return today, monday, sunday


def _pin_service_today(monkeypatch, tmp_path: Path) -> None:
    """Pin the service subprocess clock so this test never depends on the real weekday."""
    clock_dir = tmp_path / "pinned-clock"
    clock_dir.mkdir()
    (clock_dir / "sitecustomize.py").write_text(textwrap.dedent("""\
        import sys
        from datetime import datetime, timezone
        from pathlib import Path

        root = str(Path.cwd())
        if root not in sys.path:
            sys.path.insert(0, root)

        _FIXED = datetime(2026, 12, 5, 20, 0, 0, tzinfo=timezone.utc)

        def _patch():
            from backend.domain import calendar

            def application_today(now=None):
                instant = _FIXED if now is None else now
                zone = calendar.ApplicationCalendar.from_environment()
                return zone.localize(instant).date(), zone.label(instant)

            calendar.application_today = application_today

        _patch()
    """))
    existing = os.environ.get("PYTHONPATH", "")
    monkeypatch.setenv("PYTHONPATH", str(clock_dir) if not existing else f"{clock_dir}{os.pathsep}{existing}")
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")


def _expect_selected_board_day(page, expect, weekday: str) -> None:
    """Wide layout: the focused day is the selected column on the week board.

    Works with the compact Selected-day chips and with the week-overview day-header button.
    """
    selected = page.locator(".wk-board .wk-day.is-selected")
    expect(selected).to_be_visible()
    expect(selected).to_have_attribute("aria-label", re.compile(rf"^{re.escape(weekday)},"))
    header = selected.locator("button.wk-day-label")
    if header.count():
        expect(header).to_have_attribute("aria-pressed", "true")


def _seed(path, today: date | None = None) -> None:
    db = open_database(path)
    today, monday, sunday = _week_bounds(today)
    project = create_project(db, "Seminar")
    today_one = create_task(db, "Today reading", project_id=project.id)
    today_two = create_task(db, "Today lab", project_id=project.id)
    create_placement(db, today_one.id, today)
    create_placement(db, today_two.id, today)
    create_task(db, "Overdue paper", project_id=project.id, deadline=today - timedelta(days=2))
    create_task(db, "Due today quiz", project_id=project.id, deadline=today)
    later = sunday if sunday > today else today
    if later > today:
        create_task(db, "Later problem set", project_id=project.id, deadline=later)
    create_task(db, "Next week essay", project_id=project.id, deadline=sunday + timedelta(days=2))
    create_task(db, "No due date", project_id=project.id)
    leftover = create_task(db, "Last week leftover", project_id=project.id)
    create_placement(db, leftover.id, monday - timedelta(days=1))
    if today > monday:
        earlier = create_task(db, "Monday lab", project_id=project.id)
        create_placement(db, earlier.id, monday)
        if later > today:
            both = create_task(db, "Lab and essay", project_id=project.id, deadline=later)
            create_placement(db, both.id, monday)


def test_feed_is_the_landing_screen_with_review_order_and_manual_run(browser, evidence, tmp_path):
    expect = playwright_sync.expect
    data = tmp_path / "feed"
    data.mkdir()
    _seed(data / DATABASE_FILENAME)
    service = Service(data, free_port()).start()
    context = browser.new_context(viewport={"width": 1280, "height": 900}, locale="en-US")
    try:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(service.url)
        nav = page.get_by_role("navigation", name="Main navigation")
        links = nav.get_by_role("link")
        expect(links.nth(0)).to_have_text("Feed")
        expect(nav.get_by_role("link", name="Feed")).to_have_attribute("aria-current", "page")
        expect(page.get_by_role("heading", name="Feed")).to_be_visible()
        expect(page.get_by_text("2 tasks today", exact=True)).to_be_visible()
        items = page.get_by_role("list", name="Needs review").get_by_role("button")
        expect(items.nth(0)).to_contain_text("Overdue paper")
        expect(items.nth(0)).to_contain_text("Was due")
        expect(items.nth(1)).to_contain_text("Due today quiz")
        expect(items.nth(1)).to_contain_text("Due today")
        later = page.get_by_role("button", name="Later problem set", exact=False)
        if later.count():
            expect(later).to_contain_text("Due ")
        # Other screens stay mounted (hidden) and Projects lists every task, so scope to the Feed.
        feed_screen = page.locator("section.feed-screen")
        expect(feed_screen.get_by_text("Next week essay")).to_have_count(0)
        expect(feed_screen.get_by_text("No due date")).to_have_count(0)
        expect(feed_screen.get_by_text("Last week leftover")).to_have_count(0)
        today, monday, sunday = _week_bounds()
        if today > monday:
            earlier = page.get_by_role("list", name="Earlier this week, not done")
            expect(earlier.get_by_role("button", name="Monday lab", exact=False)).to_contain_text("Planned ")
            # "Lab and essay" exists only when the week ends after today (not on Sundays).
            expect(earlier.get_by_role("button", name="Lab and essay", exact=False)).to_have_count(1 if sunday > today else 0)
            expect(page.get_by_role("list", name="Needs review").get_by_text("Lab and essay")).to_have_count(0)

        run = page.get_by_role("button", name="Sync")
        expect(run).to_be_enabled()
        run.click()
        live = page.get_by_role("status").filter(has_text="bCourses")
        expect(live).to_contain_text(re.compile(r"bCourses\s*Not connected"))
        expect(live).to_contain_text(re.compile(r"Google Calendar\s*Not connected"))
        expect(live.get_by_role("link", name=re.compile("^Open Settings to connect"))).to_have_count(2)
        expect(run).to_be_enabled()

        page.get_by_role("button", name="Due today quiz", exact=False).click()
        expect(nav.get_by_role("link", name="Plan")).to_have_attribute("aria-current", "page")
        expect(page.get_by_role("radio", name="Week", exact=True)).to_have_attribute("aria-checked", "true")
        expect(page.get_by_role("heading", name="Projects")).to_have_count(0)
        expect(page.get_by_role("region", name="Weekly plan")).to_be_visible()

        page.goto(service.url + "/#plan")
        expect(nav.get_by_role("link", name="Plan")).to_have_attribute("aria-current", "page")
        expect(page.get_by_role("navigation", name="Plan views")).to_be_visible()

        page.screenshot(path=str(evidence / "feed-landing.png"), full_page=True)
        assert errors == []
    finally:
        context.close()
        service.stop()


def test_navigation_lens_tracks_grab_and_commits_on_release(browser, tmp_path):
    expect = playwright_sync.expect
    service = Service(tmp_path / "navigation", free_port()).start()
    page = browser.new_page(viewport={"width": 640, "height": 900}, reduced_motion="reduce")
    try:
        page.goto(service.url)
        nav = page.get_by_role("navigation", name="Main navigation")
        feed = nav.get_by_role("link", name="Feed")
        # The small window's bar is Feed, Plan, Track and Assistant; the lens is dragged to the last.
        assistant = nav.get_by_role("link", name="Assistant")
        lens = nav.locator(".app-navigation-glass")
        expect(nav.locator(".main-navigation-track a:visible")).to_have_text(["Feed", "Plan", "Track", "Assistant"])
        expect(feed).to_have_attribute("aria-current", "page")
        start = lens.bounding_box()
        target = assistant.bounding_box()
        assert start and target
        x, y = start["x"] + 9, start["y"] + start["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        for offset in (22, 12):
            page.mouse.move(x + offset, y)
            assert abs(lens.bounding_box()["x"] - start["x"] - offset) < 1.5
        expect(feed).to_have_attribute("aria-current", "page")
        page.mouse.move(target["x"] + target["width"] / 2, y)
        page.mouse.up()
        expect(assistant).to_have_attribute("aria-current", "page")
        assistant.press("Home")
        expect(feed).to_be_focused()
        expect(feed).to_have_attribute("aria-current", "page")
    finally:
        page.close()
        service.stop()


@pytest.mark.parametrize("theme", ["light", "dark"])
def test_feed_earlier_this_week_opens_week_and_clears_when_done(browser, evidence, tmp_path, theme, monkeypatch):
    """Unfinished earlier-this-week work is listed, highlighted, opens Week, and leaves after Done."""
    expect = playwright_sync.expect
    _pin_service_today(monkeypatch, tmp_path)
    today, monday, _sunday = _week_bounds(PINNED_TODAY)
    data = tmp_path / f"feed-earlier-{theme}"
    data.mkdir()
    _seed(data / DATABASE_FILENAME, today=PINNED_TODAY)
    service = Service(data, free_port()).start()
    context = browser.new_context(viewport={"width": 1280, "height": 900}, locale="en-US", color_scheme=theme)
    try:
        page = context.new_page()
        page.goto(service.url)
        feed = page.get_by_role("region", name="Feed")
        earlier = feed.get_by_role("list", name="Earlier this week, not done")
        item = earlier.get_by_role("button", name="Monday lab", exact=False)
        expect(item).to_be_visible()
        rows = feed.locator(".fd-item").count()
        expect(feed.get_by_text(f"{rows} {'task' if rows == 1 else 'tasks'} to review", exact=True)).to_be_visible()
        expect(feed.get_by_text("Last week leftover")).to_have_count(0)

        nav = page.get_by_role("navigation", name="Main navigation")
        nav.get_by_role("link", name="Plan").click()
        page.get_by_role("radio", name="Week", exact=True).click()
        expect(page.get_by_role("radio", name="Week", exact=True)).to_have_attribute("aria-checked", "true")
        page.get_by_role("button", name="Previous week").click()
        expect(page.locator("#planning-context")).to_have_text(re.compile(r"November 23"))
        nav.get_by_role("link", name="Feed").click()
        expect(page.get_by_role("heading", name="Feed")).to_be_visible()
        expect(earlier.get_by_role("button", name="Monday lab", exact=False)).to_be_visible()
        expect(earlier.get_by_role("button", name="Last week leftover", exact=False)).to_have_count(0)
        expect(feed.get_by_text("Last week leftover")).to_have_count(0)

        item.focus()
        page.keyboard.press("Enter")
        expect(nav.get_by_role("link", name="Plan")).to_have_attribute("aria-current", "page")
        expect(page.get_by_role("radio", name="Week", exact=True)).to_have_attribute("aria-checked", "true")
        expect(page.locator("#planning-context")).to_have_text(re.compile(r"November 30"))
        expect(page.get_by_role("heading", name="Projects")).to_have_count(0)
        _expect_selected_board_day(page, expect, monday.strftime("%A"))
        card = page.get_by_role("checkbox", name="Monday lab", exact=False)
        expect(card).to_be_visible()
        expect(card).to_be_focused()
        page.screenshot(path=str(evidence / f"feed-earlier-week-{theme}.png"), full_page=True)
        card.click()
        expect(card).to_be_checked()
        nav.get_by_role("link", name="Feed").click()
        expect(page.get_by_role("heading", name="Feed")).to_be_visible()
        expect(feed.get_by_role("button", name="Monday lab", exact=False)).to_have_count(0)
        expect(feed.get_by_text("Last week leftover")).to_have_count(0)
    finally:
        context.close()
        service.stop()
