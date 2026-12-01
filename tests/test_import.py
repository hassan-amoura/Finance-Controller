from playwright.sync_api import Page, expect

from conftest import SAMPLE_BUDGET, nav, open_app


def test_welcome_screen_offers_import(page: Page, app_url):
    open_app(page, app_url)
    expect(page.get_by_role("button", name="Import my budget spreadsheet")).to_be_visible()
    expect(page.get_by_text("No account, no bank connection, no tracking.")).to_be_visible()


def test_import_shows_review_before_applying(page: Page, app_url):
    open_app(page, app_url)
    page.set_input_files("#fileSheet", SAMPLE_BUDGET)

    review = page.locator("#modal")
    expect(review.get_by_role("heading", name="Review your import")).to_be_visible()
    for found in ["Paychecks", "Rent", "Car loan", "4 bonus payouts", "Account names"]:
        expect(review.get_by_text(found, exact=True)).to_be_visible()
    expect(review.locator(".kv", has_text="Emergency fund at the end")).to_contain_text("$12,241")
    expect(review.locator(".kv", has_text="Car paid off")).to_contain_text("Apr 30")

    # nothing saved until you confirm
    review.get_by_role("button", name="Cancel").click()
    assert page.evaluate("localStorage.getItem('folio-v4')") is None


def test_today_after_import(imported: Page):
    page = imported
    expect(page.locator(".big").first).to_have_text("$500")  # the balance you typed; the Nov 30 paycheck counts once you mark it received
    expect(page.get_by_text("$1,900 left of")).to_be_visible()
    # the Nov 30 paycheck has come and gone but you haven't said it landed, so it's the one waiting for you
    waiting = page.locator(".panel", has_text="Payday — waiting for you")
    expect(waiting).to_contain_text("Mon, Nov 30")
    expect(waiting).to_contain_text("I got paid $3,100")


def test_editing_a_transfer_rebalances_the_payday(imported: Page):
    page = imported
    nav(page, "Paydays")
    dec15 = page.locator(".payday", has_text="Tue, Dec 15")
    expect(dec15.get_by_label("leave in emergency account")).to_have_value("750")

    travel = dec15.get_by_label("Travel", exact=True)
    travel.fill("100")
    travel.press("Enter")
    # the $200 not sent to Travel stays in the emergency account; spending money doesn't move
    expect(dec15.get_by_label("leave in emergency account")).to_have_value("950")
    expect(dec15.get_by_label("spending to checking")).to_have_value("950")


def test_payday_transfers_match_the_sheet(imported: Page):
    page = imported
    nav(page, "Paydays")
    nov30 = page.locator(".payday", has_text="Mon, Nov 30")
    expect(nov30.locator(".line", has_text="Acme card — bills").get_by_role("spinbutton")).to_have_value("1900")
    expect(nov30.get_by_label("spending to checking")).to_have_value("950")
    expect(nov30.get_by_label("leave in emergency account")).to_have_value("250")
    expect(nov30.get_by_text("Not marked done")).to_be_visible()

    # the app re-renders the list on change, so click and re-query rather than .check()
    nov30.get_by_label("Transfers done").click()
    expect(nov30).to_be_hidden()  # finished paydays drop off the list...
    page.get_by_role("button", name="Show all").click()
    expect(nov30.get_by_label("Transfers done")).to_be_checked()  # ...but are still there
    expect(nov30.get_by_text("Done", exact=True)).to_be_visible()

    # marking it done moved the money: $950 into checking on top of the $500 that was already there
    nav(page, "Today")
    expect(page.locator(".big").first).to_have_text("$1,450")
