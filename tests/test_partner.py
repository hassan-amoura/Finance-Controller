from playwright.sync_api import Page, expect

from conftest import nav


def test_partner_says_coming_soon(imported: Page):
    page = imported
    nav(page, "More")
    page.locator("#view").get_by_role("button", name="Partner").click()
    expect(page.get_by_role("heading", name="Partner")).to_be_visible()
    expect(page.locator("#view").get_by_text("Coming soon")).to_be_visible()


def test_partner_talks_to_nobody(imported: Page, app_url):
    page = imported
    outside = []
    page.on("request", lambda r: outside.append(r.url) if not r.url.startswith(app_url) else None)
    nav(page, "More")
    page.locator("#view").get_by_role("button", name="Partner").click()
    expect(page.locator("#view").get_by_text("Coming soon")).to_be_visible()
    assert outside == []
    expect(page.locator("#view input, #view textarea, #view select")).to_have_count(0)  # nothing to sign in to or share
