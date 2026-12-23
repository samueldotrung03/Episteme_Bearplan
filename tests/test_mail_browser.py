"""Morning email in a real browser: connect both mailboxes, sort a suggestion, disconnect. Pretend Gmail only."""
from __future__ import annotations

import json
from datetime import date, timedelta
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import urlopen

import pytest

from backend.platform.paths import FRONTEND_DIST
from tests.conftest import Service, free_port, http_json
from tests.fake_mail import CLIENT
from tests.test_e2e_browser import browser, evidence, no_horizontal_overflow, playwright_sync

pytestmark = [pytest.mark.e2e, pytest.mark.skipif(not (FRONTEND_DIST / "index.html").is_file(), reason="frontend not built")]


def allow(link: str, mailbox: str) -> None:
    """What Google's page does after the user picks an account and presses Allow."""
    query = parse_qs(urlsplit(link).query)
    urlopen(f"{query['redirect_uri'][0]}/?{urlencode({'state': query['state'][0], 'code': mailbox})}", timeout=5).close()


@pytest.mark.parametrize("width,theme", [(390, "dark"), (1280, "light")])
def test_connect_both_mailboxes_sort_a_suggestion_and_disconnect(browser, evidence, tmp_path, width, theme):
    expect = playwright_sync.expect
    port = free_port()
    service = Service(tmp_path / "synthetic-mail-data", port, module="tests.mail_service").start()
    context = browser.new_context(viewport={"width": width, "height": 900}, color_scheme=theme, reduced_motion="reduce")
    page_errors: list[str] = []
    context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(service.url + "/") else route.abort())
    shot = lambda name: page.screenshot(path=str(evidence / f"mail-{name}-{width}-{theme}.png"), full_page=True)  # noqa: E731
    try:
        page = context.new_page()
        page.on("pageerror", lambda error: page_errors.append(str(error)))
        page.goto(service.url + "/#settings")
        page.get_by_role("link", name="Morning email Not set up").click()
        page.get_by_role("button", name="Add sign-in file").click()
        page.get_by_label("Google Desktop app JSON file").set_input_files(
            {"name": "client.json", "mimeType": "application/json", "buffer": json.dumps(CLIENT).encode()})
        page.get_by_role("button", name="Save sign-in file").click()
        for mailbox, name in (("berkeley", "Berkeley"), ("personal", "Personal Gmail")):
            with context.expect_page() as opened:
                page.get_by_role("button", name=f"Connect {name}").click()
            opened.value.close()
            allow(page.get_by_role("link", name="Open sign-in").get_attribute("href"), mailbox)
            expect(page.get_by_role("button", name=f"Disconnect {name}")).to_be_visible(timeout=10_000)
        expect(page.get_by_text("student@berkeley.edu · checked")).to_be_visible(timeout=10_000)
        expect(page.get_by_text("student@example.com · checked")).to_be_visible(timeout=10_000)
        assert no_horizontal_overflow(page)
        shot("settings")

        page.goto(service.url + "/#inbox")
        inbox = page.locator(".inbox-screen")
        expect(inbox.get_by_text("Submit the lab 3 report", exact=True)).to_have_count(1)  # Sent to both mailboxes.
        expect(inbox.get_by_text("Upload the verification form", exact=True)).to_be_visible()
        expect(inbox.get_by_text("Room change")).to_have_count(0)
        expect(inbox.get_by_text("Email checked")).to_be_visible()
        expect(inbox.get_by_role("link", name="Open in Gmail").first).to_have_attribute("rel", "noopener noreferrer")
        assert [task for task in http_json("GET", service.url + "/api/tasks")[1]["tasks"] if "lab 3" in task["title"]] == []
        page.get_by_role("button", name="Make a task: Submit the lab 3 report").click()
        tomorrow = (date.today() + timedelta(days=1)).isoformat()
        expect(page.get_by_label("Due date (optional)")).to_have_value(tomorrow)
        assert no_horizontal_overflow(page)
        shot("inbox")
        page.get_by_role("button", name="Add task").click()
        expect(inbox.get_by_text("1 to sort").first).to_be_visible()
        made = [task for task in http_json("GET", service.url + "/api/tasks")[1]["tasks"] if task["title"] == "Submit the lab 3 report"]
        assert len(made) == 1 and made[0]["deadline"] == tomorrow

        page.goto(service.url + "/#settings/mail")
        page.get_by_role("button", name="Disconnect Personal Gmail").click()
        page.get_by_role("checkbox").check()
        shot("disconnect")
        page.get_by_role("dialog").get_by_role("button", name="Disconnect", exact=True).click()
        expect(page.get_by_text("Personal Gmail is disconnected.")).to_be_visible()
        items = http_json("GET", service.url + "/api/inbox/items")[1]["items"]
        assert [item["text"] for item in items] == ["Submit the lab 3 report"]
        assert page_errors == []
    finally:
        context.close()
        if service.process and service.process.poll() is None:
            service.stop()
