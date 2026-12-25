"""Finishing a project, starting the next one, and reopening it from History, on disposable data."""
import pytest
from tests.conftest import Service, free_port, http_json
from tests.test_e2e_browser import browser, evidence, no_horizontal_overflow, open_screen, playwright_sync

pytestmark = pytest.mark.e2e


def _create(service, path: str, body: dict) -> dict:
    status, created = http_json("POST", service.url + path, body)
    assert status == 201, created
    return created


@pytest.mark.parametrize("width,theme", [(640, "dark"), (800, "light"), (1200, "dark")])
def test_finish_start_another_and_reopen(browser, evidence, tmp_path, width, theme):
    expect = playwright_sync.expect
    service = Service(tmp_path / f"finish-{width}", free_port()).start()
    page = browser.new_page(viewport={"width": width, "height": 900}, color_scheme=theme)
    try:
        essay = _create(service, "/api/projects", {"name": "Essay"})
        for title in ("Pick a topic", "Outline", "Write the draft"):
            task = _create(service, "/api/tasks", {"title": title, "project_id": essay["id"]})
            if title == "Pick a topic":
                assert http_json("PUT", f"{service.url}/api/tasks/{task['id']}/completion", {"complete": True})[0] == 200

        page.goto(service.url + "/#plan")
        open_screen(page, "Projects")
        section = page.get_by_role("region", name="Projects", exact=True)
        finish = section.get_by_role("button", name="Finish project “Essay”", exact=True)
        expect(finish).to_have_count(1)
        expect(section.get_by_role("button", name="Finish project")).to_have_count(1)  # not on the default project
        assert no_horizontal_overflow(page)
        finish.click()
        dialog = page.get_by_role("dialog", name="Finish “Essay”?")
        expect(dialog.get_by_text("2 tasks are still open. Finishing marks them done.")).to_be_visible()
        expect(dialog.get_by_role("list", name="Tasks to mark done").get_by_role("listitem")).to_have_text(["Outline", "Write the draft"])
        page.screenshot(path=str(evidence / f"finish-dialog-{width}-{theme}.png"))
        dialog.get_by_role("button", name="Cancel", exact=True).click()
        expect(finish).to_be_focused()
        expect(dialog).to_have_count(0)  # The page ignores presses until the pane has sunk away.
        finish.click()
        dialog.get_by_role("button", name="Mark 2 done and finish", exact=True).click()

        notice = section.get_by_role("region", name="“Essay” is finished", exact=True)
        expect(notice).to_be_focused()
        expect(section.get_by_role("heading", name="Essay", exact=True)).to_have_count(0)
        assert no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / f"finish-notice-{width}-{theme}.png"))
        notice.get_by_role("button", name="Start a new project", exact=True).click()
        field = section.get_by_label("New project")
        expect(field).to_be_focused()
        field.fill("Thesis")
        section.get_by_role("button", name="Add project", exact=True).click()
        expect(section.get_by_role("heading", name="Thesis", exact=True)).to_be_visible()
        expect(notice).to_have_count(0)

        modes = page.get_by_role("radiogroup", name="Tasks to show")
        modes.get_by_role("radio", name="History", exact=True).click()
        panel = section.get_by_role("region", name="Essay", exact=True)
        expect(panel.get_by_text("3 of 3 done", exact=True)).to_be_visible()
        expect(panel.get_by_text("Outline", exact=True)).to_be_hidden()
        panel.get_by_role("button", name="Completed tasks in Essay", exact=True).click()
        expect(panel.get_by_text("Outline", exact=True)).to_be_visible()
        assert no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / f"finish-history-{width}-{theme}.png"))
        panel.get_by_role("button", name="Reopen “Essay”", exact=True).click()
        expect(section.get_by_role("button", name="Reopen “Essay”", exact=True)).to_have_count(0)

        modes.get_by_role("radio", name="Active", exact=True).click()
        tasks = section.get_by_role("list", name="Tasks in Essay", exact=True)
        expect(tasks.get_by_role("checkbox", name="Pick a topic", exact=True)).to_be_checked()
        expect(tasks.get_by_role("checkbox", name="Outline", exact=True)).not_to_be_checked()
        expect(tasks.get_by_role("checkbox", name="Write the draft", exact=True)).not_to_be_checked()
    finally:
        page.close()
        service.stop()


# How far the visible words are from the button's own left and right edges. While the glass label
# animates, the button also holds a clipped copy for screen readers, which must not be measured.
TEXT_ROOM = """(button) => {
  const box = button.getBoundingClientRect();
  const label = button.querySelector(":scope > span[aria-hidden]") ?? button;
  const range = document.createRange();
  range.selectNodeContents(label);
  const rects = [...range.getClientRects()].filter((rect) => rect.width && rect.height);
  return Math.min(...rects.flatMap((rect) => [rect.left - box.left, box.right - rect.right]));
}"""


@pytest.mark.parametrize("width", [390, 640])
def test_finishing_the_last_long_project_shows_the_notice(browser, tmp_path, width):
    expect = playwright_sync.expect
    service = Service(tmp_path / f"finish-long-{width}", free_port()).start()
    page = browser.new_page(viewport={"width": width, "height": 800})
    try:
        for name, count in (("Biology", 12), ("History of art", 12), ("Essay", 30)):
            project = _create(service, "/api/projects", {"name": name})
            for number in range(1, count + 1):
                _create(service, "/api/tasks", {"title": f"{name} task {number}", "project_id": project["id"]})

        page.goto(service.url + "/#plan")
        open_screen(page, "Projects")
        section = page.get_by_role("region", name="Projects", exact=True)
        expect(section.get_by_role("checkbox", name="Essay task 30", exact=True)).to_have_count(1)
        section.get_by_role("button", name="Finish project “Essay”", exact=True).click()
        assert page.evaluate("window.scrollY") > 500
        dialog = page.get_by_role("dialog", name="Finish “Essay”?")
        confirm = dialog.get_by_role("button", name="Mark 30 done and finish", exact=True)
        expect(confirm).to_be_enabled()
        page.wait_for_timeout(500)  # the pane settles to its full size
        assert confirm.evaluate(TEXT_ROOM) >= 16
        cancel = dialog.get_by_role("button", name="Cancel", exact=True)
        assert confirm.bounding_box()["y"] <= cancel.bounding_box()["y"]
        confirm.click()

        notice = section.get_by_role("region", name="“Essay” is finished", exact=True)
        expect(notice).to_be_focused()
        expect(notice).to_be_in_viewport(ratio=1)
        page.wait_for_timeout(500)  # the closing dialog must not scroll the page back
        expect(notice).to_be_in_viewport(ratio=1)
    finally:
        page.close()
        service.stop()


@pytest.mark.parametrize("width,theme", [(390, "dark"), (640, "light"), (1200, "light")])
def test_another_default_lets_the_former_one_finish(browser, evidence, tmp_path, width, theme):
    expect = playwright_sync.expect
    service = Service(tmp_path / f"default-{width}", free_port()).start()
    page = browser.new_page(viewport={"width": width, "height": 800}, color_scheme=theme)
    try:
        _create(service, "/api/projects", {"name": "General"})
        _create(service, "/api/tasks", {"title": "Read notes"})  # Saved in the default project, Inbox.
        page.goto(service.url + "/#plan")
        open_screen(page, "Projects")
        section = page.get_by_role("region", name="Projects", exact=True)
        change = section.get_by_role("button", name="Change default", exact=True)
        change.click()
        dialog = page.get_by_role("dialog", name="Change the default project")
        page.wait_for_timeout(500)
        assert no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / f"default-dialog-{width}-{theme}.png"))
        page.keyboard.press("Escape")
        expect(change).to_be_focused()
        expect(dialog).to_have_count(0)
        change.click()
        dialog.get_by_label("Default project").select_option(label="General")
        dialog.get_by_role("button", name="Save", exact=True).click()
        expect(change).to_be_focused()  # Now on the new default, at the top.
        expect(dialog).to_have_count(0)
        assert no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / f"default-changed-{width}-{theme}.png"))
        section.get_by_role("button", name="Finish project “Inbox”", exact=True).click()
        page.get_by_role("button", name="Mark 1 done and finish", exact=True).click()
        expect(section.get_by_role("region", name="“Inbox” is finished", exact=True)).to_be_focused()
        _, listed = http_json("GET", service.url + "/api/projects")
        assert [(project["name"], project["is_default"], bool(project["completed_at"])) for project in listed["projects"]] == [("General", True, False), ("Inbox", False, True)]
    finally:
        page.close()
        service.stop()


def test_a_project_being_renamed_can_become_the_default(browser, tmp_path):
    expect = playwright_sync.expect
    service = Service(tmp_path / "default-rename", free_port()).start()
    page = browser.new_page(viewport={"width": 1200, "height": 800})
    try:
        _create(service, "/api/projects", {"name": "General"})
        page.goto(service.url + "/#plan")
        open_screen(page, "Projects")
        section = page.get_by_role("region", name="Projects", exact=True)
        section.get_by_role("button", name="Rename “General”", exact=True).click()
        field = section.get_by_label("Rename “General”")
        field.fill("General work")
        section.get_by_role("button", name="Change default", exact=True).click()
        dialog = page.get_by_role("dialog", name="Change the default project")
        dialog.get_by_label("Default project").select_option(label="General")
        dialog.get_by_role("button", name="Save", exact=True).click()
        expect(dialog).to_have_count(0)
        expect(section.get_by_role("heading", name="General", exact=True)).to_be_focused()  # Never on Finish project.
        expect(field).to_have_value("General work")
    finally:
        page.close()
        service.stop()
