"""Leaving Track turns its clock into the top bar, in real Chrome against the real service."""
from uuid import uuid4

import pytest

from backend.domain.tasks import create_task
from backend.platform.paths import DATABASE_FILENAME, FRONTEND_DIST
from backend.storage.db import open_database
from tests.conftest import Service, free_port, http_json
from tests.test_e2e_browser import browser, evidence, no_horizontal_overflow, playwright_sync  # noqa: F401

pytestmark = [pytest.mark.e2e, pytest.mark.skipif(not (FRONTEND_DIST / "index.html").is_file(), reason="frontend not built")]

# Click in the page and stop the change at once, so each moment can be looked at without racing it.
LEAVE = """async hash => { document.querySelector(`nav a[href="${hash}"]`).click();
  const frame = () => new Promise(done => requestAnimationFrame(done)); await frame();
  window.flying = document.querySelector('.live-wrap').getAnimations({subtree: true}).filter(a => !(a instanceof CSSTransition));
  while (flying.some(a => a.playState === 'paused')) await frame();  // The clock holds still until the page draws smoothly.
  flying.forEach(a => a.pause()); return flying.length; }"""
AT = "ms => { flying.forEach(a => { a.currentTime = ms; }); }"
BOX = "s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }"


@pytest.mark.parametrize("width", [1280, 375])
def test_the_clock_becomes_the_top_bar(browser, evidence, tmp_path, monkeypatch, width):  # noqa: F811
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")
    expect = playwright_sync.expect
    data_dir = tmp_path / "ClockFlight"
    data_dir.mkdir()
    task = create_task(open_database(data_dir / DATABASE_FILENAME), "Read chapter 4")
    app = Service(data_dir, free_port()).start()
    page = browser.new_page(viewport={"width": width, "height": 850})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        assert http_json("POST", app.url + "/api/timer/start", {"task_id": task.id, "duration_minutes": 25, "operation_id": str(uuid4())})[0] < 300
        page.goto(app.url + "/#track")
        expect(page.get_by_role("timer")).to_be_visible()
        dial = page.evaluate(BOX, ".dial")
        assert page.evaluate(LEAVE, "#plan") == 5
        page.evaluate(AT, 0)
        assert page.evaluate(BOX, ".clock-flight-shape") == pytest.approx(dial, abs=1.5)
        label = page.evaluate(BOX, ".clock-flight .dial-label")
        assert label[1] >= sum(page.evaluate(BOX, ".clock-flight-time")[1::2]) - 1  # The words stay below the time.
        for scheme in ("light", "dark"):
            page.emulate_media(color_scheme=scheme)
            for ms in (0, 250, 450, 650, 850):
                page.evaluate(AT, ms)
                assert no_horizontal_overflow(page)
                page.screenshot(path=str(evidence / f"clock-{width}-{scheme}-{ms}.png"))
        page.evaluate(AT, 949)
        assert page.evaluate(BOX, ".clock-flight-shape") == pytest.approx(page.evaluate(BOX, ".live-bar"), abs=1.5)
        copy, real = page.evaluate(BOX, ".clock-flight-time"), page.evaluate(BOX, ".live-time")
        assert copy[0] + copy[2] / 2 == pytest.approx(real[0] + real[2] / 2, abs=2) and copy[2] == pytest.approx(real[2], abs=4)
        page.evaluate("flying.forEach(a => a.play())")
        expect(page.locator(".clock-flight")).to_have_count(0)
        expect(page.get_by_role("complementary", name="Active countdown")).to_be_visible()
        # Changing between other pages moves nothing, and Reduce Motion skips the change.
        assert page.evaluate(LEAVE, "#feed") == 0
        page.emulate_media(reduced_motion="reduce")
        page.locator('nav a[href="#track"]').first.click()
        expect(page.get_by_role("timer")).to_be_visible()
        assert page.evaluate(LEAVE, "#plan") == 0
        expect(page.locator(".live-bar")).to_be_visible()
        assert errors == []
    finally:
        page.close()
        app.stop()
