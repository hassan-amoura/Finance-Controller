from playwright.sync_api import Page, expect

from conftest import nav


def log_spending(page: Page, amount: str, note: str):
    page.get_by_role("button", name="+ Log spending").first.click()
    modal = page.locator("#modal")
    modal.get_by_label("Amount").fill(amount)
    modal.get_by_label("What was it? (optional)").fill(note)
    modal.get_by_role("button", name="Save").click()


def test_overspending_comes_out_of_savings_on_the_15th(imported: Page):
    page = imported
    log_spending(page, "2300", "Christmas presents")

    expect(page.locator(".panel.deep .big")).to_have_text("−$1,800")  # $500 in the bank − $2,300
    expect(page.get_by_text("$400.00 over this month")).to_be_visible()  # $1,900 budgeted

    nav(page, "Paydays")
    dec15 = page.locator(".payday", has_text="Tue, Dec 15")
    expect(dec15.get_by_label("spending to checking")).to_have_value("1350")
    expect(dec15.locator(".line", has_text="Acme checking — spending")).to_contain_text("$150 from Toys & big purchases, $250 from Travel")
    expect(dec15.get_by_label("Travel", exact=True)).to_have_value("50")


def test_logged_spending_survives_a_reload(imported: Page):
    page = imported
    log_spending(page, "42.50", "Dog toys")
    expect(page.locator(".spend-log").get_by_text("Dog toys")).to_be_visible()

    page.reload()
    expect(page.locator(".spend-log").get_by_text("Dog toys")).to_be_visible()
    expect(page.locator(".spend-log").get_by_text("−$42.50")).to_be_visible()


def test_correcting_checking_to_the_real_balance(imported: Page):
    page = imported
    page.locator(".big.tap").click()
    page.locator("#modal").get_by_label("Acme checking").fill("1200")
    page.locator("#modal").get_by_role("button", name="Update").click()
    expect(page.locator(".big").first).to_have_text("$1,200")
