from playwright.sync_api import Page, expect

from conftest import nav


def test_navigation_fits_the_screen(imported: Page):
    page = imported
    width = page.viewport_size["width"]
    if width <= 700:
        expect(page.locator("#bottom")).to_be_visible()
        expect(page.locator("#nav")).to_be_hidden()
    else:
        expect(page.locator("#nav")).to_be_visible()
        expect(page.locator("#bottom")).to_be_hidden()

    for tab in ["Paydays", "Plan", "Projections", "More", "Today"]:
        nav(page, tab)
    # nothing should scroll sideways on a phone
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
