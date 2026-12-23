"""The top bar's pill while it is dragged: clear glass in the bar's own tone, in light and dark.

Kit glass takes its surface from the first background-color behind it and ignores alpha, so a
see-through colour on the bar once made the dragged pill solid black (white in dark).
Disposable sqlite only.
"""
from __future__ import annotations

import base64

import pytest

from tests.conftest import Service, free_port
from tests.test_e2e_browser import browser, frontend_dist, playwright_sync

pytestmark = [
    pytest.mark.e2e,
    pytest.mark.skipif(not (frontend_dist() / "index.html").is_file(), reason="frontend not built"),
]

# Mean brightness (0-255) of a screenshot, read back through a canvas.
BRIGHTNESS = """async (data) => {
  const image = new Image(); image.src = "data:image/png;base64," + data; await image.decode();
  const canvas = new OffscreenCanvas(image.width, image.height); const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, image.width, image.height).data;
  let sum = 0; for (let i = 0; i < pixels.length; i += 4) sum += (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3;
  return sum / (pixels.length / 4);
}"""


@pytest.mark.parametrize("theme", ["light", "dark"])
def test_dragged_pill_is_glass_in_the_tone_of_the_bar(browser, tmp_path, theme):
    expect = playwright_sync.expect
    service = Service(tmp_path / "Pill", free_port()).start()
    context = browser.new_context(viewport={"width": 1280, "height": 860}, color_scheme=theme)
    try:
        page = context.new_page()
        page.goto(service.url + "/#feed")
        track = page.locator(".main-navigation-track")
        expect(track.locator('a[aria-current="page"]')).to_have_text("Feed")
        expect(page.locator(".app-navigation-glass[data-glass-ready]")).to_be_attached(timeout=15000)

        def brightness(left):  # An 8 px wide strip between the labels and the pill's edges.
            box = track.bounding_box()
            clip = {"x": left, "y": box["y"] + 12, "width": 8, "height": box["height"] - 24}
            return page.evaluate(BRIGHTNESS, base64.b64encode(page.screenshot(clip=clip)).decode())

        tab, inbox = (track.get_by_role("link", name=name, exact=True).bounding_box() for name in ("Feed", "Inbox"))
        middle = tab["y"] + tab["height"] / 2
        # Hold the pill over the gap between two tabs, where no label is read.
        gap = (tab["x"] + tab["width"] + inbox["x"]) / 2
        page.mouse.move(tab["x"] + tab["width"] / 2, middle)
        page.mouse.down()
        page.mouse.move(gap, middle, steps=8)
        expect(track).to_have_attribute("data-dragging", "")
        page.wait_for_timeout(400)  # The pill gives way to the glass in 120 ms.
        glass = brightness(gap - 4)
        plan = track.get_by_role("link", name="Plan", exact=True).bounding_box()
        groove = brightness(plan["x"] + plan["width"] - 2)
        page.mouse.up()
        assert abs(glass - groove) < 45, {"glass": glass, "bar": groove}
    finally:
        context.close()
        service.stop()
