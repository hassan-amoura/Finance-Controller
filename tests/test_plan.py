from playwright.sync_api import Page, expect

from conftest import nav


def go_to_month(page: Page, label: str):
    for _ in range(14):
        if page.locator(".month-nav strong").inner_text() == label:
            return
        page.locator(".month-nav button", has_text="›").click()
    raise AssertionError(f"never reached {label}")


def set_cell(page: Page, label: str, value: str):
    cell = page.get_by_label(label, exact=True)
    cell.fill(value)
    cell.press("Enter")


def test_editing_a_bucket_changes_spending_for_that_month_only(imported: Page):
    page = imported
    nav(page, "Plan")
    go_to_month(page, "February 2027")
    spending = page.get_by_label("spending money", exact=True)
    expect(spending).to_have_value("1350")

    set_cell(page, "Travel", "100")
    expect(spending).to_have_value("1550")

    page.locator(".month-nav button", has_text="›").click()
    expect(page.locator(".month-nav strong")).to_have_text("March 2027")
    expect(page.get_by_label("Travel", exact=True)).to_have_value("300")
    expect(spending).to_have_value("1350")


def test_edit_from_this_month_on(imported: Page):
    page = imported
    nav(page, "Plan")
    go_to_month(page, "March 2027")
    page.get_by_role("button", name="This month & after").click()
    set_cell(page, "Must-pay", "200")

    expect(page.get_by_label("spending money", exact=True)).to_have_value("1250")
    page.locator(".month-nav button", has_text="‹").click()
    expect(page.get_by_label("Must-pay", exact=True)).to_have_value("100")  # February untouched
    go_to_month(page, "December 2027")
    expect(page.get_by_label("Must-pay", exact=True)).to_have_value("200")


def test_typing_spending_money_moves_the_difference_to_emergency(imported: Page):
    page = imported
    nav(page, "Plan")
    go_to_month(page, "February 2027")
    set_cell(page, "spending money", "1000")
    expect(page.get_by_label("emergency fund", exact=True)).to_have_value("1150")  # 800 + the 350 not spent
    expect(page.get_by_label("emergency fund", exact=True)).to_be_disabled()
