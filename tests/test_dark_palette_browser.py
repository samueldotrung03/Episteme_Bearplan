"""Dark palette from the nocturne logo is applied in the running interface."""

import pytest

from tests.conftest import Service, free_port
from tests.test_e2e_browser import browser, playwright_sync

pytestmark = pytest.mark.e2e

DARK = {
    "canvas": "#0d0b0a",
    "ink": "#fff5d4",
    "accent": "#f5c451",
    "wood": "#cc9b3b",
}
LIGHT = {
    "canvas": "#f3efe9",
    "ink": "#2a2420",
    "accent": "#2f6b4f",
    "wood": "#b98f63",
}


def tokens(page) -> dict[str, str]:
    return page.evaluate(
        """() => {
          const cs = getComputedStyle(document.documentElement);
          const read = (name) => cs.getPropertyValue(name).trim().toLowerCase();
          return {
            canvas: read('--color-canvas'),
            ink: read('--color-ink'),
            accent: read('--color-accent'),
            wood: read('--color-wood-400'),
            theme: document.documentElement.getAttribute('data-theme'),
          };
        }"""
    )


def open_with(browser, url: str, appearance: str, color_scheme: str):
    context = browser.new_context(viewport={"width": 1440, "height": 900}, color_scheme=color_scheme)
    page = context.new_page()
    page.add_init_script(f"localStorage.setItem('bearplans.appearance', {appearance!r});")
    page.goto(url + "/#feed")
    playwright_sync.expect(page.get_by_role("navigation", name="Main navigation")).to_be_visible()
    return context, page


def test_appearance_dark_and_system_dark_use_nocturne_tokens(browser, tmp_path):
    expect = playwright_sync.expect
    service = Service(tmp_path / "dark-palette", free_port()).start()
    try:
        context, page = open_with(browser, service.url, "dark", "light")
        found = tokens(page)
        assert found["theme"] == "dark"
        for key, value in DARK.items():
            assert found[key] == value, key
        expect(page.locator("body")).to_have_css("background-color", "rgb(13, 11, 10)")
        page.goto(service.url + "/#settings/appearance")
        dark_radio = page.get_by_role("radio", name="Dark")
        expect(dark_radio).to_be_checked()
        dark_accent = dark_radio.evaluate("el => getComputedStyle(el).accentColor")
        assert dark_accent.replace(" ", "") == "rgb(245,196,81)", dark_accent
        page.goto(service.url + "/#plan")
        expect(page.get_by_role("navigation", name="Plan views")).to_be_visible()
        assert tokens(page)["canvas"] == DARK["canvas"]
        page.goto(service.url + "/#stats")
        expect(page.get_by_role("region", name="Statistics", exact=True)).to_be_visible()
        assert tokens(page)["wood"] == DARK["wood"]
        page.goto(service.url + "/#assistant")
        expect(page.get_by_role("region", name="Local assistant")).to_be_visible()
        assert tokens(page)["ink"] == DARK["ink"]
        context.close()

        context, page = open_with(browser, service.url, "system", "dark")
        found = tokens(page)
        assert found["theme"] in (None, "")
        for key, value in DARK.items():
            assert found[key] == value, key
        context.close()

        context, page = open_with(browser, service.url, "light", "dark")
        found = tokens(page)
        assert found["theme"] == "light"
        for key, value in LIGHT.items():
            assert found[key] == value, key
        expect(page.locator("body")).to_have_css("background-color", "rgb(243, 239, 233)")
        page.goto(service.url + "/#settings/appearance")
        light_radio = page.get_by_role("radio", name="Light")
        expect(light_radio).to_be_checked()
        light_accent = light_radio.evaluate("el => getComputedStyle(el).accentColor")
        assert light_accent.replace(" ", "") == "rgb(47,107,79)", light_accent
        context.close()
    finally:
        service.kill()
