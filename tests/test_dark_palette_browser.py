"""The atelier palette (Dec 11: daylight and warm night, lapis accent) is applied in the running interface."""

import pytest

from tests.conftest import Service, free_port
from tests.test_e2e_browser import browser, playwright_sync

pytestmark = pytest.mark.e2e

DARK = {
    "canvas": "#16140f",
    "ink": "#efe9dc",
    "accent": "#3d68d6",
    "wood": "#c7a67f",
}
LIGHT = {
    "canvas": "#fbf8f1",
    "ink": "#1b1a17",
    "accent": "#1f4fb8",
    "wood": "#8b6b4a",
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


def test_appearance_dark_and_system_dark_use_atelier_tokens(browser, tmp_path):
    expect = playwright_sync.expect
    service = Service(tmp_path / "dark-palette", free_port()).start()
    try:
        context, page = open_with(browser, service.url, "dark", "light")
        found = tokens(page)
        assert found["theme"] == "dark"
        for key, value in DARK.items():
            assert found[key] == value, key
        expect(page.locator("body")).to_have_css("background-color", "rgb(22, 20, 15)")
        page.goto(service.url + "/#settings/appearance")
        dark_radio = page.get_by_role("radio", name="Dark")
        expect(dark_radio).to_be_checked()
        dark_accent = dark_radio.evaluate("el => getComputedStyle(el).accentColor")
        assert dark_accent.replace(" ", "") == "rgb(61,104,214)", dark_accent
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
        expect(page.locator("body")).to_have_css("background-color", "rgb(251, 248, 241)")
        page.goto(service.url + "/#settings/appearance")
        light_radio = page.get_by_role("radio", name="Light")
        expect(light_radio).to_be_checked()
        light_accent = light_radio.evaluate("el => getComputedStyle(el).accentColor")
        assert light_accent.replace(" ", "") == "rgb(31,79,184)", light_accent
        context.close()
    finally:
        service.kill()
