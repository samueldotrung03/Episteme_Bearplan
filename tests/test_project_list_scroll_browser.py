"""Crowded project task list remains reachable using disposable data."""
import re
import pytest
from tests.conftest import Service, free_port, http_json
from tests.test_e2e_browser import browser, evidence, no_horizontal_overflow, playwright_sync

pytestmark = pytest.mark.e2e

@pytest.mark.parametrize("width,theme", [(375, "dark"), (640, "light"), (1440, "dark")])
def test_crowded_project_scroll_and_edit(browser, evidence, tmp_path, width, theme):
    expect = playwright_sync.expect
    service = Service(tmp_path / f"project-scroll-{width}", free_port()).start()
    page = browser.new_page(viewport={"width": width, "height": 900}, color_scheme=theme)
    try:
        for index in range(15):
            http_json("POST", service.url + "/api/tasks", {"title": f"Task {index:02d} with a long descriptive name"})
        page.goto(service.url + "/#plan")
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Projects", exact=True).click()
        task_list = page.get_by_role("list", name="Tasks in Inbox")
        # Projects is a section of the page: the page scrolls, not an inner box.
        last = task_list.locator(".row-title").filter(has_text="Task 14 with a long descriptive name")
        last.scroll_into_view_if_needed()
        expect(last).to_be_visible()
        assert page.evaluate("window.scrollY") > 0
        row = task_list.locator("li.project-task").filter(has_text="Task 14 with a long descriptive name")
        edit = row.get_by_role("button", name=re.compile("^Edit "))
        edit.focus()
        page.keyboard.press("Enter")
        editor = page.get_by_role("dialog", name="Edit task")
        title = editor.get_by_label("Title", exact=True)
        expect(title).to_be_focused()
        title.fill("Retained unsaved edit")
        page.keyboard.press("Escape")
        expect(editor).to_have_count(0)
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Plan", exact=True).click()
        page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Week").click()
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Projects", exact=True).click()
        row.get_by_role("button", name=re.compile("^Edit ")).click()
        expect(editor.get_by_text("Your unsaved changes are back.")).to_be_visible()
        expect(title).to_have_value("Retained unsaved edit")
        expect(title).to_be_visible()
        assert no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / f"project-scroll-{width}-{theme}.png"))
    finally:
        page.close()
        service.stop()
