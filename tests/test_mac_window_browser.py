"""The top bar inside the Mac window (docs/plans/2026-12-22-mac-design-into-app.md, Task 10).

The desktop shell opens the app with ?window=mac. Only the page side is checked here; dragging the
real window, double-click to zoom and full screen need a Mac. Disposable sqlite only.
"""
from __future__ import annotations

import pytest

from tests.conftest import Service, free_port
from tests.test_e2e_browser import browser, evidence, frontend_dist, no_horizontal_overflow, open_screen, playwright_sync

pytestmark = [
    pytest.mark.e2e,
    pytest.mark.skipif(not (frontend_dist() / "index.html").is_file(), reason="frontend not built"),
]

BAR = """() => {
  const read = (s) => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, height: r.height, bottom: r.bottom, drag: getComputedStyle(el).webkitAppRegion }; };
  const links = [...document.querySelectorAll(".page-head a, .page-head button")].filter((el) => el.getClientRects().length);
  return { mac: document.documentElement.dataset.window ?? null, bar: read(".page-head"),
    brand: document.querySelector(".app-brand h1").getBoundingClientRect().width,
    bear: document.querySelector(".app-brand-mark").getBoundingClientRect().toJSON(),
    firstLeft: Math.min(...links.map((el) => el.getBoundingClientRect().left)),
    fixed: links.map((el) => getComputedStyle(el).webkitAppRegion), nav: read(".main-navigation-track") };
}"""


def test_mac_window_bar(browser, evidence, tmp_path):
    expect = playwright_sync.expect
    service = Service(tmp_path / "MacWindow", free_port()).start()
    context = browser.new_context(viewport={"width": 1280, "height": 860})
    try:
        page = context.new_page()
        page.goto(service.url + "/#plan")
        expect(page.locator(".today-view")).to_be_visible()
        plain = page.evaluate(BAR)
        assert plain["mac"] is None and plain["brand"] > 40 and plain["bar"]["drag"] != "drag", plain

        page = context.new_page()  # A new tab: the mark lives in this window only.
        page.goto(service.url + "/?window=mac#plan")
        expect(page.locator(".today-view")).to_be_visible()
        for width in (1280, 800, 640):
            page.set_viewport_size({"width": width, "height": 600})
            bar = page.evaluate(BAR)
            assert bar["mac"] == "mac" and abs(bar["bar"]["height"] - 52) <= 1, bar
            assert bar["bar"]["drag"] == "drag" and set(bar["fixed"]) == {"no-drag"}, bar
            assert bar["brand"] <= 1, bar
            if width == 800:
                assert bar["bear"]["width"] == 0, bar  # The sections need its room.
            else:
                assert bar["bear"]["left"] >= 80 and bar["bear"]["width"] == 28, bar  # Beside the traffic lights.
                assert bar["bear"]["top"] >= 0 and bar["bear"]["bottom"] <= 52, bar
            if width > 640:
                assert bar["firstLeft"] >= max(84, bar["bear"]["right"]), bar  # Clear of the bear and the traffic lights.
            else:
                assert bar["nav"]["top"] > 500, bar  # The phone bar stays at the bottom of the window.
            no_horizontal_overflow(page)
        expect(page.get_by_role("heading", name="BearPlans", exact=True)).to_be_attached()

        page.set_viewport_size({"width": 1280, "height": 860})
        open_screen(page, "Projects")
        # Page controls scroll under the bar: listed as no-drag, they would cut holes in it.
        listed = page.evaluate("""() => [...document.querySelectorAll(".page a, .page button, .page input, .page select, .page textarea")]
          .filter((el) => !el.closest(".page-head")).map((el) => getComputedStyle(el).webkitAppRegion)""")
        assert listed and "no-drag" not in listed, listed
        page.get_by_role("button", name="+ Add task", exact=True).click()
        dialog = page.get_by_role("dialog")
        expect(dialog).to_be_visible()
        assert dialog.evaluate("el => getComputedStyle(el).webkitAppRegion") == "no-drag"
        page.keyboard.press("Escape")
        expect(dialog).to_have_count(0)
        page.evaluate("document.querySelector('.page').style.minHeight = '3000px'; window.scrollTo(0, 400)")
        assert page.evaluate("window.scrollY") == 400
        assert page.evaluate(BAR)["bar"]["top"] == 0  # It stays while the page scrolls.
        live = page.evaluate("parseFloat(getComputedStyle(document.querySelector('.live-wrap')).top)")
        assert live >= 52, live

        page.goto(service.url + "/#plan")  # A link without the query keeps the window's bar.
        page.reload()
        expect(page.locator(".today-view")).to_be_visible()
        assert page.evaluate(BAR)["mac"] == "mac"
        for scheme in ("light", "dark"):
            page.emulate_media(color_scheme=scheme)
            page.screenshot(path=str(evidence / f"mac-window-{scheme}.png"))
        devtools = context.new_cdp_session(page)
        for scheme in ("light", "dark"):
            devtools.send("Emulation.setEmulatedMedia", {"features": [
                {"name": "prefers-color-scheme", "value": scheme}, {"name": "prefers-reduced-transparency", "value": "reduce"}]})
            layer = page.evaluate("""() => {
              const bar = getComputedStyle(document.querySelector(".page-head"), "::before");
              const probe = document.body.appendChild(document.createElement("i"));
              probe.style.background = "var(--color-surface)";
              const surface = getComputedStyle(probe).backgroundColor;
              probe.remove();
              return { blur: bar.backdropFilter, image: bar.backgroundImage, color: bar.backgroundColor, surface };
            }""")
            assert layer["blur"] == "none" and layer["image"] == "none" and layer["color"] == layer["surface"], layer
    finally:
        context.close()
        service.stop()
