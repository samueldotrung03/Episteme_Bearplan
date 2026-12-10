"""Feed is the landing screen: today summary, needs-review order, and on-demand Run."""
from datetime import timedelta

import pytest

from backend.domain.calendar import application_today
from backend.domain.planning import create_placement
from backend.domain.projects import create_project
from backend.domain.tasks import create_task
from backend.platform.paths import DATABASE_FILENAME
from backend.storage.db import open_database
from tests.conftest import Service, free_port, http_json
from tests.test_e2e_browser import browser, evidence, playwright_sync

pytestmark = pytest.mark.e2e


def _seed(path) -> None:
    db = open_database(path)
    today, _zone = application_today()
    monday = today - timedelta(days=(today.weekday()))
    sunday = monday + timedelta(days=6)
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
        expect(items.nth(0)).to_contain_text("Overdue")
        expect(items.nth(1)).to_contain_text("Due today quiz")
        expect(items.nth(1)).to_contain_text("Due today")
        later = page.get_by_role("button", name="Later problem set", exact=False)
        if later.count():
            expect(later).to_contain_text("Later this week")
        expect(page.get_by_text("Next week essay")).to_have_count(0)
        expect(page.get_by_text("No due date")).to_have_count(0)

        run = page.get_by_role("button", name="Run")
        expect(run).to_be_enabled()
        run.click()
        live = page.get_by_role("status").filter(has_text="bCourses")
        expect(live).to_contain_text("bCourses: Not connected")
        expect(live).to_contain_text("Google Calendar: Not connected")
        expect(live.get_by_role("link", name="Open Settings")).to_have_count(2)
        expect(run).to_be_enabled()

        page.get_by_role("button", name="Overdue paper", exact=False).click()
        expect(nav.get_by_role("link", name="Plan")).to_have_attribute("aria-current", "page")
        expect(page.get_by_role("checkbox", name="Overdue paper")).to_be_visible()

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
        stats = nav.get_by_role("link", name="Stats")
        lens = nav.locator(".app-navigation-glass")
        expect(feed).to_have_attribute("aria-current", "page")
        start = lens.bounding_box()
        target = stats.bounding_box()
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
        expect(stats).to_have_attribute("aria-current", "page")
        stats.press("Home")
        expect(feed).to_be_focused()
        expect(feed).to_have_attribute("aria-current", "page")
    finally:
        page.close()
        service.stop()
