"""App-owned material preferences; local test data, never real settings or services."""
from pathlib import Path

import pytest

from tests.test_forest_scene_browser import _serve
from tests.test_e2e_browser import browser, evidence, open_forest, playwright_sync

pytestmark = pytest.mark.e2e
expect = playwright_sync.expect


def material(locator):
    return locator.evaluate("""el => {const s=getComputedStyle(el); return {
      image:s.backgroundImage, background:s.backgroundColor, blur:s.backdropFilter,
      color:s.color, outline:s.outlineStyle, outlineWidth:s.outlineWidth
    }}""")


@pytest.mark.parametrize('theme', ['light', 'dark'])
@pytest.mark.parametrize('width', [390, 641, 720, 1280])
def test_reduce_transparency_keeps_owned_surfaces_opaque(browser, evidence: Path, tmp_path, theme, width):
    server, thread, url = _serve(tmp_path, 'material-preferences.sqlite3', 1)
    context = browser.new_context(viewport={'width': width, 'height': 900}, color_scheme=theme, reduced_motion='reduce')
    try:
        page = context.new_page()
        # Block anything except the disposable loopback app, before loading it.
        context.route('**/*', lambda route: route.continue_() if route.request.url.startswith(url + '/') else route.abort())
        page.add_init_script(f"localStorage.setItem('bearplans.appearance', {theme!r})")
        cdp = context.new_cdp_session(page)
        def transparency(value):
            cdp.send('Emulation.setEmulatedMedia', {'features': [
                {'name': 'prefers-reduced-transparency', 'value': value},
                {'name': 'prefers-reduced-motion', 'value': 'reduce'},
                {'name': 'prefers-color-scheme', 'value': theme},
            ]})
        transparency('reduce')
        page.goto(url + '/#more')
        # Study can precede Stats; exercise the intended surface by its accessible name.
        more = page.get_by_role('region', name='More', exact=True).get_by_role('link', name='Stats', exact=True)
        expect(more).to_be_visible()
        assert page.evaluate("matchMedia('(prefers-reduced-transparency: reduce)').matches")
        assert material(more)['blur'] == 'none', material(more)
        assert material(more)['image'] == 'none', material(more)
        assert material(more)['background'].startswith('rgb('), material(more)
        more.focus()
        assert material(more)['outline'] != 'none', material(more)
        page.screenshot(path=evidence / f'material-more-{width}-{theme}.png')
        page.keyboard.press('Enter')
        expect(page.get_by_role('region', name='Statistics', exact=True)).to_be_visible()
        open_forest(page)
        forest = page.locator('.forest-scene-frame')
        expect(forest).to_be_visible()
        assert material(forest)['image'] == 'none', material(forest)
        assert material(forest)['blur'] == 'none', material(forest)
        assert material(forest)['background'].startswith('rgb('), material(forest)
        page.screenshot(path=evidence / f'material-forest-{width}-{theme}.png')
        transparency('no-preference')
        assert material(forest)['image'] != 'none', material(forest)
        transparency('reduce')
        page.goto(url + '/#track')
        page.get_by_role('button', name='Next task', exact=True).click()
        select = page.locator('.track-duration')
        expect(select).to_be_visible()
        assert material(select)['blur'] == 'none', material(select)
        assert material(select)['background'].startswith('rgb('), material(select)
        page.goto(url + '/#plan')
        page.get_by_role('button', name='Add task', exact=True).click()
        dialog = page.get_by_role('dialog', name='New task', exact=True)
        expect(dialog).to_be_visible()
        expect(dialog).to_have_css('--glass-card-tint', '100%')
        expect(dialog).to_have_css('--glass-card-tint-dark', '100%')
        title = dialog.get_by_label('Title', exact=True)
        title.fill('Synthetic accessibility draft')
        transparency('no-preference')
        expect(dialog).not_to_have_css('--glass-card-tint', '100%')
        expect(title).to_have_value('Synthetic accessibility draft')
        transparency('reduce')
        expect(dialog).to_have_css('--glass-card-tint', '100%')
        expect(title).to_have_value('Synthetic accessibility draft')
        page.keyboard.press('Escape')
        expect(dialog).to_have_count(0)
        page.goto(url + '/#track')
        # Accessibility sizing is a user font preference, not whole-page CSS zoom.
        page.add_style_tag(content='html { font-size: 200% !important; }')
        assert page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')
        expect(select).to_be_visible()
        duration = page.get_by_role('spinbutton', name='Duration (minutes)')
        expect(duration).to_be_enabled()
        duration.focus()
        assert duration.evaluate('el => el === document.activeElement')
        box = duration.bounding_box()
        assert box and box['x'] >= 0 and box['x'] + box['width'] <= width
        page.screenshot(path=evidence / f'material-track-200-{width}-{theme}.png')
        nav = page.locator('.main-navigation-track')
        for link in nav.locator('a:visible').all():
            assert link.evaluate('el => el.scrollWidth <= el.clientWidth'), link.inner_text()
        first = nav.locator('a:visible').first
        last = nav.locator('a:visible').last
        first.focus()
        page.keyboard.press('End')
        box = last.bounding_box()
        bounds = nav.bounding_box()
        assert box and bounds and bounds['x'] >= 0 and bounds['x'] + bounds['width'] <= width
        if width > 640:
            settings = page.locator('.settings-entry').bounding_box()
            assert settings and bounds['x'] + bounds['width'] <= settings['x'] - 4
        assert box['x'] >= bounds['x'] - 1
        assert box['x'] + box['width'] <= bounds['x'] + bounds['width'] + 1
        page.screenshot(path=evidence / f'material-nav-200-{width}-{theme}.png')

    finally:
        context.close()
        server.should_exit = True
        thread.join(timeout=5)
