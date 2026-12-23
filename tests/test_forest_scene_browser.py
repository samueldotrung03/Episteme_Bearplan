"""One isometric forest: shared ground, stable slots, and a readable dense plot.

Disposable sqlite only. BEARPLANS_FRONTEND_DIST can point at an isolated build.
"""
from __future__ import annotations

import math
import re
import threading
import time
from datetime import UTC, datetime
from unittest.mock import patch
from uuid import UUID, uuid4

import pytest
import uvicorn

from backend.app import create_app
from backend.domain.projects import create_project
from backend.domain.tasks import create_task
from backend.domain.timer import TimerService
from backend.storage.db import open_database
from tests.conftest import free_port, http_json
from tests.test_e2e_browser import browser, evidence, frontend_dist, no_horizontal_overflow, open_forest, open_track, open_track_panel, playwright_sync
from tests.test_timer import FakeClock, observed

pytestmark = [
    pytest.mark.e2e,
    pytest.mark.skipif(not (frontend_dist() / "index.html").is_file(), reason="frontend not built"),
]


def _plant(timer, clock, task, stamp, species, minutes, seconds, early) -> None:
    clock.wall = stamp
    started = timer.start(task.id, minutes, str(uuid4()), species)
    assert started.active_session is not None
    observed(timer, clock, seconds)
    if early:
        timer.control(started.active_session.id, "finish")
    assert timer.get().active_session is None


def _id_with_shape(shape: int) -> UUID:
    """A random id drawn as shape 0 narrow, 1 balanced or 2 broad (frontend/src/trees/variant.ts)."""
    while True:
        value = uuid4()
        mixed = 0x811C9DC5
        for char in str(value):
            mixed = ((mixed ^ ord(char)) * 0x01000193) & 0xFFFFFFFF
        if mixed % 3 == shape:
            return value


def _seed(path, count: int) -> None:
    db = open_database(path)
    project = create_project(db, "Scene lab")
    clock = FakeClock()
    timer = TimerService(db, clock)
    for index in range(count):
        task = create_task(db, f"Plot {index + 1}", project_id=project.id, estimate_minutes=25)
        # Full countdown is mature. Six minutes of ten is a sapling; two is a seedling.
        seconds = (10 * 60, 6 * 60, 2 * 60)[index % 3]
        # Rows run broad, balanced, narrow: a balanced tip then covers the centre of the broad tree behind it.
        grid = max(2, math.ceil(math.sqrt(count)))
        shape = (2, 1, 0)[index // grid % 3]
        with patch("backend.domain.forest.uuid4", lambda shape=shape: _id_with_shape(shape)):
            _plant(
                timer, clock, task,
                datetime(2026, 10, 1 + index // 24, index % 24, 0, tzinfo=UTC),
                "pine", 10, seconds, index % 3 != 0,
            )
    create_task(db, "New clearing", project_id=project.id, estimate_minutes=10)


def _serve(tmp_path, name: str, count: int):
    path = tmp_path / name
    _seed(path, count)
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


def _plots(page):
    return page.evaluate(
        """() => [...document.querySelectorAll(".forest-scene .tree-art")].map((el) => {
          const box = el.getBoundingClientRect();
          return {
            slot: Number(el.dataset.slot), x: Number(el.dataset.x), z: Number(el.dataset.z),
            y: Number(el.dataset.y), label: el.getAttribute("aria-label"),
            width: box.width, height: box.height,
          };
        })"""
    )


def _tree_name(index: int) -> str:
    stage = ("mature", "sapling", "seedling")[index % 3]
    return f"Plot {index + 1}, Pine {stage}"


def _click_visible_part(page, name: str) -> None:
    """Click where the tree can be seen, with a real pointer press.

    Tree shapes follow random ids. A balanced tree's tip can cover the exact centre of
    the broad tree behind it, so the centre is not always a point a person would press.
    """
    tree = page.get_by_role("button", name=name, exact=True)
    tree.scroll_into_view_if_needed()
    point = tree.evaluate(
        """(el) => {
          const box = el.getBoundingClientRect();
          const mine = (x, y) => document.elementFromPoint(x, y)?.closest(".tree-art") === el;
          // The point and its neighbours must all belong to this tree: a target, not a stray pixel.
          for (let y = box.top + 4; y < box.bottom - 4; y += 2) {
            for (let x = box.left + 4; x < box.right - 4; x += 2) {
              if ([[0, 0], [-4, 0], [4, 0], [0, -4], [0, 4]].every(([dx, dy]) => mine(x + dx, y + dy))) return { x, y };
            }
          }
          return null;
        }"""
    )
    assert point is not None, f"{name} has no visible part to press"
    page.mouse.click(point["x"], point["y"])


def _popup_inside(page) -> None:
    # After a viewport change the popup is re-placed by its resize handler; give that a frame or two.
    page.wait_for_function(
        """() => { const d = document.querySelector('[role="dialog"]'); if (!d) return false;
          const r = d.getBoundingClientRect(); const w = document.documentElement.clientWidth;
          return r.left >= -1 && r.right <= w + 1 && r.top >= -1 && r.bottom <= window.innerHeight + 1; }""",
        timeout=2000,
    )
    box = page.get_by_role("dialog").bounding_box()
    viewport = page.viewport_size
    assert box is not None and viewport is not None
    assert box["x"] >= -1 and box["y"] >= -1
    assert box["x"] + box["width"] <= viewport["width"] + 1
    assert box["y"] + box["height"] <= viewport["height"] + 1


def _scroll_state(page):
    return page.evaluate(
        """() => ({
          x: Math.round(window.scrollX), y: Math.round(window.scrollY),
          left: Math.round(document.querySelector(".forest-scene-frame").scrollLeft),
          top: Math.round(document.querySelector(".forest-scene-frame").scrollTop),
        })"""
    )


def _assert_ground(page, plots, count: int) -> None:
    assert len(plots) == count
    ordered = sorted(plots, key=lambda plot: plot["slot"])
    # The land is a square n x n grid sized to the trees: n = max(2, ceil(sqrt(trees))).
    grid = max(2, math.ceil(math.sqrt(count)))
    assert [plot["slot"] for plot in ordered] == list(range(count))
    for plot in ordered:
        assert plot["x"] == plot["slot"] % grid
        assert plot["z"] == plot["slot"] // grid
        assert plot["y"] == {"seedling": 1, "sapling": 2, "mature": 3}[plot["label"].rsplit(" ", 1)[-1]]
        # Art is drawn at >= 0.25 scale (48px wide); a seedling is a little shorter, but never under the 44px touch target.
        assert plot["width"] >= 48 and plot["height"] >= 44, plot
    depths = [plot["x"] + plot["z"] for plot in plots]
    assert depths == sorted(depths)
    # The land fits its frame without scrolling. Only when a tree would draw under ~48px wide
    # (a big forest) does the frame scroll instead of shrinking further.
    fit = page.evaluate(
        """() => {
          const scene = document.querySelector(".forest-scene");
          const frame = document.querySelector(".forest-scene-frame");
          const units = parseFloat(getComputedStyle(frame).getPropertyValue("--forest-scene-width"));
          return {
            width: scene.getBoundingClientRect().width, units,
            scrolls: frame.scrollWidth > frame.clientWidth + 1 || frame.scrollHeight > frame.clientHeight + 1,
          };
        }"""
    )
    assert fit["width"] + 1 >= fit["units"] * 0.25, fit
    if fit["width"] > fit["units"] * 0.25 + 1:
        assert not fit["scrolls"], fit


def test_six_trees_share_one_plot_and_a_new_session_appends(browser, evidence, tmp_path):
    expect = playwright_sync.expect
    server, thread, url = _serve(tmp_path, "scene.sqlite3", 6)
    try:
        page = browser.new_page(viewport={"width": 1440, "height": 900}, color_scheme="light")
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url + "/#track")
        open_forest(page)
        forest = page.get_by_role("region", name="Forest collection")
        expect(forest.get_by_role("group", name="Isometric forest")).to_be_visible()
        expect(forest.get_by_role("list", name="Saved trees")).to_have_count(0)
        expect(forest.locator(".forest-ledger")).to_have_count(0)
        expect(forest).not_to_contain_text("confirmed active time")
        expect(forest.locator(".forest-scene [role='button']")).to_have_count(6)
        for index in range(6):
            forest.get_by_role("button", name=_tree_name(index), exact=True).click()
            dialog = forest.get_by_role("dialog", name=f"Plot {index + 1}", exact=True)
            expect(dialog).to_be_visible()
            expect(forest.get_by_role("dialog")).to_have_count(1)
            expect(dialog).to_contain_text("Mature Pine" if index % 3 == 0 else "Unfinished Pine")
            expect(dialog).to_contain_text("Scene lab")
            expect(dialog).to_contain_text("confirmed active time")
            expect(dialog).to_contain_text("minute countdown")
            expect(dialog.locator("time")).to_have_count(2)
            _popup_inside(page)
        fills = {}
        for width in (640, 1440, 1920):
            for scheme in ("light", "dark"):
                page.set_viewport_size({"width": width, "height": 900})
                page.emulate_media(color_scheme=scheme)
                expect(page.locator(".forest-top-top")).to_be_visible()
                plots = _plots(page)
                _assert_ground(page, plots, 6)
                _popup_inside(page)
                assert no_horizontal_overflow(page)
                fills[scheme] = page.locator(".forest-top-top").evaluate("el => getComputedStyle(el).fill")
        assert fills["light"] != fills["dark"]
        page.set_viewport_size({"width": 1440, "height": 900})
        page.emulate_media(color_scheme="light")
        page.keyboard.press("Escape")
        expect(forest.get_by_role("dialog")).to_have_count(0)
        page.locator(".forest-scene .tree-art[data-slot='5']").scroll_into_view_if_needed()
        hits = page.evaluate(
            """() => {
              const style = (selector) => getComputedStyle(document.querySelector(selector)).pointerEvents;
              const trunk = document.querySelector(".forest-scene .tree-art[data-slot='5'] .tree-trunk");
              const box = trunk.getBoundingClientRect();
              const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
              const ground = document.querySelector(".forest-scene .tree-art[data-slot='5'] .tree-ground");
              const gbox = ground.getBoundingClientRect();
              const groundHit = document.elementFromPoint(gbox.x + gbox.width / 2, gbox.y + gbox.height / 2);
              return {
                ground: style(".forest-scene .tree-ground"),
                top: style(".forest-top-top"),
                grid: style(".forest-gridline"),
                slot: hit && hit.closest(".tree-art") ? hit.closest(".tree-art").dataset.slot : null,
                groundIsEllipse: !!(groundHit && groundHit.classList.contains("tree-ground")),
              };
            }"""
        )
        assert hits["ground"] == "none" and hits["top"] == "none" and hits["grid"] == "none", hits
        assert hits["slot"] == "5", hits
        assert hits["groundIsEllipse"] is False, hits
        page.set_viewport_size({"width": 640, "height": 900})
        page.evaluate(
            """() => {
              const frame = document.querySelector(".forest-scene-frame");
              frame.scrollLeft = 80;
              window.scrollTo(0, 80);
            }"""
        )
        forest.get_by_role("heading", name="Forest", exact=True).focus()
        page.keyboard.press("Tab")
        plot1 = forest.get_by_role("button", name="Plot 1, Pine mature", exact=True)
        expect(plot1).to_be_focused()
        before = _scroll_state(page)
        focused = page.evaluate(
            """() => {
              const el = document.activeElement;
              const ring = el && el.querySelector(".tree-focus");
              return {
                outline: parseFloat(getComputedStyle(el).outlineWidth) || 0,
                ring: !!(ring && getComputedStyle(ring).display !== "none"),
              };
            }"""
        )
        assert focused["outline"] >= 2 or focused["ring"], focused
        page.keyboard.press("Enter")
        dialog = forest.get_by_role("dialog", name="Plot 1", exact=True)
        expect(dialog.get_by_role("button", name="Close")).to_be_focused()
        assert _scroll_state(page) == before
        page.keyboard.press("Escape")
        expect(forest.get_by_role("dialog")).to_have_count(0)
        expect(plot1).to_be_focused()
        assert _scroll_state(page) == before
        page.keyboard.press("Space")
        expect(dialog).to_be_visible()
        expect(dialog.get_by_role("button", name="Close")).to_be_focused()
        assert _scroll_state(page) == before
        dialog.get_by_role("button", name="Close").click()
        expect(plot1).to_be_focused()
        assert _scroll_state(page) == before
        plot1.click()
        expect(dialog).to_be_visible()
        # Leaving the Forest view and coming back closes the open tree popup.
        views = page.get_by_role("radiogroup", name="Stats view")
        views.get_by_role("radio", name="Dashboard", exact=True).click()
        expect(forest).to_have_count(0)
        views.get_by_role("radio", name="Forest", exact=True).click()
        expect(forest).to_be_visible()
        expect(forest.get_by_role("dialog")).to_have_count(0)
        forest.get_by_role("button", name="Plot 2, Pine sapling", exact=True).click()
        expect(forest.get_by_role("dialog", name="Plot 2", exact=True)).to_contain_text("Unfinished Pine")
        # Coming back to the window reads the forest again and keeps the popup.
        with page.expect_response("**/api/forest"):
            page.evaluate("window.dispatchEvent(new Event('focus'))")
        expect(forest.get_by_role("dialog", name="Plot 2", exact=True)).to_contain_text("Unfinished Pine")
        page.set_viewport_size({"width": 1440, "height": 900})
        first = next(plot for plot in _plots(page) if plot["slot"] == 0)
        page.screenshot(path=evidence / "forest-scene-1440-light.png", full_page=True)

        _, tasks = http_json("GET", url + "/api/tasks")
        clearing = next(task for task in tasks["tasks"] if task["title"] == "New clearing")
        _, started = http_json("POST", url + "/api/timer/start", {
            "task_id": clearing["id"], "duration_minutes": 1, "operation_id": str(uuid4()), "species": "pine",
        })
        assert http_json("POST", url + f"/api/timer/{started['active_session']['id']}/finish", {"operation_id": str(uuid4())})[0] == 200
        with page.expect_response("**/api/forest"):
            page.evaluate("window.dispatchEvent(new Event('focus'))")
        expect(page.locator(".forest-scene .tree-art")).to_have_count(7)
        after = _plots(page)
        _assert_ground(page, after, 7)
        kept = next(plot for plot in after if plot["slot"] == 0)
        added = next(plot for plot in after if plot["slot"] == 6)
        assert (kept["x"], kept["z"]) == (first["x"], first["z"]) == (0, 0)
        assert (added["x"], added["z"]) == (0, 2)  # 3 x 3 land, row-major
        expect(forest.get_by_role("button", name=re.compile(r"^New clearing, Pine"))).to_be_visible()
        expect(forest.locator(".forest-ledger")).to_have_count(0)

        open_track(page)
        open_track_panel(page, "Tree shop")
        shop = page.get_by_role("region", name="Tree shop")
        expect(shop.locator(".shop-species")).to_have_count(4)
        expect(shop).to_contain_text("Pine")
        expect(shop).to_contain_text("Birch")
        expect(shop).to_contain_text("Oak")
        expect(shop).to_contain_text("Cherry")
        expect(shop.get_by_role("button", name="Buy Oak for 60 coins")).to_be_visible()
        assert no_horizontal_overflow(page)
        assert errors == []
        page.close()
    finally:
        server.should_exit = True
        thread.join(10)


def test_a_dense_forest_keeps_every_tree_readable(browser, evidence, tmp_path):
    expect = playwright_sync.expect
    server, thread, url = _serve(tmp_path, "dense.sqlite3", 24)
    try:
        page = browser.new_page(viewport={"width": 640, "height": 900}, color_scheme="dark")
        page.goto(url + "/#track")
        open_forest(page)
        expect(page.locator(".forest-scene .tree-art")).to_have_count(24)
        expect(page.get_by_role("list", name="Saved trees")).to_have_count(0)
        expect(page.locator(".forest-ledger")).to_have_count(0)
        expect(page.get_by_role("region", name="Forest collection")).not_to_contain_text("confirmed active time")
        for width, scheme in ((640, "dark"), (1440, "light"), (1920, "light")):
            page.set_viewport_size({"width": width, "height": 900})
            page.emulate_media(color_scheme=scheme)
            _click_visible_part(page, "Plot 1, Pine mature")
            expect(page.get_by_role("dialog")).to_have_count(1)
            _assert_ground(page, _plots(page), 24)
            _popup_inside(page)
            expect(page.get_by_role("dialog")).to_contain_text("Plot 1")
            expect(page.get_by_role("dialog")).to_contain_text("confirmed active time")
            assert no_horizontal_overflow(page)
            page.keyboard.press("Escape")
            expect(page.get_by_role("dialog")).to_have_count(0)
        _click_visible_part(page, "Plot 1, Pine mature")
        expect(page.get_by_role("dialog")).to_contain_text("Plot 1")
        expect(page.locator(".forest-scene [role='button']")).to_have_count(24)
        page.set_viewport_size({"width": 1440, "height": 900})
        page.emulate_media(color_scheme="light")
        _popup_inside(page)
        page.screenshot(path=evidence / "forest-scene-dense-1440.png", full_page=True)
        page.close()
    finally:
        server.should_exit = True
        thread.join(10)
