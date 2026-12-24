"""ChatGPT and Claude lists end to end: the real connector, a real service, the Inbox and Settings."""
from __future__ import annotations

import pytest

from backend.platform.paths import FRONTEND_DIST
from tests.conftest import Service, free_port, http_json
from tests.test_ai_connector_stdio import Connector
from tests.test_e2e_browser import browser, evidence, no_horizontal_overflow, open_screen, playwright_sync

pytestmark = [pytest.mark.e2e, pytest.mark.skipif(not (FRONTEND_DIST / "index.html").is_file(), reason="frontend not built")]

TASKS = [{"title": "Review chapters 1 to 4", "deadline": "2099-12-25", "estimate_minutes": 60, "notes": "Focus on the diagrams"},
         {"title": "Practice exam", "deadline": "2099-12-25", "planned_date": "2099-12-24"},
         {"title": "<b>Email</b> the study group about a very long title " + "word " * 20}]


@pytest.mark.parametrize("width,theme", [(390, "dark"), (1440, "light")])
def test_connect_send_review_add_and_undo(browser, evidence, tmp_path, width, theme):
    expect = playwright_sync.expect
    service = Service(tmp_path / "lists data", free_port()).start()
    context = browser.new_context(viewport={"width": width, "height": 900}, color_scheme=theme, reduced_motion="reduce")
    errors: list[str] = []
    connector = None

    def titles():
        return [task["title"] for task in http_json("GET", service.url + "/api/tasks")[1]["tasks"]]

    def projects():
        return [project["name"] for project in http_json("GET", service.url + "/api/projects")[1]["projects"]]

    try:
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(service.url + "/#settings")
        page.get_by_role("link", name="ChatGPT and Claude Not connected").click()
        settings = page.get_by_role("region", name="Settings", exact=True)
        settings.get_by_role("button", name="Connect", exact=True).click()
        expect(settings.get_by_label("Claude setup command")).to_contain_text("--add-to-claude")
        assert no_horizontal_overflow(page)
        page.screenshot(path=evidence / f"ai-settings-{width}-{theme}.png")

        view = http_json("GET", service.url + "/api/ai/connection")[1]
        connector = Connector(view)
        connector.hello("Sophia")
        assert connector.call("propose_tasks", {"project": "Biology Final", "tasks": TASKS})[0] is False
        assert titles() == [] and "Biology Final" not in projects()

        page.goto(service.url + "/#plan")
        open_screen(page, "Inbox")
        card = page.get_by_role("article", name="New project: Biology Final")
        expect(card.get_by_text("From ChatGPT")).to_be_visible()
        expect(card.get_by_text("<b>Email</b> the study group")).to_be_visible()
        assert no_horizontal_overflow(page)
        page.screenshot(path=evidence / f"ai-inbox-{width}-{theme}.png", full_page=True)
        last = card.get_by_role("checkbox").nth(2)
        last.focus()
        page.keyboard.press("Space")
        expect(last).not_to_be_checked()
        add = card.get_by_role("button", name="Add 2 tasks", exact=True)
        add.focus()
        page.keyboard.press("Enter")
        expect(page.get_by_text("Added 2 tasks to Biology Final.")).to_be_visible()
        assert sorted(titles()) == ["Practice exam", "Review chapters 1 to 4"] and "Biology Final" in projects()
        assert "already reviewed" in connector.call("propose_tasks", {"project": "Biology Final", "tasks": TASKS})[1]

        open_screen(page, "Projects")
        expect(page.get_by_role("list", name="Tasks in Biology Final")).to_be_visible()
        open_screen(page, "Inbox")
        page.reload()  # Undo survives a reload.
        page.get_by_role("button", name="Undo adding 2 tasks to Biology Final", exact=True).click()
        expect(page.get_by_text("Undone. Those tasks were removed.")).to_be_visible()
        assert titles() == [] and "Biology Final" not in projects()
        open_screen(page, "Projects")
        expect(page.get_by_text("Biology Final")).to_have_count(0)

        page.goto(service.url + "/#settings/ai")
        settings.get_by_role("button", name="Disconnect…").click()
        page.get_by_role("dialog").get_by_role("button", name="Disconnect", exact=True).click()
        expect(settings.get_by_text("Not connected")).to_be_visible()
        assert connector.call("list_projects")[0] is True
        assert errors == []
    finally:
        if connector:
            connector.process.kill()
        context.close()
        service.kill()
