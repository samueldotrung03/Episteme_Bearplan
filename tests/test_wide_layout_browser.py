"""Atelier layout at every width: readable prose, intact narrow screens.

Since the Atelier frame (Dec 11, the prototype becomes the app) pages sit in a centred 1080px
column with 24px sides (16px at 640px and below) under a top bar that scrolls away; before that
they used the whole window.

Disposable sqlite only. BEARPLANS_FRONTEND_DIST can point at an isolated build so
the live frontend/dist bundle stays in place until this passes.
"""
from __future__ import annotations

import json
import threading
import time
from uuid import uuid4

import pytest
import uvicorn

from backend.app import create_app
from backend.domain.calendar import application_today
from backend.domain.planning import create_placement
from backend.domain.projects import create_project
from backend.domain.tasks import create_task, set_task_completion
from backend.domain.timer import TimerService
from backend.storage.db import open_database
from tests.conftest import free_port
from tests.test_assistant_browser import assert_assistant_layout
from tests.test_e2e_browser import browser, evidence, frontend_dist, no_horizontal_overflow, open_forest, open_screen, open_track_panel, playwright_sync
from tests.test_timer import FakeClock, observed

pytestmark = [
    pytest.mark.e2e,
    pytest.mark.skipif(not (frontend_dist() / "index.html").is_file(), reason="frontend not built"),
]

WIDTHS = (640, 800, 1440, 1920, 2560)


def _seed(path) -> None:
    db = open_database(path)
    today, _zone = application_today()
    project = create_project(db, "Layout lab")
    tasks = []
    for index in range(6):
        task = create_task(db, f"Layout task {index + 1}", project_id=project.id, estimate_minutes=25)
        create_placement(db, task.id, today)
        tasks.append(task)
    clock = FakeClock()
    timer = TimerService(db, clock)
    started = timer.start(tasks[0].id, 1, str(uuid4()))
    assert started.active_session is not None
    observed(timer, clock, 60)
    assert timer.get().active_session is None
    set_task_completion(db, tasks[4].id, True)
    set_task_completion(db, tasks[5].id, True)


@pytest.fixture
def wide_url(tmp_path, monkeypatch):
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")
    path = tmp_path / "wide.sqlite3"
    _seed(path)
    port = free_port()
    app = create_app(open_database(path), frontend_dist())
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


def _read(page):
    return page.evaluate(
        """() => {
          const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
          const q = (s) => document.querySelector(s);
          const box = (el) => {
            if (!el) return null;
            const r = el.getBoundingClientRect();
            const s = getComputedStyle(el);
            const cols = s.gridTemplateColumns;
            return {
              width: r.width, left: r.left, right: r.right,
              display: s.display, position: s.position,
              columns: cols && cols !== "none" ? cols.trim().split(" ").filter(Boolean).length : 0,
              maxWidth: parseFloat(s.maxWidth), padLeft: parseFloat(s.paddingLeft), marginLeft: parseFloat(s.marginLeft),
            };
          };
          const shownDays = [...document.querySelectorAll(".wk-board .wk-day")]
            .filter((el) => getComputedStyle(el).display !== "none").length;
          const narrow = matchMedia("(max-width: 47.5rem)").matches;
          const wide = matchMedia("(min-width: 90rem)").matches;
          const wider = matchMedia("(min-width: 120rem)").matches;
          const widest = matchMedia("(min-width: 160rem)").matches;
          const weekSingle = document.querySelector(".weekly-planner")?.dataset.days === "1";
          const weekDays = Number(document.querySelector(".weekly-planner")?.dataset.days || 0);
          const settingsStack = matchMedia("(max-width: 45rem)").matches;
          const settingsTight = matchMedia("(max-width: 60rem)").matches;
          let pagePad = 1.5 * rem;
          if (narrow) pagePad = 0.75 * rem;
          else if (widest) pagePad = 3 * rem;
          else if (wider) pagePad = 2.5 * rem;
          const art = (selector) => {
            const el = q(selector);
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { width: r.width, height: r.height };
          };
          return {
            rem, clientWidth: document.documentElement.clientWidth,
            scrollWidth: document.documentElement.scrollWidth,
            wide, wider, widest, weekSingle, weekDays, settingsStack, settingsTight, pagePad,
            page: box(q(".page")), head: box(q(".page-head")),
            today: box(q(".today-view")), tasks: box(q(".today-view .today-list")),
            days: shownDays, projects: box(q(".projects-screen")), done: box(q(".done-view")),
            track: box(q(".track-screen")), timer: box(q(".track-card")),
            upNext: box(q(".track-next-list")),
            forest: box(q(".forest-scene")), forestFrame: box(q(".forest-scene-frame")), shop: box(q(".shop-grid")),
            forestArt: art(".forest-scene .tree-art"), shopArt: art(".shop-species .tree-art"),
            stats: box(q(".ins-stats")),
            shell: box(q("section.settings-shell")),
            nav: box(q(".set-nav")), pane: box(q(".settings-pane")),
            note: box(q(".settings-group-footer")),
            prose: box(q(".ask-banner > span")),
          };
        }"""
    )


def _near(actual, expected, tol=2) -> None:
    assert abs(actual - expected) <= tol, (actual, expected)


def test_wide_layout_uses_the_window_and_keeps_narrow_screens(browser, evidence, wide_url):
    expect = playwright_sync.expect
    context = browser.new_context(viewport={"width": 1440, "height": 1000})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    samples = []
    # The Assistant's measured prose is its offline message, so the result cannot depend on Ollama.
    page.route("**/api/assistant/status", lambda route: route.fulfill(status=503, json={"error": {
        "code": "ollama_unavailable", "message": "The local assistant is not running. Open Ollama on this computer, then try again."}}))
    try:
        page.goto(wide_url + "/#plan")
        expect(page.locator(".today-view")).to_be_visible()
        expect(page.locator(".today-view").get_by_text("Layout task 2", exact=True)).to_be_visible()
        for scheme in ("light", "dark"):
            page.emulate_media(color_scheme=scheme)
            for width in WIDTHS:
                page.set_viewport_size({"width": width, "height": 1000})
                _screen_today(page, expect, samples, scheme, width)
                _screen_week(page, expect, samples, scheme, width)
                _screen_done(page, expect, samples, scheme, width)
                _screen_track(page, expect, samples, scheme, width)
                _screen_stats(page, expect, samples, scheme, width)
                _screen_assistant(page, samples, scheme, width)
                _screen_settings(page, expect, samples, scheme, width)
            open_screen(page, "Assistant")
            expect(page.locator(".ask-main")).to_be_visible()
            expect(page.locator(".ask-banner > span").first).to_be_visible()
            page.set_viewport_size({"width": 640, "height": 900})
            assert_assistant_layout(page)
            page.set_viewport_size({"width": 2560, "height": 1100})
            assert_assistant_layout(page)
            jump = _read(page)
            assert jump["prose"] and jump["prose"]["width"] <= float(jump["prose"]["maxWidth"]) + 1, jump
        assert errors == []
        (evidence / "wide-layout.json").write_text(json.dumps(samples, indent=2), encoding="utf-8")
    finally:
        page.close()
        context.close()


def _nav(page, name: str):
    return page.get_by_role("navigation", name="Main navigation").get_by_role("link", name=name, exact=True)


def _overflow(page) -> None:
    assert no_horizontal_overflow(page), page.evaluate(
        "() => ({scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth})"
    )


def _shell(page, sample) -> None:
    geo = sample["geo"]
    _overflow(page)
    assert geo["head"]["position"] == "static", geo
    column = min(1080, geo["clientWidth"])
    pad = 16 if geo["clientWidth"] <= 640 else 24
    _near(geo["page"]["width"], column)
    _near(geo["page"]["left"], (geo["clientWidth"] - column) / 2)
    _near(geo["page"]["padLeft"], pad)
    # Atelier frame (Dec 13): like the prototype, the top bar spans the whole window.
    _near(geo["head"]["left"], 0)
    _near(geo["head"]["width"], geo["clientWidth"])


def _screen_today(page, expect, samples, scheme, width) -> None:
    _nav(page, "Plan").click()
    page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Today", exact=True).click()
    expect(page.locator(".today-view")).to_be_visible()
    expect(page.locator(".today-view .today-list")).to_be_visible()
    geo = _read(page)
    _shell(page, {"geo": geo})
    # Prototype Today (Dec 11): one task list in the main column, the streak card beside it.
    assert geo["tasks"]["display"] != "grid", geo
    if geo["wide"]:
        assert geo["today"]["width"] > 1000, geo
    samples.append({"screen": "today", "scheme": scheme, "width": width, "client": geo["clientWidth"],
                    "page": round(geo["page"]["width"], 1), "pad": round(geo["page"]["padLeft"], 1),
                    "today": round(geo["today"]["width"], 1), "taskColumns": geo["tasks"]["columns"]})


def _screen_week(page, expect, samples, scheme, width) -> None:
    page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Week", exact=True).click()
    expect(page.locator(".wk-board")).to_be_visible()
    geo = _read(page)
    _shell(page, {"geo": geo})
    # 7 / 5 / 3 / 1 visible days by the planner's own width (data-days)
    assert geo["days"] == geo["weekDays"] and geo["weekDays"] in (1, 3, 5, 7), geo
    assert geo["weekDays"] == (7 if width >= 1280 else 3), geo
    samples.append({"screen": "week", "scheme": scheme, "width": width, "days": geo["days"]})


def _screen_done(page, expect, samples, scheme, width) -> None:
    # Projects is a section of the page column now, not a drawer (slice 3).
    page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Projects", exact=True).click()
    expect(page.locator(".projects-screen")).to_be_visible()
    expect(page.get_by_role("region", name="Layout lab", exact=True)).to_be_visible()  # projects are sections now, not buttons to select
    page.get_by_role("radiogroup", name="Tasks to show").get_by_role("radio", name="Done", exact=True).click()
    expect(page.get_by_role("heading", name="Done", exact=True)).to_be_visible()
    geo = _read(page)
    _shell(page, {"geo": geo})
    assert geo["done"]["width"] > 200, geo
    _near(geo["projects"]["width"], geo["page"]["width"] - 2 * (16 if geo["clientWidth"] <= 640 else 24))
    samples.append({"screen": "done", "scheme": scheme, "width": width,
                    "projects": round(geo["projects"]["width"], 1), "done": round(geo["done"]["width"], 1)})


def _screen_track(page, expect, samples, scheme, width) -> None:
    _nav(page, "Track").click()
    expect(page.locator(".track-screen")).to_be_visible()
    if page.locator(".track-next-list").count() == 0:
        again = page.get_by_role("button", name="Focus again")
        if again.count():
            again.click()
        page.get_by_role("combobox", name="Task to track", exact=True).click()
        page.get_by_role("option", name="Choose a task or subtask", exact=True).click()
    expect(page.locator(".track-next-list")).to_be_visible()
    open_track_panel(page, "Tree shop")
    expect(page.locator(".shop-species .tree-art").first).to_be_visible()
    geo = _read(page)
    _shell(page, {"geo": geo})
    rem = geo["rem"]
    # Mac design (Dec 22): a card at most 440 px wide, with Up next beside it above 900 px and below it otherwise.
    assert geo["timer"]["width"] <= 440 + 1, geo
    chooser = page.locator(".track-choose").bounding_box()
    if width > 900:
        _near(geo["timer"]["left"], geo["track"]["left"], tol=3)
        assert chooser["x"] >= geo["timer"]["right"] + 8, geo
    else:
        _near((geo["timer"]["left"] - geo["track"]["left"]), (geo["track"]["right"] - geo["timer"]["right"]), tol=3)
        assert chooser["x"] < geo["timer"]["right"], geo
    assert geo["upNext"]["display"] != "grid", geo
    assert geo["shopArt"], geo
    # Atelier tree shop (Dec 13): one list row per species with a 56 px picture tile.
    _near(geo["shopArt"]["width"], 56)
    _near(geo["shopArt"]["height"], 56)
    assert geo["shop"]["columns"] >= 1, geo
    samples.append({"screen": "track", "scheme": scheme, "width": width,
                    "track": round(geo["track"]["width"], 1), "timer": round(geo["timer"]["width"], 1),
                    "upNext": geo["upNext"]["columns"], "shop": geo["shop"]["columns"],
                    "art": [round(geo["shopArt"]["width"], 1), round(geo["shopArt"]["height"], 1)]})


def _screen_stats(page, expect, samples, scheme, width) -> None:
    open_screen(page, "Stats")
    stats = page.locator(".ins-stats")
    expect(stats).to_be_visible()
    views = page.get_by_role("radiogroup", name="Stats view")
    views.get_by_role("radio", name="Dashboard", exact=True).click()
    expect(page.get_by_role("heading", name="Focus per day", exact=True)).to_be_visible()
    geo = _read(page)
    _shell(page, {"geo": geo})
    if geo["wide"]:
        assert geo["stats"]["width"] > 960, geo
    stats_width = geo["stats"]["width"]

    # The Forest lives under Stats › Forest; its tree popup opens over the plot.
    open_forest(page)
    forest = page.get_by_role("region", name="Forest collection")
    dialog = forest.get_by_role("dialog")
    if dialog.count() == 0:
        forest.get_by_role("button", name="Layout task 1, Pine mature", exact=True).click()
    expect(dialog).to_contain_text("Layout task 1")
    geo = _read(page)
    _shell(page, {"geo": geo})
    assert geo["forestArt"] and geo["forestArt"]["width"] >= 48 and geo["forestArt"]["height"] >= 48, geo
    assert geo["forest"] and geo["forest"]["width"] >= 280, geo
    if geo["wide"]:
        # The land is a square that fits its frame; the frame, not the land, uses the window.
        assert geo["forestFrame"]["width"] >= 700, geo
        assert geo["forest"]["width"] <= geo["forestFrame"]["width"] + 1, geo
    samples.append({"screen": "stats", "scheme": scheme, "width": width,
                    "stats": round(stats_width, 1), "forest": round(geo["forest"]["width"], 1),
                    "tree": [round(geo["forestArt"]["width"], 1), round(geo["forestArt"]["height"], 1)]})
    views.get_by_role("radio", name="Dashboard", exact=True).click()


def _screen_assistant(page, samples, scheme, width) -> None:
    open_screen(page, "Assistant")
    # The offline message comes with the status reply, a moment after the screen.
    playwright_sync.expect(page.locator(".ask-banner > span").first).to_be_visible()
    assert_assistant_layout(page)
    geo = _read(page)
    _shell(page, {"geo": geo})
    if geo["wide"]:
        assert geo["prose"] and geo["prose"]["width"] + 40 < page.locator(".ask-main").evaluate(
            "el => el.getBoundingClientRect().width"
        ), geo
    samples.append({"screen": "assistant", "scheme": scheme, "width": width,
                    "prose": None if not geo["prose"] else round(geo["prose"]["width"], 1)})


def _screen_settings(page, expect, samples, scheme, width) -> None:
    open_screen(page, "Settings")
    expect(page.locator("section.settings-shell")).to_be_visible()
    expect(page.get_by_role("navigation", name="Settings sections")).to_be_visible()
    geo = _read(page)
    _shell(page, {"geo": geo})
    # The section tabs sit in the head; the pane takes the whole page width under them.
    _near(geo["pane"]["width"], geo["shell"]["width"])
    if geo["settingsStack"]:
        assert geo["nav"]["width"] > 150, geo
    elif not geo["settingsTight"]:
        assert geo["shell"]["width"] > 960 and geo["pane"]["width"] > 704, geo
    if geo["note"] and geo["wide"]:
        assert geo["note"]["width"] <= float(geo["note"]["maxWidth"]) + 1, geo
        assert geo["note"]["width"] + 80 < geo["pane"]["width"], geo
    samples.append({"screen": "settings", "scheme": scheme, "width": width,
                    "shell": round(geo["shell"]["width"], 1), "nav": round(geo["nav"]["width"], 1),
                    "pane": round(geo["pane"]["width"], 1)})
