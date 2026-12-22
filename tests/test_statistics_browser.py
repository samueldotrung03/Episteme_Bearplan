"""Stats navigation, readable layouts, failure recovery and durable saved totals."""
from datetime import UTC, datetime, timedelta
import re

import pytest

from backend.domain.projects import create_project
from backend.domain.tasks import create_task, set_task_completion
from backend.platform.paths import DATABASE_FILENAME, FRONTEND_DIST
from backend.storage.db import open_database
from tests.conftest import Service, free_port, http_json
from tests.test_e2e_browser import browser, evidence, no_horizontal_overflow, playwright_sync
from tests.test_forest import all_rows
from tests.test_streaks import HOUR, saved_interval

pytestmark = [pytest.mark.e2e, pytest.mark.skipif(not (FRONTEND_DIST / "index.html").is_file(), reason="frontend not built")]


def assert_projects_menu_fits(page, stats, name: str) -> None:
    """The open Projects menu is inside the window, below its button; the page clips what is not."""
    button = stats.get_by_role("button", name=name, exact=True)
    button.click()
    menu = stats.get_by_role("listbox", name="Projects", exact=True)
    playwright_sync.expect(menu).to_be_visible()
    box, search = menu.bounding_box(), stats.get_by_role("searchbox", name="Find a project").bounding_box()
    width = page.evaluate("document.documentElement.clientWidth")
    assert box["x"] >= 0 and box["x"] + box["width"] <= width, (box, width)
    assert 0 <= box["y"] - (search["y"] + search["height"]) <= 24, (box, search)
    page.keyboard.press("Escape")
    playwright_sync.expect(button).to_be_focused()


def test_statistics_known_totals_navigation_layout_retry_and_restart(browser, evidence, tmp_path, monkeypatch):
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")
    now = datetime(2026, 10, 23, 20, tzinfo=UTC)
    data_dir = tmp_path / "StatisticsJourney"
    data_dir.mkdir()
    db = open_database(data_dir / DATABASE_FILENAME)
    project = create_project(db, "Synthetic mathematics course")
    parent = create_task(db, "Weekly problem set", project_id=project.id, estimate_minutes=999)
    child = create_task(db, "Solve and review the induction exercises", parent_id=parent.id, estimate_minutes=60)
    essay = create_task(db, "Draft the argument and collect supporting references", estimate_minutes=30)
    saved_interval(db, now - timedelta(hours=2), now - timedelta(hours=1, minutes=20), 2_400_000_000, task=child)
    saved_interval(db, now - timedelta(hours=1), now - timedelta(minutes=40), 1_200_000_000, task=essay, outcome="finished_early")
    set_task_completion(db, child.id, True)
    before = all_rows(db)
    service = Service(data_dir, free_port()).start()
    context = browser.new_context(viewport={"width": 1440, "height": 1000}, timezone_id="Asia/Tokyo")
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    expect = playwright_sync.expect
    try:
        page.goto(service.url + "/#stats")
        stats = page.get_by_role("region", name="Statistics", exact=True)
        nav = page.get_by_role("navigation", name="Main navigation")
        expect(nav.get_by_role("link", name="Stats", exact=True)).to_have_attribute("aria-current", "page")
        views = stats.get_by_role("radiogroup", name="Stats view")
        expect(views.get_by_role("radio", name="Dashboard", exact=True)).to_have_attribute("aria-checked", "true")
        focused = stats.locator(".ins-tile", has_text="Focused").locator(".ins-tile-value")
        done = stats.locator(".ins-tile", has_text="Tasks done")
        closed_weeks = stats.get_by_role("button", name="By closed week", exact=True)
        history = stats.get_by_role("list", name="Saved sessions").get_by_role("listitem")
        chart = stats.get_by_role("region", name="Focus per day")
        # The fixture is historical, so the open week is empty while all-time totals stay exact.
        expect(chart.get_by_text("No data recorded", exact=True)).to_be_visible()
        expect(chart.get_by_text("Start a timer on Today and each day’s minutes appear here.", exact=True)).to_be_visible()
        expect(stats.get_by_role("list", name="Focus per day")).to_have_count(0)
        expect(closed_weeks).to_be_visible()
        expect(stats.get_by_text("0 weeks", exact=True)).to_be_visible()
        expect(history).to_have_count(0)
        expect(stats.get_by_text("Saved sessions in this range will appear here.", exact=True)).to_be_visible()
        stats.get_by_role("combobox", name="Time", exact=True).click()
        page.get_by_role("option", name="All time", exact=True).click()
        expect(focused).to_have_attribute("title", "60 min 0 s")
        # Tasks done counts planned work only; the fixture places no task on a day.
        expect(done.locator(".ins-tile-value")).to_have_text("None planned")
        expect(chart.get_by_text("No data recorded", exact=True)).to_have_count(0)
        expect(stats.get_by_role("list", name="Focus per day")).to_be_visible()
        expect(history).to_have_count(2)
        # One project narrows every figure to that project's saved work.
        stats.get_by_role("button", name="Projects, All", exact=True).click()
        stats.get_by_role("option", name=project.name, exact=True).click()
        page.keyboard.press("Escape")
        expect(stats.get_by_role("button", name=f"Projects, {project.name}", exact=True)).to_be_focused()
        expect(focused).to_have_attribute("title", "40 min 0 s")
        # History matches sessions by their saved project name, and this fixture saves
        # every session under "Historical project", so History is not checked here.
        for width in (1440, 800, 640):
            page.set_viewport_size({"width": width, "height": 1000})
            assert no_horizontal_overflow(page), width
        page.set_viewport_size({"width": 1440, "height": 1000})
        page.screenshot(path=evidence / "stats-01-wide.png", full_page=True)
        page.set_viewport_size({"width": 640, "height": 900})
        page.screenshot(path=evidence / "stats-02-narrow.png", full_page=True)
        page.emulate_media(color_scheme="dark")
        for width in (1440, 800, 640):
            page.set_viewport_size({"width": width, "height": 1000})
            assert no_horizontal_overflow(page), width
        page.set_viewport_size({"width": 640, "height": 900})
        page.screenshot(path=evidence / "stats-03-dark.png", full_page=True)
        page.emulate_media(color_scheme="light")
        page.set_viewport_size({"width": 375, "height": 850})
        assert no_horizontal_overflow(page)
        page.set_viewport_size({"width": 390, "height": 844})
        assert_projects_menu_fits(page, stats, f"Projects, {project.name}")
        page.set_viewport_size({"width": 1440, "height": 1000})
        stats.get_by_role("button", name=f"Projects, {project.name}", exact=True).click()
        stats.get_by_role("option", name="All projects", exact=True).click()
        page.keyboard.press("Escape")
        page.set_viewport_size({"width": 390, "height": 844})
        assert_projects_menu_fits(page, stats, "Projects, All")
        page.set_viewport_size({"width": 1440, "height": 1000})
        expect(focused).to_have_attribute("title", "60 min 0 s")
        nav.get_by_role("link", name="Plan", exact=True).click()
        expect(stats).to_be_hidden()
        nav.get_by_role("link", name="Stats", exact=True).click()
        expect(focused).to_have_attribute("title", "60 min 0 s")
        expect(history).to_have_count(2)

        def unavailable(route):
            route.fulfill(status=503, content_type="application/json", body='{"error":{"message":"Synthetic unavailable saved data."}}')
        page.route("**/api/statistics", unavailable)
        page.evaluate("window.dispatchEvent(new Event('focus'))")
        expect(stats.get_by_role("alert")).to_contain_text("Showing the last loaded statistics")
        expect(focused).to_have_attribute("title", "60 min 0 s")
        page.screenshot(path=evidence / "stats-04-read-error.png", full_page=True)
        page.unroute("**/api/statistics", unavailable)
        retry = stats.get_by_role("button", name="Retry", exact=True)
        retry.focus()
        page.keyboard.press("Enter")
        expect(stats.get_by_role("alert")).to_have_count(0)
        page.reload()
        expect(chart.get_by_text("No data recorded", exact=True)).to_be_visible()
        report = http_json("GET", service.url + "/api/statistics")[1]
        assert all_rows(db) == before
        page.close()
        assert service.stop() == 0
        service = Service(data_dir, service.port).start()
        assert http_json("GET", service.url + "/api/statistics")[1] == report
        assert all_rows(db) == before
        assert errors == []
    finally:
        context.close()
        service.kill()
