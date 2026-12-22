"""Inbox against a real local service and disposable data, with one lost response and a restart."""

from __future__ import annotations

import json

import pytest

from backend.platform.paths import FRONTEND_DIST
from tests.conftest import Service, free_port, http_json
from tests.test_e2e_browser import browser, evidence, no_horizontal_overflow, open_screen, playwright_sync

pytestmark = [pytest.mark.e2e, pytest.mark.skipif(not (FRONTEND_DIST / "index.html").is_file(), reason="frontend not built")]

THOUGHT = "Finish Q3, ask about lab, save coding idea"


@pytest.mark.parametrize("width,theme", [(390, "dark"), (1280, "light")])
def test_capture_survives_a_lost_response_then_splits_and_sorts(browser, evidence, tmp_path, width, theme):
    expect = playwright_sync.expect
    data = tmp_path / "synthetic-inbox-data"
    port = free_port()
    service = Service(data, port).start()
    context = browser.new_context(viewport={"width": width, "height": 900}, color_scheme=theme, reduced_motion="reduce")
    external, page_errors, console, creates = [], [], [], []
    context.on("request", lambda request: None if request.url.startswith(service.url + "/") else external.append(request.url))
    context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(service.url + "/") else route.abort())

    def lose_first_create(route):
        if route.request.method != "POST":
            route.continue_()
            return
        creates.append(json.loads(route.request.post_data))
        if len(creates) == 1:
            assert route.fetch().status == 200
            route.abort("connectionreset")
        else:
            route.continue_()

    def items():
        status, body = http_json("GET", service.url + "/api/inbox/items")
        assert status == 200
        return body["items"]

    def tasks_named(title):
        status, body = http_json("GET", service.url + "/api/tasks")
        assert status == 200
        return [task for task in body["tasks"] if task["title"] == title]

    try:
        assert http_json("POST", service.url + "/api/tasks", {"title": "Synthetic task must stay unchanged"})[0] == 201
        kept = tasks_named("Synthetic task must stay unchanged")
        sessions = http_json("GET", service.url + "/api/sessions")
        assert sessions[0] == 200

        page = context.new_page()
        page.on("pageerror", lambda error: page_errors.append(str(error)))
        page.on("console", lambda entry: console.append(entry.text))
        page.route(service.url + "/api/inbox/items", lose_first_create)
        page.goto(service.url + "/#feed")
        open_screen(page, "Inbox")
        region = page.get_by_role("region", name="Inbox", exact=True)
        expect(region.get_by_text("Nothing to sort", exact=True)).to_be_visible()
        assert page.url.endswith("/#inbox")

        box = region.get_by_label("New item")
        box.fill(THOUGHT)
        box.press("Enter")
        check = region.get_by_role("button", name="Check save", exact=True)
        expect(check).to_be_visible()
        expect(region.get_by_role("alert")).to_contain_text(THOUGHT)
        expect(box).to_have_value(THOUGHT)
        assert no_horizontal_overflow(page)
        page.screenshot(path=evidence / f"inbox-unconfirmed-{width}-{theme}.png", full_page=True)

        page.reload()
        expect(region.get_by_role("alert")).to_contain_text(THOUGHT)
        expect(box).to_have_value(THOUGHT)
        assert len(creates) == 1
        check.click()
        expect(region.get_by_text("Added to Inbox.", exact=True)).to_be_visible()
        expect(box).to_have_value("")
        assert len(creates) == 2 and creates[0] == creates[1]
        assert [item["text"] for item in items()] == [THOUGHT]

        region.get_by_role("button", name=f"More: {THOUGHT}", exact=True).click()
        page.get_by_role("menuitem", name="Split", exact=True).click()
        expect(region.get_by_label("Part 1", exact=True)).to_be_focused()
        expect(region.get_by_label("Part 3", exact=True)).to_have_value("save coding idea")
        assert no_horizontal_overflow(page)
        page.screenshot(path=evidence / f"inbox-split-{width}-{theme}.png", full_page=True)
        region.get_by_role("button", name="Split into 3 items", exact=True).click()
        expect(region.get_by_text("Split into 3 items.", exact=True)).to_be_visible()
        expect(region.get_by_text("3 to sort", exact=True)).to_be_visible()

        region.get_by_role("button", name="Make a task: Finish Q3", exact=True).click()
        form = region.get_by_role("form", name="Make a task: Finish Q3", exact=True)
        expect(form.get_by_label("Title", exact=True)).to_have_value("Finish Q3")
        today = http_json("GET", service.url + "/api/planning")[1]["today"]
        expect(form.get_by_label("Day", exact=True)).to_have_value(today)
        assert no_horizontal_overflow(page)
        page.screenshot(path=evidence / f"inbox-task-{width}-{theme}.png", full_page=True)
        form.get_by_role("button", name="Add task", exact=True).click()
        expect(region.get_by_text("Added to Today.", exact=True)).to_be_visible()
        region.get_by_role("button", name="Open Today", exact=True).click()
        today_region = page.get_by_role("region", name="Today", exact=True)
        expect(today_region.locator(".today-row").filter(has_text="Finish Q3")).to_have_count(1)
        assert len(tasks_named("Finish Q3")) == 1

        open_screen(page, "Inbox")
        region.get_by_role("button", name="More: save coding idea", exact=True).click()
        page.get_by_role("menuitem", name="Park", exact=True).click()
        expect(region.get_by_text("Parked.", exact=True)).to_be_visible()
        expect(region.locator("#inbox-list-heading")).to_be_focused()

        def expect_sorted_state():
            expect(region.get_by_text("1 to sort", exact=True)).to_be_visible()
            expect(region.get_by_role("button", name="Make a task: ask about lab", exact=True)).to_be_visible()
            expect(region.get_by_role("button", name="More: save coding idea", exact=True)).to_have_count(0)
            region.get_by_role("radio", name="Set aside", exact=True).click()
            expect(region.get_by_role("button", name="Move back: save coding idea", exact=True)).to_be_visible()
            assert no_horizontal_overflow(page)

        expect_sorted_state()
        before = items()
        assert {item["text"]: item["status"] for item in before} == {
            THOUGHT: "split", "Finish Q3": "linked", "ask about lab": "open", "save coding idea": "parked",
        }

        assert service.stop() == 0
        service = Service(data, port).start()
        page.reload()
        expect_sorted_state()
        page.screenshot(path=evidence / f"inbox-aside-{width}-{theme}.png", full_page=True)
        assert items() == before
        assert len(tasks_named("Finish Q3")) == 1
        assert tasks_named("Synthetic task must stay unchanged") == kept
        assert http_json("GET", service.url + "/api/sessions") == sessions
        assert not external and not page_errors
        assert not any("coding idea" in text for text in console)
    finally:
        context.close()
        service.kill()
