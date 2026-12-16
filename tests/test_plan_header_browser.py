"""Shared Plan header: Today and Week are views of one page.

Since the prototype head (Dec 11): crumb, the date or week as the page title and a sub line on the
left; the Today/Week switch with Add task stacked on the right (Projects is its own section in the
main navigation); week navigation under
the title on Week only. Phones stack the title, then the controls.

Disposable sqlite only. BEARPLANS_FRONTEND_DIST selects an isolated build so the
live frontend/dist bundle stays in place until this passes.
"""
from __future__ import annotations

from datetime import date, timedelta
import threading
import time

import pytest
import uvicorn

from backend.app import create_app
from backend.storage.db import open_database
from tests.conftest import free_port, http_json
from tests.test_drag_browser import begin_drag, day_column, finish_drop, handle, hover_destination
from tests.test_e2e_browser import browser, evidence, frontend_dist, no_horizontal_overflow, playwright_sync

pytestmark = [
    pytest.mark.e2e,
    pytest.mark.skipif(not (frontend_dist() / "index.html").is_file(), reason="frontend not built"),
]

expect = playwright_sync.expect
WIDTHS = (640, 800, 1440, 1920)
THEMES = ("light", "dark")

MEASURE = """() => {
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  };
  const header = document.querySelector(".plan-page-header");
  const button = (name) => [...header.querySelectorAll("button")].find((node) => (node.textContent || "").trim() === name
    || node.getAttribute("aria-label") === name);
  const weekNav = header.querySelector(".week-navigation");
  const heading = header.querySelector(".plan-context-heading");
  const board = document.querySelector(".plan-board:not([hidden]) > .today-view, .plan-workspace:not([hidden]) > .weekly-planner");
  return {
    scrollY: window.scrollY,
    header: box(header),
    today: box(button("Today")),
    week: box(button("Week")),
    add: box(header.querySelector(".plan-add-task")),
    heading: box(heading),
    weekNav: box(weekNav),
    weekNavVisibility: weekNav ? getComputedStyle(weekNav).visibility : null,
    headerAnimation: getComputedStyle(header).animationName,
    headerTransform: getComputedStyle(header).transform,
    todayAnimation: getComputedStyle(document.querySelector(".today-view")).animationName,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    // "Plan" is the title; the date (Today) or week range sits in #planning-context beneath it.
    headingText: (heading ? heading.textContent : "") + " " + (document.querySelector("#planning-context")?.textContent ?? ""),
  };
}"""


def _near(actual, expected, tol=1.5):
    assert abs(actual - expected) <= tol, (actual, expected)


def _mid(box):
    return box["y"] + box["h"] / 2


def _server(tmp_path, monkeypatch):
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")
    secrets = tmp_path / "none.env"
    secrets.write_text("", encoding="utf-8")
    monkeypatch.setenv("BEARPLANS_SECRETS_FILE", str(secrets))
    path = tmp_path / "plan-header.sqlite3"
    port = free_port()
    app = create_app(open_database(path), frontend_dist())
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.05)
    assert server.started
    return server, thread, f"http://127.0.0.1:{port}"


def _settle(page):
    page.wait_for_function(
        """() => [...document.querySelectorAll(".plan-board:not([hidden]) > .today-view, .plan-workspace:not([hidden]) > .weekly-planner > *:not(.drag-indicator)")]
          .every((node) => node.getAnimations().every((item) => item.playState === "finished" || item.playState === "idle"))"""
    )


PHONE = """() => {
  const header = document.querySelector(".plan-page-header");
  const title = header.querySelector(".plan-context-heading");
  const heading = header.querySelector("#planning-context");
  const actions = header.querySelector(".plan-navigation");
  const h = heading.getBoundingClientRect();
  const a = actions.getBoundingClientRect();
  return {
    clipped: Math.max(heading.scrollWidth - heading.clientWidth, title.scrollWidth - title.clientWidth),
    title: title.textContent,
    ellipsis: getComputedStyle(heading).textOverflow === "ellipsis" && getComputedStyle(heading).overflow === "hidden",
    gap: a.top - h.bottom,
    timeRight: heading.querySelector("time") ? heading.querySelector("time").getBoundingClientRect().right : 0,
    viewport: document.documentElement.clientWidth,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    text: heading.textContent,
  };
}"""


def test_plan_header_reads_whole_at_phone_width(browser, evidence, tmp_path, monkeypatch):
    server, thread, url = _server(tmp_path, monkeypatch)
    context = browser.new_context(viewport={"width": 390, "height": 844}, color_scheme="light", locale="en-US")
    try:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url + "/#plan")
        expect(page.get_by_role("region", name="Today")).to_be_visible()
        _settle(page)
        nav = page.get_by_role("navigation", name="Plan views")
        for theme in THEMES:
            page.emulate_media(color_scheme=theme)
            for width in (375, 390, 500):
                page.set_viewport_size({"width": width, "height": 844})
                nav.get_by_role("radio", name="Today", exact=True).click()
                _settle(page)
                today = page.evaluate(PHONE)
                assert today["text"].startswith("Today ") and "," in today["text"], today
                assert today["clipped"] <= 0 and not today["ellipsis"], (width, theme, today)
                assert today["timeRight"] <= today["viewport"], (width, theme, today)
                assert 0 <= today["gap"] <= 64, (width, theme, today)
                assert today["overflow"] <= 0, (width, theme, today)
                page.screenshot(path=str(evidence / f"plan-header-phone-{width}-{theme}.png"))
                nav.get_by_role("radio", name="Week", exact=True).click()
                expect(page.locator(".weekly-planner")).to_be_visible()
                _settle(page)
                week = page.evaluate(PHONE)
                assert week["clipped"] <= 0 and week["overflow"] <= 0, (width, theme, week)
                expect(page.locator(".plan-page-header .week-navigation")).to_be_visible()
        assert errors == []
    finally:
        context.close()
        server.should_exit = True
        thread.join(10)


def test_shared_plan_header_keeps_its_place(browser, evidence, tmp_path, monkeypatch):
    server, thread, url = _server(tmp_path, monkeypatch)
    context = browser.new_context(viewport={"width": 1440, "height": 900}, color_scheme="light", locale="en-US")
    try:
        _, project = http_json("POST", url + "/api/projects", {"name": "Header lab"})
        _, today_task = http_json("POST", url + "/api/tasks", {"title": "Header today", "project_id": project["id"], "estimate_minutes": 25})
        _, week_task = http_json("POST", url + "/api/tasks", {"title": "Header week", "project_id": project["id"], "estimate_minutes": 25})
        _, planning = http_json("GET", url + "/api/planning")
        monday = date.fromisoformat(planning["week_start"])
        tuesday = monday + timedelta(days=1)
        assert http_json("POST", url + "/api/placements", {"task_id": today_task["id"], "planned_date": planning["today"]})[0] in (200, 201)
        assert http_json("POST", url + "/api/placements", {"task_id": week_task["id"], "planned_date": monday.isoformat()})[0] in (200, 201)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url + "/#plan")
        expect(page.get_by_role("region", name="Today")).to_be_visible()
        _settle(page)

        for theme in THEMES:
            page.emulate_media(color_scheme=theme)
            for width in WIDTHS:
                page.set_viewport_size({"width": width, "height": 900})
                page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Today", exact=True).click()
                _settle(page)
                today = page.evaluate(MEASURE)
                page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Week", exact=True).click()
                expect(page.locator(".weekly-planner")).to_be_visible()
                _settle(page)
                week = page.evaluate(MEASURE)
                for key in ("today", "week", "add", "heading"):
                    # From 1200px the Week header takes the wide board's edges on purpose, so only
                    # its row stays put; below that the header does not move at all.
                    if width < 1200:
                        _near(today[key]["x"], week[key]["x"], 1.5)
                    _near(today[key]["y"], week[key]["y"], 1.5)
                _near(today["header"]["y"], week["header"]["y"], 1.5)
                if width >= 1200:
                    edges = page.locator(".plan-workspace").bounding_box()
                    _near(week["header"]["x"], edges["x"], 1.5)
                    _near(week["header"]["w"], edges["width"], 1.5)
                print("DBG",width,{k:week[k] for k in("add","today","heading","weekNav")})
                # Prototype header: Add task and the Today/Week switch share one row (the tool just
                # left of the switch on wide screens), with the week navigation on the row below.
                add_mid = week["add"]["y"] + week["add"]["h"] / 2
                switch_mid = week["today"]["y"] + week["today"]["h"] / 2
                assert abs(add_mid - switch_mid) <= 3, (width, week)
                if width > 640:
                    assert week["add"]["x"] + week["add"]["w"] <= week["today"]["x"], (width, week)
                if width > 640:
                    assert week["heading"]["x"] < week["today"]["x"], (width, week)
                assert week["weekNav"]["y"] > week["heading"]["y"] + week["heading"]["h"] - 2, (width, week)
                assert today["weekNav"] is None or today["weekNav"]["w"] == 0
                assert week["weekNavVisibility"] == "visible"
                assert "Today" in today["headingText"]
                assert "Today" not in week["headingText"]
                assert today["headerAnimation"] == "none"
                assert week["headerAnimation"] == "none"
                assert today["headerTransform"] in ("none", "matrix(1, 0, 0, 1, 0, 0)")
                assert today["overflow"] <= 0, (width, theme, today["overflow"])
                assert week["overflow"] <= 0, (width, theme, week["overflow"])
                assert no_horizontal_overflow(page)
                page.screenshot(path=str(evidence / f"plan-header-{width}-{theme}.png"))

        page.set_viewport_size({"width": 1440, "height": 900})
        page.emulate_media(color_scheme="light", reduced_motion="no-preference")
        page.get_by_role("radio", name="Today", exact=True).click()
        _settle(page)
        assert page.locator(".today-view").evaluate("el => getComputedStyle(el).animationName") == "plan-board-in"

        page.set_viewport_size({"width": 800, "height": 360})
        page.add_style_tag(content=".today-view, .weekly-planner { min-height: 1400px; }")
        page.get_by_role("radio", name="Today", exact=True).click()
        expect(page.locator(".today-row").first).to_be_visible()
        page.locator(".today-row").first.click()
        page.evaluate("() => window.scrollTo(0, 180)")
        scrolled = page.evaluate("() => window.scrollY")
        assert scrolled > 40, page.evaluate("() => ({y: window.scrollY, h: document.documentElement.scrollHeight, c: document.documentElement.clientHeight})")
        header_top = page.locator(".plan-page-header").bounding_box()["y"]
        page.keyboard.press("w")
        expect(page.locator(".weekly-planner")).to_be_visible()
        _settle(page)
        assert abs(page.evaluate("() => window.scrollY") - scrolled) <= 2
        _near(page.locator(".plan-page-header").bounding_box()["y"], header_top, 2)
        assert "Week" in page.evaluate("() => document.activeElement ? document.activeElement.textContent : ''")

        tops = []
        for _ in range(6):
            page.evaluate("""() => {
              const press = (name) => [...document.querySelector('.plan-page-header').querySelectorAll('button')]
                .find((node) => node.textContent.trim() === name).click();
              press('Today');
              press('Week');
            }""")
            tops.append(page.locator(".plan-page-header").bounding_box()["y"])
        assert max(tops) - min(tops) <= 1
        assert abs(page.evaluate("() => window.scrollY") - scrolled) <= 2

        page.emulate_media(reduced_motion="reduce")
        page.get_by_role("radio", name="Today", exact=True).click()
        assert page.locator(".today-view").evaluate("el => getComputedStyle(el).animationName") == "none"
        assert page.locator(".today-view").evaluate("el => getComputedStyle(el).animationDuration") == "0s"
        page.get_by_role("radio", name="Week", exact=True).click()
        note = page.locator(".weekly-planner > .wk-zone")
        expect(note).to_be_visible()
        assert note.evaluate("el => getComputedStyle(el).animationName") == "none"

        page.emulate_media(reduced_motion="no-preference", color_scheme="dark")
        page.set_viewport_size({"width": 1440, "height": 900})
        page.keyboard.press("Control+Home")
        # Projects is a section of its own: the Plan header has no Projects button.
        expect(page.get_by_role("navigation", name="Plan views").get_by_role("button", name="Projects")).to_have_count(0)
        main = page.get_by_role("navigation", name="Main navigation")
        main.get_by_role("link", name="Projects", exact=True).click()
        expect(page.get_by_role("region", name="Projects")).to_be_visible()
        expect(page.get_by_role("navigation", name="Plan views")).to_have_count(0)
        main.get_by_role("link", name="Plan", exact=True).click()
        expect(page.get_by_role("region", name="Weekly plan")).to_be_visible()
        expect(page.get_by_role("region", name="Projects")).to_have_count(0)

        add = page.get_by_role("button", name="Add task", exact=True)
        add.click()
        dialog = page.get_by_role("dialog", name="New task")
        expect(page.get_by_role("region", name="Projects")).to_have_count(0)
        expect(dialog.get_by_label("Planned day")).to_have_value("")
        chosen = dialog.get_by_role("combobox", name="Project").input_value()
        assert chosen
        dialog.get_by_role("button", name="Cancel", exact=True).click()
        expect(dialog).to_be_hidden()
        page.get_by_role("radio", name="Today", exact=True).click()
        add.click()
        expect(page.get_by_role("region", name="Projects")).to_have_count(0)
        expect(dialog.get_by_label("Planned day")).to_have_value("")
        expect(dialog.get_by_role("combobox", name="Project")).to_have_value(chosen)
        dialog.get_by_role("button", name="Cancel", exact=True).click()

        page.get_by_role("radio", name="Week", exact=True).click()
        _settle(page)
        begin_drag(page, handle(page, "Header week", monday))
        hover_destination(page, day_column(page, tuesday))
        finish_drop(page)
        expect(handle(page, "Header week", tuesday)).to_be_visible()
        _, moved = http_json("GET", url + "/api/planning")
        placed = [item for item in moved["placements"] if item["task_id"] == week_task["id"]]
        assert len(placed) == 1 and placed[0]["planned_date"] == tuesday.isoformat()
        page.reload()
        page.get_by_role("radio", name="Week", exact=True).click()
        expect(handle(page, "Header week", tuesday)).to_be_visible()
        assert errors == []
    finally:
        context.close()
        server.should_exit = True
        thread.join(10)
