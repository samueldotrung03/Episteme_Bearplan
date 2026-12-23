"""The Today projection uses the real local service and task records."""
import base64
from urllib.parse import unquote
from uuid import uuid4

import pytest
from tests.conftest import Service, free_port, http_json
from tests.test_e2e_browser import browser, evidence, no_horizontal_overflow, playwright_sync


def _brand_logo(url: str, filename: str, marker: str) -> bool:
    """True for a built asset URL or an inlined SVG data URI of this mark."""
    if filename in url:
        return True
    if not url.startswith("data:"):
        return False
    header, _, payload = url.partition(",")
    if "base64" in header:
        text = base64.b64decode(payload).decode("utf-8", "replace")
    else:
        text = unquote(payload)
    return filename in text or marker in text

pytestmark = pytest.mark.e2e

@pytest.mark.parametrize("width,theme", [(375, "dark"), (640, "light"), (1440, "dark")])
def test_today_completion_reopen_and_focus(browser, evidence, tmp_path, width, theme):
    expect = playwright_sync.expect
    service = Service(tmp_path / f"today-{width}", free_port()).start()
    context = browser.new_context(viewport={"width": width, "height": 900}, color_scheme=theme)
    try:
        _, project = http_json("POST", service.url + "/api/projects", {"name": "Seminar"})
        _, task = http_json("POST", service.url + "/api/tasks", {"title": "Read the primary source", "project_id": project["id"]})
        _, planning = http_json("GET", service.url + "/api/planning")
        http_json("POST", service.url + "/api/placements", {"task_id": task["id"], "planned_date": planning["today"]})
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(service.url + "/#plan")
        nav = page.get_by_role("navigation", name="Main navigation")
        # Atelier app bar: Feed first, then Plan, Track, Projects, plus Settings. Wide screens add Stats and
        # Assistant; phones (640px and below) hold five tabs and reach them under More.
        # bCourses and Google live in Settings.
        phone = width <= 640
        for name in ("Feed", "Plan", "Track", "Projects", "Settings") + (("More",) if phone else ("Stats", "Assistant")):
            expect(nav.get_by_role("link", name=name, exact=True)).to_be_visible()
        for name in ("Stats", "Assistant") if phone else ("More",):
            expect(nav.get_by_role("link", name=name, exact=True)).to_have_count(0)
        expect(nav.get_by_role("link", name="Plan")).to_have_attribute("aria-current", "page")
        for name in ("bCourses", "Google"):
            expect(nav.get_by_role("link", name=name, exact=True)).to_have_count(0)
        settings_icon = nav.get_by_role("link", name="Settings").locator(".icon")
        settings_box = settings_icon.bounding_box()
        assert settings_box and round(settings_box["width"]) == 14 and round(settings_box["height"]) == 14
        mark = page.locator(".app-brand img.app-brand-mark")
        # The prototype brand is the word alone: the themed mark stays in the page but is not shown.
        expect(mark).to_be_hidden()
        expect(page.locator(".app-brand h1")).to_be_visible()
        page.wait_for_function(
            """() => {
              const el = document.querySelector(".app-brand img.app-brand-mark");
              return !!el && el.complete && el.naturalWidth > 0;
            }"""
        )
        chosen = "lotus-16a-gilded-nocturne" if theme == "dark" else "lotus-16b-ivory-gilded"
        marker = "bg-16a" if theme == "dark" else "bg-16b"
        current = mark.evaluate("el => el.currentSrc")
        assert _brand_logo(current, chosen, marker), current
        today = page.get_by_role("region", name="Today")
        checkbox = today.get_by_role("checkbox", name="Read the primary source — Seminar")
        expect(checkbox).to_be_visible()
        expect(today.get_by_text("Seminar", exact=True)).to_be_visible()
        streak = today.get_by_role("region", name="Saved focus activity")
        expect(streak.get_by_text("0 days focused")).to_be_visible()
        # Focus activity card: seven 28 px day dots with today shown as a dashed ring.
        dots = streak.locator(".today-streak-dot")
        expect(dots).to_have_count(7)
        assert all(round(dots.nth(i).bounding_box()["width"]) == 28 for i in range(7))
        expect(streak.locator(".today-streak-dot.today")).to_have_count(1)
        assert no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / f"today-{width}-{theme}.png"), full_page=True)
        checkbox.focus()
        page.keyboard.press("Space")
        completed = today.get_by_role("button", name="Completed · 1")
        expect(completed).to_be_focused()
        completed.click()
        done = today.get_by_role("checkbox", name="Read the primary source — Seminar")
        expect(done).to_be_checked()
        done.focus()
        page.keyboard.press("Space")
        expect(checkbox).to_be_focused()
        expect(checkbox).not_to_be_checked()
        assert not errors
    finally:
        context.close()
        service.stop()


def test_today_many_tasks_remain_reachable_and_start_correct_task(browser, tmp_path):
    expect = playwright_sync.expect
    service = Service(tmp_path / "today-many", free_port()).start()
    context = browser.new_context(viewport={"width": 640, "height": 800})
    try:
        _, planning = http_json("GET", service.url + "/api/planning")
        last = None
        for index in range(7):
            _, task = http_json("POST", service.url + "/api/tasks", {"title": f"Sample task {index + 1}"})
            http_json("POST", service.url + "/api/placements", {"task_id": task["id"], "planned_date": planning["today"]})
            last = task
        page = context.new_page()
        page.goto(service.url + "/#plan")
        today = page.get_by_role("region", name="Today")
        # The counts sit under the Plan › Today heading since the prototype head (Dec 11).
        expect(page.locator(".plan-heading-block .sub")).to_have_text("7 to do · 0 done")
        start = today.get_by_role("button", name="Start Sample task 7")
        row = today.locator(".today-row", has_text="Sample task 7")
        row.scroll_into_view_if_needed()
        row.hover()
        expect(start).to_be_visible()
        start.click()
        expect(page.get_by_role("combobox", name="Task to track", exact=True)).to_contain_text(last["title"])
        assert no_horizontal_overflow(page)
    finally:
        context.close()
        service.stop()

@pytest.mark.parametrize("width,theme", [(375, "dark"), (640, "light"), (1440, "dark")])
def test_plan_views_preserve_draft_and_week(browser, evidence, tmp_path, width, theme):
    expect = playwright_sync.expect
    service = Service(tmp_path / f"plan-views-{width}", free_port()).start()
    page = browser.new_page(viewport={"width": width, "height": 900}, color_scheme=theme)
    try:
        page.goto(service.url + "/#plan")
        nav = page.get_by_role("navigation", name="Plan views")
        today = nav.get_by_role("radio", name="Today")
        week = nav.get_by_role("radio", name="Week")
        main = page.get_by_role("navigation", name="Main navigation")
        projects = main.get_by_role("link", name="Projects", exact=True)
        plan = main.get_by_role("link", name="Plan", exact=True)
        expect(today).to_have_attribute("aria-checked", "true")
        expect(page.get_by_role("region", name="Today")).to_be_visible()
        expect(page.locator(".weekly-planner")).to_be_hidden()
        projects.focus()
        page.keyboard.press("Enter")
        page.get_by_role("button", name="+ Add task", exact=True).click()
        title = page.get_by_label("Title", exact=True)
        title.fill("Keep this draft")
        page.get_by_role("button", name="Keep draft while this page is open").click()
        expect(page.get_by_role("dialog")).to_have_count(0)
        plan.click()
        week.click()
        expect(page.get_by_role("region", name="Weekly plan")).to_be_visible()
        heading = page.locator(".week-range")
        previous_week = heading.inner_text()
        page.get_by_role("button", name="Next week").click()
        expect(heading).not_to_have_text(previous_week)
        viewed_week = heading.inner_text()
        today.click()
        expect(page.get_by_role("region", name="Today")).to_be_visible()
        expect(page.locator(".weekly-planner")).to_be_hidden()
        projects.click()
        page.get_by_role("button", name="Continue task draft").click()
        expect(title).to_have_value("Keep this draft")
        page.get_by_role("button", name="Keep draft while this page is open").click()
        expect(page.get_by_role("dialog")).to_have_count(0)
        plan.click()
        week.click()
        expect(heading).to_have_text(viewed_week)
        assert no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / f"plan-week-{width}-{theme}.png"))
        assert not page.locator(":focus").evaluate("node => node.closest('[hidden]') !== null")
    finally:
        page.close()
        service.stop()


@pytest.mark.parametrize("width,theme", [(375, "dark"), (1440, "light")])
def test_today_earlier_unfinished_move_to_today(browser, evidence, tmp_path, width, theme):
    """B1 on Today: past-planned unfinished work is listed and can be planned for today."""
    import datetime as dt
    expect = playwright_sync.expect
    service = Service(tmp_path / f"earlier-{width}", free_port()).start()
    page = browser.new_page(viewport={"width": width, "height": 900}, color_scheme=theme)
    try:
        _, project = http_json("POST", service.url + "/api/projects", {"name": "CS 61A"})
        _, planning = http_json("GET", service.url + "/api/planning")
        today = dt.date.fromisoformat(planning["today"])
        for title, offset in (("Finish the lab write-up", 2), ("Email the TA", 9)):
            _, task = http_json("POST", service.url + "/api/tasks", {"title": title, "project_id": project["id"], "estimate_minutes": 30})
            code, _ = http_json("POST", service.url + "/api/placements", {"task_id": task["id"], "planned_date": (today - dt.timedelta(days=offset)).isoformat()})
            assert code < 300
        page.goto(service.url + "/#plan")
        today_view = page.get_by_role("region", name="Today")
        toggle = today_view.get_by_role("button", name="Earlier unfinished · 2")
        expect(toggle).to_be_visible()
        toggle.click()
        earlier = today_view.get_by_role("list", name="Earlier unfinished tasks")
        expect(earlier.get_by_text("Finish the lab write-up", exact=True)).to_be_visible()
        expect(earlier).to_contain_text("CS 61A · from")
        assert no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / f"today-earlier-{width}-{theme}.png"), full_page=True)
        today_view.get_by_role("button", name="Move both to today").click()
        expect(toggle).to_have_count(0)
        expect(today_view.locator(".today-list").first).to_contain_text("Finish the lab write-up")
        expect(today_view.locator(".today-list").first).to_contain_text("Email the TA")
        expect(page.locator(".plan-heading-block .sub")).to_have_text("2 to do · 0 done · 1h planned")
    finally:
        page.close()
        service.stop()


def test_today_reorder_keeps_start_time_and_a_conflict_can_be_retried(browser, tmp_path):
    """Within-day order on Today: keyboard and drag, then a stale 409 that refresh clears."""
    import json
    expect = playwright_sync.expect
    service = Service(tmp_path / "today-order", free_port()).start()
    page = browser.new_page(viewport={"width": 1440, "height": 900}, locale="en-US")
    try:
        _, planning = http_json("GET", service.url + "/api/planning")
        _, morning = http_json("POST", service.url + "/api/tasks", {"title": "Morning reading"})
        _, afternoon = http_json("POST", service.url + "/api/tasks", {"title": "Afternoon reading"})
        _, first = http_json("POST", service.url + "/api/placements", {"task_id": morning["id"], "planned_date": planning["today"]})
        _, second = http_json("POST", service.url + "/api/placements", {"task_id": afternoon["id"], "planned_date": planning["today"]})
        assert http_json("PUT", service.url + f"/api/placements/{first['id']}/time", {"start_time": "14:00"})[0] == 200
        assert http_json("PUT", service.url + f"/api/placements/{second['id']}/time", {"start_time": "09:30"})[0] == 200
        page.goto(service.url + "/#plan")
        today = page.get_by_role("region", name="Today")
        expect(today.get_by_text("14:00", exact=True)).to_be_visible()
        expect(today.get_by_text("09:30", exact=True)).to_be_visible()
        for width in (640, 800, 1440):
            page.set_viewport_size({"width": width, "height": 900})
            assert no_horizontal_overflow(page)
        page.set_viewport_size({"width": 1440, "height": 900})
        def move(title, direction):
            row = today.locator(".today-row", has_text=title)
            row.hover()
            row.get_by_role("button", name=f"More actions for {title}", exact=True).click()
            page.get_by_role("menuitem", name=f"Move {direction}", exact=True).click()

        move("Morning reading", "later")
        expect(today.locator(".today-row").first).to_contain_text("Afternoon reading")
        ordered = http_json("GET", service.url + "/api/planning")[1]["placements"]
        by_id = {item["id"]: item for item in ordered}
        assert by_id[first["id"]]["position"] == 1 and by_id[first["id"]]["start_time"] == "14:00"
        assert by_id[second["id"]]["position"] == 0 and by_id[second["id"]]["start_time"] == "09:30"
        grip = today.get_by_role("img", name="Reorder “Afternoon reading” in today", exact=True)
        grip.drag_to(today.locator(".today-row", has_text="Morning reading"))
        dragged = http_json("GET", service.url + "/api/planning")[1]["placements"]
        by_id = {item["id"]: item for item in dragged}
        assert by_id[second["id"]]["position"] == 1 and by_id[second["id"]]["start_time"] == "09:30"
        assert by_id[first["id"]]["start_time"] == "14:00"

        def fail_order(route):
            if route.request.method == "PUT" and route.request.url.endswith("/order"):
                route.fulfill(status=409, content_type="application/json", body=json.dumps({
                    "error": {"code": "placement_order_conflict", "field": "order",
                              "message": "This day's plan changed. Refresh the plan and try again; nothing was changed."},
                }))
            else:
                route.continue_()

        page.route("**/api/placements/**/order", fail_order)
        move("Afternoon reading", "earlier")
        expect(page.get_by_role("alert")).to_contain_text("The plan was refreshed")
        expect(page.get_by_role("alert")).to_contain_text("Try the move again")
        held = {item["id"]: item for item in http_json("GET", service.url + "/api/planning")[1]["placements"]}
        assert held[second["id"]]["position"] == 1
        page.unroute("**/api/placements/**/order", fail_order)
        move("Afternoon reading", "earlier")
        expect(page.get_by_role("alert")).to_have_count(0)
        retried = {item["id"]: item for item in http_json("GET", service.url + "/api/planning")[1]["placements"]}
        assert retried[second["id"]]["position"] == 0 and retried[second["id"]]["start_time"] == "09:30"
        assert retried[first["id"]]["start_time"] == "14:00"
    finally:
        page.close()
        service.kill()


@pytest.mark.parametrize("width", [390, 1280])
def test_a_long_running_title_wraps_clear_of_every_button(browser, tmp_path, width):
    expect = playwright_sync.expect
    title = ("Write a careful comparison of the two primary sources on the canal " * 3)[:120].strip()
    service = Service(tmp_path / f"long-title-{width}", free_port()).start()
    page = browser.new_page(viewport={"width": width, "height": 900})
    try:
        _, task = http_json("POST", service.url + "/api/tasks", {"title": title})
        status, _ = http_json("POST", service.url + "/api/timer/start", {"task_id": task["id"], "duration_minutes": 25, "operation_id": str(uuid4())})
        assert status in (200, 201)
        page.goto(service.url + "/#track")
        heading = page.locator("#track-heading")
        expect(heading).to_contain_text(title)
        expect(page.get_by_role("button", name="Streak details", exact=True)).to_be_visible()
        expect(page.get_by_role("button", name="Pause", exact=True)).to_be_visible()
        geometry = heading.evaluate("""heading => {
            const title = heading.getBoundingClientRect();
            const buttons = [...document.querySelectorAll('.track-screen button')].filter(button => button.checkVisibility());
            return {
                lines: title.height / parseFloat(getComputedStyle(heading).lineHeight),
                buttons: buttons.length,
                covered: buttons.filter(button => {
                    const box = button.getBoundingClientRect();
                    return box.left < title.right && box.right > title.left && box.top < title.bottom && box.bottom > title.top;
                }).map(button => button.textContent),
            };
        }""")
        assert geometry["buttons"] >= 2 and geometry["covered"] == [], geometry
        assert 1.5 < geometry["lines"] < 3.5, geometry
        assert no_horizontal_overflow(page)
    finally:
        page.close()
        service.kill()
