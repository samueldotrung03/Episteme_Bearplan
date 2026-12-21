"""Verify Settings navigation with synthetic work and a disposable local service."""

import re
import threading
import time

import pytest
import uvicorn

from backend.app import create_app
from backend.storage.db import open_database

from backend.platform.paths import FRONTEND_DIST
from tests.conftest import free_port, http_json
from tests.test_e2e_browser import browser, evidence, frontend_dist, no_horizontal_overflow, open_screen, playwright_sync

pytestmark = [
    pytest.mark.e2e,
    pytest.mark.skipif(not (FRONTEND_DIST / "index.html").is_file(), reason="frontend not built"),
]


@pytest.fixture
def settings_url(tmp_path):
    port = free_port()
    app = create_app(open_database(tmp_path / "settings.sqlite3"), frontend_dist())
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    try:
        for _ in range(100):
            if server.started:
                break
            time.sleep(0.05)
        assert server.started
        yield f"http://127.0.0.1:{port}"
    finally:
        server.should_exit = True
        thread.join(10)


def current_link(nav, name):
    """The tab marked current for a screen: its own link, or More on phones where it lives."""
    link = nav.get_by_role("link", name=name, exact=True)
    return link if link.is_visible() else nav.get_by_role("link", name="More", exact=True)


def test_settings_returns_to_work_and_preserves_countdown(browser, evidence, settings_url):
    expect = playwright_sync.expect
    context = browser.new_context(viewport={"width": 640, "height": 800})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        _, project = http_json("POST", settings_url + "/api/projects", {"name": "Seminar"})
        _, task = http_json("POST", settings_url + "/api/tasks", {
            "title": "Read the primary source", "project_id": project["id"],
        })
        page.goto(settings_url + "/#plan")
        nav = page.get_by_role("navigation", name="Main navigation")
        settings = nav.get_by_role("link", name="Settings")
        heading = page.get_by_role("heading", name="Settings", exact=True)
        back = page.get_by_role("button", name="Back to work")
        sections = page.get_by_role("navigation", name="Settings sections")
        pane = page.locator(".settings-pane")
        google_row = pane.get_by_role("link", name=re.compile(r"^Google Calendar"))
        bcourses_row = pane.get_by_role("link", name=re.compile(r"^bCourses"))
        expect(nav.get_by_role("link", name="Plan")).to_have_attribute("aria-current", "page")
        views = page.get_by_role("navigation", name="Plan views")
        to_projects = nav.get_by_role("link", name="Projects", exact=True)
        to_plan = nav.get_by_role("link", name="Plan", exact=True)
        to_projects.click()
        expect(page.get_by_role("heading", name="Projects", exact=True)).to_be_visible()
        selected_project = page.get_by_role("heading", name="Seminar", exact=True)
        selected_project.click()
        expect(page.get_by_label(task["title"], exact=True)).to_be_visible()
        page.get_by_role("button", name="+ Add task", exact=True).click()
        page.get_by_label("Title", exact=True).fill("Keep this task draft")
        page.get_by_role("button", name="Keep draft while this page is open").click()
        expect(page.get_by_role("dialog")).to_have_count(0)
        to_plan.click()
        views.get_by_role("radio", name="Week").click()
        page.get_by_role("button", name="Next week").click()
        expect(page.get_by_role("button", name="Next week")).to_be_enabled()
        week = page.locator(".week-range").inner_text()
        # At 640px the week shows three days; below that a picker holds one. Reach the last day either way.
        later = page.get_by_role("button", name="Later days")
        while later.count() and later.is_enabled():
            later.click()
        picker = page.get_by_role("tablist", name="Selected day").get_by_role("tab").last
        if picker.is_visible():
            day, selected = picker, "aria-selected"
        else:
            day, selected = page.locator(".wk-day .wk-day-label").last, "aria-pressed"
        day.click()
        expect(day).to_have_attribute(selected, "true")

        to_projects.click()
        # The closed dialog no longer supplies page height; create scrollable
        # space to exercise returning to a scrolled work view.
        page.evaluate("document.body.style.minHeight = '1800px'")
        # Trigger the shared link while scrolled without Playwright moving it into view.
        page.evaluate("window.scrollTo(0, 300)")
        offset = page.evaluate("window.scrollY")
        assert offset > 0
        settings.evaluate("link => link.click()")
        expect(heading).to_be_focused()
        assert page.evaluate("window.scrollY") == 0
        assert no_horizontal_overflow(page)
        page.screenshot(path=evidence / "settings-640-light.png")
        back.focus()
        page.keyboard.press("Enter")
        expect(settings).to_be_focused()
        expect(selected_project).to_be_visible()
        page.get_by_role("button", name="Continue task draft").click()
        expect(page.get_by_label("Title", exact=True)).to_have_value("Keep this task draft")
        page.get_by_role("button", name="Keep draft while this page is open").click()
        expect(page.get_by_role("dialog")).to_have_count(0)
        to_plan.click()
        views.get_by_role("radio", name="Week").click()
        expect(page.locator(".week-range")).to_have_text(week)
        expect(day).to_have_attribute(selected, "true")
        to_projects.click()

        page.get_by_role("button", name="Start tracking", exact=True).click()
        page.get_by_label("Duration (minutes)").fill("20")
        page.get_by_role("button", name="Start focus").click()
        current = page.get_by_role("region", name="Current session")
        pause = current.get_by_role("button", name="Pause", exact=True)
        expect(pause).to_be_enabled()
        active = http_json("GET", settings_url + "/api/timer")[1]["active_session"]
        settings.click()
        back.click()
        expect(pause).to_be_enabled()
        assert http_json("GET", settings_url + "/api/timer")[1]["active_session"]["id"] == active["id"]
        pause.click()
        resume = current.get_by_role("button", name="Resume", exact=True)
        expect(resume).to_be_enabled()
        paused = http_json("GET", settings_url + "/api/timer")[1]["active_session"]

        for origin in ("Track", "Stats", "Assistant"):
            open_screen(page, origin)
            link = current_link(nav, origin)
            settings.focus()
            page.keyboard.press("Enter")
            expect(heading).to_be_focused()
            expect(page.get_by_role("complementary", name="Active countdown")).to_contain_text("Paused")
            if origin == "Track":
                bcourses_row.click()
                expect(page.locator(".settings-pane-title", has_text="bCourses")).to_be_visible()
                expect(page.get_by_label("Access token", exact=True)).to_be_visible()
            back.click()
            expect(link).to_have_attribute("aria-current", "page")
        expect(page.get_by_role("complementary", name="Active countdown")).to_contain_text(task["title"])
        assert http_json("GET", settings_url + "/api/timer")[1]["active_session"] == paused

        page.emulate_media(color_scheme="dark")
        for width in (1440, 800, 640, 320):
            page.set_viewport_size({"width": width, "height": 900})
            settings.click()
            expect(back).to_be_visible()
            expect(page.locator(".settings-pane-title", has_text="Connections")).to_be_visible()
            expect(google_row).to_be_visible()
            expect(bcourses_row).to_be_visible()
            assert no_horizontal_overflow(page)
            page.screenshot(path=evidence / f"settings-{width}-dark.png")
            page.go_back()
            expect(current_link(nav, "Assistant")).to_have_attribute("aria-current", "page")
        page.go_forward()
        expect(heading).to_be_focused()
        # A connection row opens its pane in place and moves focus to the pane heading.
        bcourses_row.click()
        expect(page.get_by_role("heading", name="bCourses", exact=True)).to_be_focused()
        assert page.evaluate("location.hash") == "#settings/bcourses"
        # Choosing Connections again goes back to the list (replacing history); tabs need a wider screen.
        page.set_viewport_size({"width": 800, "height": 900})
        sections.get_by_role("radio", name="Connections").click()
        google_row.click()
        expect(page.get_by_role("region", name="Google Calendar")).to_be_visible()
        expect(page.get_by_role("heading", name="Google Calendar", exact=True)).to_be_focused()
        expect(page.locator(".settings-pane-title", has_text="Google Calendar")).to_be_visible()
        # Switching panes replaces the history entry, so Back still returns to the origin screen.
        page.go_back()
        expect(current_link(nav, "Assistant")).to_have_attribute("aria-current", "page")
        page.go_forward()
        expect(page.get_by_role("region", name="Google Calendar")).to_be_visible()
        for target, title in (("#settings/assistant", "Assistant"), ("#settings/data", "Data"), ("#settings/bcourses", "bCourses")):
            page.goto(settings_url + "/" + target)
            expect(page.locator(".settings-pane-title", has_text=title)).to_be_visible()

        direct = context.new_page()
        direct.goto(settings_url + "/#settings")
        direct.get_by_role("button", name="Back to work").click()
        expect(direct.get_by_role("link", name="Plan", exact=True)).to_have_attribute("aria-current", "page")
        assert errors == []
    finally:
        context.close()


def _saved_bcourses_token(route, settings_url):
    """Serve the real connection status, reporting a saved bCourses token without storing one."""
    if route.request.method != "GET":
        route.fallback()
        return
    setup = route.fetch(url=settings_url + "/api/connections", method="GET").json()
    setup["bcourses"].update(set=True, saved_at="2026-11-06T12:00:00Z")
    route.fulfill(json=setup)


def test_credential_forms_retry_and_clear_transient_input(browser, settings_url, evidence):
    expect = playwright_sync.expect
    page = browser.new_page(viewport={"width": 640, "height": 800}, color_scheme="dark")
    token_requests = []
    google_requests = []
    pending_token = []

    def save_token(route):
        token_requests.append(route.request.method)
        if len(token_requests) in (1, 3):
            pending_token.append(route)
        else:
            route.fulfill(json={})

    def save_google(route):
        google_requests.append(route.request.method)
        if len(google_requests) == 1:
            route.fulfill(status=422, json={"error": {"message": "Choose a Desktop app file.", "field": "client_file"}})
        else:
            route.fulfill(json={})

    page.route("**/api/connections/bcourses", save_token)
    page.route("**/api/connections/google", save_google)
    try:
        # First connection: the token steps and an inline field, no dialog.
        page.goto(settings_url + "/#settings/bcourses")
        expect(page.get_by_role("link", name="Open bCourses")).to_have_attribute("href", "https://bcourses.berkeley.edu/profile/settings")
        inline = page.get_by_label("Access token", exact=True)
        expect(inline).to_have_attribute("type", "password")
        inline.fill("synthetic-token")
        with page.expect_request("**/api/connections/bcourses"):
            inline.press("Enter")
        expect(page.get_by_role("status").filter(has_text="Waiting for BearPlans")).to_be_visible()
        pending_token[0].fulfill(status=422, json={"error": {"message": "bCourses did not accept that token.", "field": "token"}})
        expect(page.get_by_role("alert")).to_have_text("bCourses did not accept that token.")
        expect(inline).to_be_focused()
        expect(inline).to_have_accessible_description(re.compile("bCourses did not accept that token."))
        expect(inline).to_have_value("synthetic-token")
        page.screenshot(path=evidence / "settings-bcourses-inline-error-640-dark.png")
        inline.fill("synthetic-retry")
        # From here on BearPlans reports the token as saved, which shows the connected pane.
        page.route("**/api/connections", lambda route: _saved_bcourses_token(route, settings_url))
        inline.press("Enter")
        expect(page.get_by_text("bCourses accepted your token. Choose the courses to follow below.")).to_be_visible()
        expect(page.get_by_label("Access token", exact=True)).to_have_count(0)

        # Replacing a saved token uses the dialog, which keeps the old token until accepted.
        trigger = page.get_by_role("button", name="Replace token")
        trigger.focus()
        page.keyboard.press("Enter")
        modal = page.get_by_role("dialog", name="Replace bCourses token")
        token = modal.get_by_label("New bCourses token")
        expect(token).to_be_focused()
        expect(token).to_have_attribute("type", "password")
        page.keyboard.press("Shift+Tab")
        assert not trigger.evaluate("node => node === document.activeElement")
        token.fill("synthetic-replacement")
        with page.expect_request("**/api/connections/bcourses"):
            token.press("Enter")
        expect(modal.get_by_role("button", name="Cancel")).to_be_disabled()
        expect(modal.get_by_role("status")).to_contain_text("Waiting for BearPlans")
        page.keyboard.press("Escape")
        expect(modal).to_be_visible()
        pending_token[1].fulfill(status=422, json={"error": {"message": "The previous token was kept.", "field": "token"}})
        alert = modal.get_by_role("alert")
        expect(alert).to_have_text("The previous token was kept.")
        expect(token).to_be_focused()
        expect(token).to_have_accessible_description("The previous token was kept.")
        expect(token).to_have_value("synthetic-replacement")
        token.fill("synthetic-replacement-retry")
        token.press("Enter")
        expect(modal).to_have_count(0)
        expect(trigger).to_be_focused()
        expect(page.get_by_text("bCourses accepted your token.", exact=False)).to_be_visible()
        trigger.click()
        expect(token).to_have_value("")
        token.fill("discard-this")
        page.keyboard.press("Escape")
        expect(modal).to_have_count(0)
        expect(trigger).to_be_focused()
        trigger.click()
        expect(token).to_have_value("")
        modal.get_by_role("button", name="Cancel").click()
        assert token_requests == ["PUT", "PUT", "PUT", "PUT"]

        # The tabs fold into a list on narrow screens, so open the pane by its address.

        page.evaluate("location.hash = '#google'")
        google = page.get_by_role("button", name="Add sign-in file")
        google.click()
        modal = page.get_by_role("dialog", name="Set up Google sign-in file")
        file = modal.get_by_label("Google Desktop app JSON file")
        submit = modal.get_by_role("button", name="Save sign-in file")
        file.set_input_files({"name": "oversized.json", "mimeType": "application/json", "buffer": b"x" * 17000})
        submit.click()
        expect(modal.get_by_role("alert")).to_contain_text("16 KB")
        assert not google_requests
        file.set_input_files({"name": "wrong.txt", "mimeType": "text/plain", "buffer": b"{}"})
        submit.click()
        expect(modal.get_by_role("alert")).to_contain_text("downloaded Google Desktop app JSON file")
        assert not google_requests
        file.set_input_files({"name": "web.json", "mimeType": "application/json", "buffer": b'{"web":{}}'})
        submit.click()
        expect(modal.get_by_role("alert")).to_have_text("Choose a Desktop app file.")
        assert file.evaluate("node => node.files.length") == 1
        page.screenshot(path=evidence / "settings-640-dark-file-error.png")
        file.set_input_files({"name": "desktop.json", "mimeType": "application/json", "buffer": b'{"installed":{}}'})
        submit.click()
        expect(modal).to_have_count(0)
        expect(google).to_be_focused()
        expect(page.get_by_text("Google sign-in file saved.", exact=False)).to_be_visible()
        google.click()
        assert file.evaluate("node => node.files.length") == 0
        page.keyboard.press("Escape")
        assert google_requests == ["PUT", "PUT"]
    finally:
        page.close()


def test_saved_bcourses_token_check_review_link_and_reviewed_disconnect(browser, evidence, settings_url, monkeypatch):
    from backend.platform.bcourses import TOKEN_KEY
    from backend.platform.secrets import write_secret

    # Isolate the credential even when this test is run without the guard plugin.
    from tempfile import TemporaryDirectory

    expect = playwright_sync.expect
    page = browser.new_page(viewport={"width": 640, "height": 800}, color_scheme="dark")
    with TemporaryDirectory() as temp, monkeypatch.context() as env:
        env.setenv("BEARPLANS_SECRETS_FILE", f"{temp}/settings.env")
        write_secret(TOKEN_KEY, "synthetic-settings-token")

        def check(route):
            if not failures:
                route.fulfill(status=502, json={"error": {"message": "bCourses is unreachable."}})
            else:
                setup = route.fetch(url=settings_url + "/api/connections", method="GET").json()
                setup["bcourses"].update(checked_at="2026-11-06T12:00:00Z", check_ok=False)
                route.fulfill(json=setup)
            failures.append(True)

        failures = []
        page.route("**/api/connections/bcourses/check", check)
        try:
            page.goto(settings_url + "/#settings/bcourses")
            expect(page.locator(".settings-pane").get_by_text("Token saved", exact=True)).to_be_visible()
            check_button = page.get_by_role("button", name="Check saved token")
            check_button.click()
            expect(page.get_by_text("Check could not be confirmed.", exact=False)).to_be_visible()
            expect(page.get_by_text("Last check rejected", exact=False)).to_have_count(0)
            check_button.click()
            expect(page.get_by_text("Last check rejected", exact=False)).to_be_visible()
            expect(page.locator(".settings-pane").get_by_text("bCourses refused the saved token", exact=True)).to_be_visible()

            # The Connections row carries the refusal (tabs replace history, so the pane is a hash away).
            sections = page.get_by_role("navigation", name="Settings sections")
            page.set_viewport_size({"width": 800, "height": 800})
            sections.get_by_role("radio", name="Connections").click()
            page.set_viewport_size({"width": 640, "height": 800})
            bcourses_row = page.locator(".settings-pane").get_by_role("link", name=re.compile(r"^bCourses"))
            expect(bcourses_row).to_contain_text("Token refused")
            bcourses_row.click()
            expect(page.get_by_role("heading", name="bCourses", exact=True)).to_be_visible()

            # The separate assignment review screen stays one link away (from the bCourses pane).
            page.get_by_role("link", name="Review assignments").click()
            expect(page.get_by_role("region", name="bCourses")).to_be_visible()
            page.go_back()
            expect(page.get_by_role("heading", name="bCourses", exact=True)).to_be_visible()

            trigger = page.get_by_role("button", name="Disconnect bCourses…")
            trigger.click()
            modal = page.get_by_role("dialog", name="Disconnect bCourses?")
            cancel = modal.get_by_role("button", name="Cancel")
            expect(cancel).to_be_focused()
            expect(modal).to_contain_text("Course selections, cached assignments and the tasks you added stay as your own")
            page.screenshot(path=evidence / "settings-bcourses-disconnect-640-dark.png")
            page.keyboard.press("Escape")
            expect(modal).to_have_count(0)
            expect(trigger).to_be_focused()
            assert http_json("GET", settings_url + "/api/connections")[1]["bcourses"]["set"]

            trigger.click()
            cancel.click()
            expect(trigger).to_be_focused()
            trigger.click()
            page.route("**/api/connections/bcourses", lambda route: route.fulfill(
                status=503, json={"error": {"message": "The token was not removed."}}
            ), times=1)
            confirm = modal.get_by_role("button", name="Disconnect", exact=True)
            confirm.click()
            expect(modal.get_by_role("alert")).to_contain_text("Disconnect could not be confirmed")
            confirm.click()
            expect(modal).to_have_count(0)
            expect(page.get_by_text("bCourses disconnected. Its token was removed from BearPlans.")).to_be_visible()
            expect(page.get_by_label("Access token", exact=True)).to_be_focused()
            assert no_horizontal_overflow(page)
            page.reload()
            expect(page.get_by_label("Access token", exact=True)).to_be_visible()
            expect(check_button).to_have_count(0)
            assert not http_json("GET", settings_url + "/api/connections")[1]["bcourses"]["set"]
        finally:
            page.close()


@pytest.mark.parametrize("width,height", [(640, 800), (800, 900), (1440, 900)])
@pytest.mark.parametrize("theme", ["light", "dark"])
def test_settings_layout_and_keyboard_dialog_at_review_sizes(browser, settings_url, evidence, width, height, theme):
    expect = playwright_sync.expect
    page = browser.new_page(viewport={"width": width, "height": height}, color_scheme=theme)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        page.goto(settings_url + "/#settings")
        heading = page.get_by_role("heading", name="Settings", exact=True)
        expect(heading).to_be_focused()
        pane = page.locator(".settings-pane")
        sections = page.get_by_role("navigation", name="Settings sections")
        expect(pane.get_by_role("link", name=re.compile(r"^Google Calendar"))).to_be_visible()
        expect(pane.get_by_role("link", name=re.compile(r"^bCourses"))).to_be_visible()
        expect(page.get_by_text("BearPlans only talks to the services you connect here.", exact=False)).to_be_visible()
        assert no_horizontal_overflow(page)
        shell = page.locator("section.settings-shell").evaluate("el => el.getBoundingClientRect().width")
        if width >= 1440:
            # The shell uses the page. The 224px list stays; the pane grows past the old 704px.
            assert shell > 960
            # The sections are now tabs beside the title, not a 224px column: they fit inside the shell.
            tabs = sections.evaluate("el => { const r = el.getBoundingClientRect(); return [r.left, r.right]; }")
            shell_box = page.locator("section.settings-shell").evaluate("el => { const r = el.getBoundingClientRect(); return [r.left, r.right]; }")
            assert shell_box[0] <= tabs[0] and tabs[1] <= shell_box[1]
            assert pane.evaluate("el => el.getBoundingClientRect().width") > 704
        else:
            assert shell <= 960
        back = page.get_by_role("button", name="Back to work")
        back.evaluate("el => el.focus({focusVisible: true})")
        assert back.evaluate("el => getComputedStyle(el).outlineWidth") == "2px"
        page.screenshot(path=evidence / f"settings-review-{width}-{theme}.png", full_page=True)

        page.evaluate("location.hash = '#settings/bcourses'")
        field = page.get_by_label("Access token", exact=True)
        field.evaluate("el => el.focus({focusVisible: true})")
        assert field.evaluate("el => parseFloat(getComputedStyle(el).outlineWidth)") >= 2
        assert no_horizontal_overflow(page)
        page.screenshot(path=evidence / f"settings-bcourses-{width}-{theme}.png", full_page=True)

        page.evaluate("location.hash = '#google'")
        trigger = page.get_by_role("button", name="Add sign-in file")
        trigger.focus()
        page.keyboard.press("Enter")
        dialog = page.get_by_role("dialog", name="Set up Google sign-in file")
        expect(dialog.get_by_label("Google Desktop app JSON file")).to_be_focused()
        assert no_horizontal_overflow(page)
        page.screenshot(path=evidence / f"settings-dialog-{width}-{theme}.png")
        page.keyboard.press("Escape")
        expect(dialog).to_have_count(0)
        expect(trigger).to_be_focused()
        assert errors == []
    finally:
        page.close()


def test_credential_error_exposes_name_and_description_in_accessibility_tree(browser, settings_url):
    page = browser.new_page(viewport={"width": 640, "height": 800})
    page.route("**/api/connections/bcourses", lambda route: route.fulfill(
        status=422, json={"error": {"message": "The previous token was kept.", "field": "token"}}
    ))
    try:
        page.goto(settings_url + "/#settings/bcourses")
        field = page.get_by_label("Access token", exact=True)
        # The kit's glass field drops input that arrives before it has set itself up, so wait for it.
        playwright_sync.expect(page.locator(".settings-setup-inline [data-glass-ready]").first).to_be_attached()
        field.fill("synthetic-token")
        playwright_sync.expect(field).to_have_value("synthetic-token")
        page.get_by_role("button", name="Connect", exact=True).click()
        playwright_sync.expect(field).to_have_accessible_description(re.compile("The previous token was kept."))
        playwright_sync.expect(field).to_be_focused()

        cdp = page.context.new_cdp_session(page)
        tree = cdp.send("Accessibility.getFullAXTree")["nodes"]
        controls = [node for node in tree if node.get("role", {}).get("value") == "textbox"
                    and node.get("name", {}).get("value") == "Access token"]
        assert len(controls) == 1
        assert "The previous token was kept." in controls[0]["description"]["value"]
        assert any(node.get("role", {}).get("value") == "navigation"
                   and node.get("name", {}).get("value") == "Settings sections" for node in tree)
        assert any(node.get("role", {}).get("value") == "alert" for node in tree)
    finally:
        page.close()


@pytest.mark.parametrize("theme", ["light", "dark"])
def test_settings_at_actual_chrome_200_percent_zoom(settings_url, tmp_path, evidence, theme):
    expect = playwright_sync.expect
    with playwright_sync.sync_playwright() as playwright:
        context = playwright.chromium.launch_persistent_context(
            str(tmp_path / "chrome-profile"), channel="chrome", headless=True,
            viewport={"width": 640, "height": 800}, device_scale_factor=1, color_scheme=theme,
        )
        try:
            settings = context.new_page()
            settings.goto("chrome://settings/appearance")
            zoom = settings.locator("select").filter(has_text="200%")
            zoom.select_option(label="200%")
            expect(zoom).to_have_value("2")
            page = context.new_page()
            page.goto(settings_url + "/#settings")
            assert page.evaluate("window.devicePixelRatio") == 2
            assert page.evaluate("window.innerWidth") == 320
            pane = page.locator(".settings-pane")
            sections = page.get_by_role("navigation", name="Settings sections")
            expect(pane.get_by_role("link", name=re.compile(r"^Google Calendar"))).to_be_visible()
            expect(pane.get_by_role("link", name=re.compile(r"^bCourses"))).to_be_visible()
            assert no_horizontal_overflow(page)
            page.screenshot(path=evidence / f"settings-200-percent-{theme}.png", full_page=True)

            page.evaluate("location.hash = '#settings/bcourses'")
            field = page.get_by_label("Access token", exact=True)
            field.scroll_into_view_if_needed()
            expect(field).to_be_in_viewport()
            expect(page.get_by_role("button", name="Connect", exact=True)).to_be_visible()
            assert no_horizontal_overflow(page)
            page.screenshot(path=evidence / f"settings-bcourses-200-percent-{theme}.png", full_page=True)

            page.evaluate("location.hash = '#google'")
            google = page.get_by_role("button", name="Add sign-in file")
            google.click()
            dialog = page.get_by_role("dialog", name="Set up Google sign-in file")
            expect(dialog.get_by_label("Google Desktop app JSON file")).to_be_focused()
            box = dialog.bounding_box()
            assert box is not None and box["y"] >= 0 and box["y"] + box["height"] <= 400
            cancel = dialog.get_by_role("button", name="Cancel")
            cancel.scroll_into_view_if_needed()
            expect(cancel).to_be_in_viewport()
            assert no_horizontal_overflow(page)
            page.screenshot(path=evidence / f"settings-google-dialog-200-percent-{theme}.png")
            page.keyboard.press("Escape")
            expect(google).to_be_focused()
        finally:
            context.close()
