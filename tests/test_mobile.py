from playwright.sync_api import Page, expect

from conftest import log_spending, nav

TABS = ["Today", "Paydays", "Plan", "Projections", "More"]


def sideways_overflow(page: Page) -> int:
    return page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")


def test_navigation_fits_the_screen(imported: Page):
    page = imported
    width = page.viewport_size["width"]
    if width <= 700:
        expect(page.locator("#bottom")).to_be_visible()
        expect(page.locator("#nav")).to_be_hidden()
    else:
        expect(page.locator("#nav")).to_be_visible()
        expect(page.locator("#bottom")).to_be_hidden()

    buttons = page.locator("#nav button:visible, #bottom button:visible")
    expect(buttons).to_have_text(TABS)
    for box in (b.bounding_box() for b in buttons.all()):  # every tab is fully on screen
        assert box["x"] >= 0 and box["x"] + box["width"] <= width + 0.5, box

    for tab in [*TABS[1:], "Today"]:
        nav(page, tab)
        assert sideways_overflow(page) <= 0, f"{tab} scrolls sideways"


def test_nothing_scrolls_sideways_on_the_other_pages(imported: Page, app_url):
    page = imported
    log_spending(page, "12", "A rather long description to make sure the log line truncates instead of overflowing")
    assert sideways_overflow(page) <= 0
    nav(page, "Plan")
    page.get_by_role("button", name="Goals", exact=True).click()
    assert sideways_overflow(page) <= 0
    nav(page, "More")
    for name in ["Reports", "Partner", "Settings"]:
        page.locator("#view").get_by_role("button", name=name).click()
        assert sideways_overflow(page) <= 0, f"{name} scrolls sideways"
        nav(page, "More")
