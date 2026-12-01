from playwright.sync_api import Page, expect

from conftest import nav


def log_spending(page: Page, amount: str, note: str = ""):
    page.get_by_role("button", name="+ Log spending").first.click()
    page.locator("#modal").get_by_label("Amount").fill(amount)
    page.locator("#modal").get_by_label("What was it? (optional)").fill(note)
    page.locator("#modal").get_by_role("button", name="Save").click()


def test_logging_50_drops_checking_by_exactly_50(imported: Page):
    page = imported
    expect(page.locator(".big").first).to_have_text("$500")
    log_spending(page, "50", "Lunch")
    expect(page.locator(".big").first).to_have_text("$450")


def test_the_screen_says_which_number_is_in_the_bank_and_which_is_the_budget(imported: Page):
    page = imported
    emergency = page.locator(".panel", has=page.get_by_text("Emergency fund", exact=True)).first
    expect(emergency.get_by_text("In the bank")).to_be_visible()
    expect(emergency.get_by_text("Budget")).to_be_visible()
    expect(page.get_by_text("In the bank · Acme checking")).to_be_visible()


def test_correcting_a_fund_changes_the_real_balance_not_the_budget(imported: Page):
    page = imported
    toys = page.locator(".panel", has=page.get_by_text("Toys & big purchases", exact=True)).first
    budget_before = toys.locator(".pill.budget").locator("xpath=..").inner_text()
    toys.locator(".number.tap").click()
    page.locator("#modal").get_by_label("Real balance today").fill("640")
    page.locator("#modal").get_by_role("button", name="Update balance").click()
    toys = page.locator(".panel", has=page.get_by_text("Toys & big purchases", exact=True)).first
    expect(toys.locator(".number.tap")).to_have_text("$640")
    assert toys.locator(".pill.budget").locator("xpath=..").inner_text() == budget_before
