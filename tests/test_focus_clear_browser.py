"""Keyboard focus stays clear of the bars pinned over the page: the live countdown at the top (with the
Mac window's own bar above it) and the sections at the bottom of a phone. Disposable sqlite only.
"""
from __future__ import annotations

from uuid import uuid4

import pytest

from tests.conftest import Service, free_port, http_json
from tests.test_e2e_browser import browser, evidence, frontend_dist, playwright_sync

pytestmark = [
    pytest.mark.e2e,
    pytest.mark.skipif(not (frontend_dist() / "index.html").is_file(), reason="frontend not built"),
]

# The focused page control and the free space between the bars; null once focus leaves the page's content.
STOP = """() => {
  const el = document.activeElement;
  if (!el || el === document.body || el.closest(".page-head, .live-wrap")) return null;
  window.lastStop = el;
  const box = (node) => node.getBoundingClientRect();
  const r = box(el), nav = document.querySelector(".main-navigation-track");
  const phone = getComputedStyle(nav).position === "fixed";
  return { name: (el.getAttribute("aria-label") || el.textContent || el.id).trim().slice(0, 50),
    top: r.top, bottom: r.bottom, scroll: scrollY,
    from: box(document.querySelector(".live-bar")).bottom, to: phone ? box(nav).top : innerHeight };
}"""


@pytest.mark.parametrize("text", [100, 200])
@pytest.mark.parametrize("width,query", [(390, ""), (1280, ""), (1280, "?window=mac")])
def test_focus_stays_clear_of_the_pinned_bars(browser, evidence, tmp_path, width, query, text):
    expect = playwright_sync.expect
    service = Service(tmp_path / "FocusClear", free_port()).start()
    context = browser.new_context(viewport={"width": width, "height": 844}, reduced_motion="reduce")
    try:
        tasks = [http_json("POST", service.url + "/api/tasks", {"title": f"Reading {n}"})[1] for n in range(1, 13)]
        status, _ = http_json("POST", service.url + "/api/timer/start",
                              {"task_id": tasks[0]["id"], "duration_minutes": 60, "operation_id": str(uuid4())})
        assert status == 201
        page = context.new_page()

        def enlarge(route):  # In the served page: changing the size after load gives false results.
            answer = route.fetch()
            route.fulfill(response=answer, body=answer.text().replace("<html", f"<html style='font-size:{text}%'", 1))

        page.route(lambda url: url.split("#")[0].split("?")[0] == service.url + "/", enlarge)
        page.goto(f"{service.url}/{query}#projects")
        expect(page.locator(".live-bar")).to_be_visible()
        expect(page.get_by_label("Reading 12", exact=True)).to_be_visible()
        assert page.evaluate("getComputedStyle(document.documentElement).fontSize") == f"{16 * text // 100}px"

        def walk(key):
            stops = []
            for _ in range(120):
                page.keyboard.press(key)
                stop = page.evaluate(STOP)
                if stop:
                    stops.append(stop)
                elif stops:
                    break
            assert len(stops) > 20 and len({stop["scroll"] for stop in stops}) > 1, stops
            hidden = [stop for stop in stops if stop["top"] < stop["from"] - 1 or stop["bottom"] > stop["to"] + 1]
            assert not hidden, (key, hidden)

        walk("Tab")
        page.evaluate("window.lastStop.focus()")
        walk("Shift+Tab")
        page.screenshot(path=str(evidence / f"focus-clear-{width}{'-mac' if query else ''}-{text}.png"))
    finally:
        context.close()
        service.stop()
