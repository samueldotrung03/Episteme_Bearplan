"""Row actions behind the "…" menu stay reachable without a mouse, and never leave their row."""
import re

import pytest
from tests.conftest import Service, free_port, http_json
from tests.test_e2e_browser import browser, evidence, no_horizontal_overflow, playwright_sync

pytestmark = pytest.mark.e2e
expect = playwright_sync.expect
LONG = ("Write a careful comparison of the two primary sources on the canal " * 3)[:120]


@pytest.fixture
def service(tmp_path):
    service = Service(tmp_path / "row-menu", free_port()).start()
    _, planning = http_json("GET", service.url + "/api/planning")
    for title in ("Morning reading", LONG.strip()):
        _, task = http_json("POST", service.url + "/api/tasks", {"title": title})
        http_json("POST", service.url + "/api/placements", {"task_id": task["id"], "planned_date": planning["today"]})
    yield service
    service.kill()


def _opacity(locator):
    return float(locator.evaluate("node => { let value = 1; for (let n = node; n; n = n.parentElement) value *= Number(getComputedStyle(n).opacity); return value; }"))


def test_touch_shows_the_actions_and_a_long_title_keeps_them_in_the_row(browser, evidence, service):
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    try:
        page = context.new_page()
        page.goto(service.url + "/#plan")
        row = page.locator(".today-row").nth(1)
        expect(row).to_be_visible()
        menu = row.get_by_role("button", name=re.compile("^More actions for"))
        start = row.get_by_role("button", name=re.compile("^Start "))
        assert _opacity(menu) == 1 and _opacity(start) == 1
        box = row.bounding_box()
        for control in (menu, start):
            inside = control.bounding_box()
            assert inside["x"] >= box["x"] and inside["x"] + inside["width"] <= box["x"] + box["width"] + 1, (box, inside)
        assert no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / "row-menu-touch-390.png"))
        menu.tap()
        page.get_by_role("menuitem", name="Move earlier", exact=True).tap()
        expect(page.locator(".today-row").first).to_contain_text(LONG[:30])
    finally:
        context.close()


def test_the_keyboard_reveals_the_actions_and_right_click_opens_the_menu(browser, evidence, service):
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    try:
        page.goto(service.url + "/#plan")
        row = page.locator(".today-row").nth(1)
        menu = row.get_by_role("button", name=re.compile("^More actions for"))
        expect(menu).to_be_attached()
        page.mouse.move(2, 2)
        assert _opacity(menu) == 0
        page.locator(".today-row").first.get_by_role("button", name="More actions for Morning reading").focus()
        for _ in range(4):
            page.keyboard.press("Tab")
            if menu.evaluate("node => node === document.activeElement"):
                break
        expect(menu).to_be_focused()
        expect(row.locator(".row-reveal", has=page.locator(".row-menu"))).to_have_css("opacity", "1")
        page.keyboard.press("Enter")
        expect(page.get_by_role("menuitem", name="Move earlier", exact=True)).to_be_visible()
        page.screenshot(path=str(evidence / "row-menu-open-1280.png"))
        page.keyboard.press("Escape")
        expect(page.get_by_role("menu")).to_have_count(0)
        expect(menu).to_be_focused()
        row.locator(".row-title").click(button="right")
        page.get_by_role("menuitem", name="Start", exact=True).click()
        expect(page.get_by_role("combobox", name="Task to track", exact=True)).to_contain_text(LONG[:30])
    finally:
        page.close()
