"""Expanded Week shows all seven days; compact keeps the single-day selector."""

from datetime import date, timedelta
import re

import pytest

from tests.conftest import Service, free_port, http_json
from tests.test_drag_browser import begin_drag, day_column, finish_drop, handle
from tests.test_e2e_browser import browser, evidence, no_horizontal_overflow, playwright_sync

pytestmark = pytest.mark.e2e
expect = playwright_sync.expect


def _seed(service):
    _, monday_task = http_json("POST", service.url + "/api/tasks", {"title": "Monday outline", "estimate_minutes": 45})
    _, wednesday_task = http_json("POST", service.url + "/api/tasks", {"title": "Wednesday draft", "estimate_minutes": 60})
    _, friday_first = http_json("POST", service.url + "/api/tasks", {"title": "Friday slides", "estimate_minutes": 25})
    _, friday_second = http_json("POST", service.url + "/api/tasks", {"title": "Friday rehearsal", "estimate_minutes": 20})
    _, plan = http_json("GET", service.url + "/api/planning")
    monday = date.fromisoformat(plan["week_start"])
    wednesday = monday + timedelta(days=2)
    friday = monday + timedelta(days=4)
    http_json("POST", service.url + "/api/placements", {"task_id": monday_task["id"], "planned_date": monday.isoformat()})
    http_json("POST", service.url + "/api/placements", {"task_id": wednesday_task["id"], "planned_date": wednesday.isoformat()})
    http_json("POST", service.url + "/api/placements", {"task_id": friday_first["id"], "planned_date": friday.isoformat()})
    http_json("POST", service.url + "/api/placements", {"task_id": friday_second["id"], "planned_date": friday.isoformat()})
    http_json("PUT", service.url + f"/api/tasks/{monday_task['id']}/completion", {"complete": True})
    return monday, wednesday, friday


def _open_week(page, url):
    page.goto(url + "/#plan")
    page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Week", exact=True).click()
    expect(page.get_by_role("region", name="Weekly plan")).to_be_visible()


def _visible_days(page):
    return page.locator(".wk-board .wk-day").evaluate_all(
        "els => els.filter(el => getComputedStyle(el).display !== 'none').length"
    )


@pytest.mark.parametrize("width,theme,days", [(390, "light", 1), (640, "light", 3), (800, "light", 3), (1024, "light", 5), (1440, "dark", 7)])
def test_week_overview_shows_all_days_when_expanded(browser, evidence, tmp_path, width, theme, days):
    service = Service(tmp_path / f"week-overview-{width}-{theme}", free_port()).start()
    page = browser.new_page(viewport={"width": width, "height": 1000}, color_scheme=theme, locale="en-US")
    try:
        monday, wednesday, friday = _seed(service)
        _open_week(page, service.url)
        expect(page.locator(".wk-board")).to_be_visible()
        assert _visible_days(page) == days
        if days == 1:
            expect(page.get_by_role("tablist", name="Selected day")).to_be_visible()
            page.get_by_role("tablist", name="Selected day").get_by_role("tab", name=re.compile("Wed")).click()
            expect(page.locator(".wk-board .wk-task:visible")).to_have_count(1)
            expect(page.locator(".wk-board .wk-task:visible")).to_contain_text("Wednesday draft")
        elif days < 7:
            # Five or three days: a span around today, stepped with Earlier / Later days.
            expect(page.get_by_role("tablist", name="Selected day")).to_be_hidden()
            expect(page.get_by_role("button", name="Earlier days", exact=True)).to_be_visible()
            later = page.get_by_role("button", name="Later days", exact=True)
            for _ in range(3):
                if later.is_enabled():
                    later.click()
            expect(later).to_be_disabled()
            assert _visible_days(page) == days
            expect(day_column(page, friday)).to_be_visible()
        else:
            expect(page.get_by_role("tablist", name="Selected day")).to_be_hidden()
            board = page.locator(".wk-board")
            expect(board.get_by_text("Monday outline", exact=True)).to_be_visible()
            expect(board.get_by_text("Wednesday draft", exact=True)).to_be_visible()
            expect(board.get_by_text("Friday slides", exact=True)).to_be_visible()
            expect(board.locator(".wk-task.is-done").get_by_text("Monday outline", exact=True)).to_be_visible()
            expect(page.locator(".wk-day.is-today")).to_have_count(1)
            page.locator(".wk-board button.wk-day-label").filter(has_text=re.compile(r"^Fri\b")).click()
            expect(day_column(page, friday)).to_have_class(re.compile(r"\bis-selected\b"))
            expect(day_column(page, friday).locator("button.wk-day-label")).to_have_attribute("aria-pressed", "true")
            expect(board.get_by_text("Monday outline", exact=True)).to_be_visible()
            expect(board.get_by_text("Wednesday draft", exact=True)).to_be_visible()
            assert _visible_days(page) == 7
        assert no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / f"week-overview-{width}-{theme}.png"), full_page=True)
    finally:
        page.close()
        service.stop()


def test_expanded_week_drag_move_and_reorder(browser, evidence, tmp_path):
    service = Service(tmp_path / "week-overview-drag", free_port()).start()
    page = browser.new_page(viewport={"width": 1440, "height": 1100}, locale="en-US")
    try:
        monday, wednesday, friday = _seed(service)
        _open_week(page, service.url)
        assert _visible_days(page) == 7
        begin_drag(page, handle(page, "Wednesday draft", wednesday))
        target = day_column(page, monday)
        box = target.bounding_box()
        assert box
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + min(box["height"] / 2, 40), steps=12)
        finish_drop(page)
        expect(handle(page, "Wednesday draft", monday)).to_be_visible()
        expect(day_column(page, wednesday).get_by_text("Wednesday draft", exact=True)).to_have_count(0)
        assert no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / "week-overview-drag-1440.png"), full_page=True)

        page.set_viewport_size({"width": 1440, "height": 1000})
        column = day_column(page, friday)
        expect(column.locator(".wk-task .wk-task-name")).to_have_text(
            ["Friday slides", "Friday rehearsal"]
        )
        later = page.get_by_role("button", name=re.compile(r"Move “Friday slides” later on"))
        expect(later).to_be_enabled()
        later.click()
        expect(column.locator(".wk-task .wk-task-name")).to_have_text(
            ["Friday rehearsal", "Friday slides"]
        )
        page.emulate_media(color_scheme="dark")
        assert _visible_days(page) == 7
        expect(handle(page, "Wednesday draft", monday)).to_be_visible()
        assert no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / "week-overview-drag-1440-dark.png"), full_page=True)
    finally:
        page.close()
        service.stop()
