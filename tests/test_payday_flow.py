import json

from playwright.sync_api import Page, expect

from conftest import nav


def correct_fund(page: Page, name: str, value: str):
    panel = page.locator(".panel", has=page.get_by_text(name, exact=True)).first
    panel.locator(".number.tap").click()
    page.locator("#modal").get_by_label("Real balance today").fill(value)
    page.locator("#modal").get_by_role("button", name="Update balance").click()


def hysa(page: Page):
    return page.locator(".panel", has=page.get_by_text("Emergency fund", exact=True)).first.locator(".number.tap")


def nov30(page: Page):
    return page.locator(".payday", has_text="Mon, Nov 30")


def send(page: Page, line: str):
    """Press Send on one line of the Nov 30 payday, e.g. send(page, "Acme card — bills")."""
    nov30(page).locator(".line", has_text=line).get_by_role("button", name="Send").click()


def txns(page: Page):
    return json.loads(page.evaluate("localStorage.getItem('folio-v4')"))["ledger"]["txns"]


def test_the_date_hits_and_it_asks_whether_you_got_paid(imported: Page):
    page = imported
    correct_fund(page, "Emergency fund", "3300")
    card = page.locator(".panel", has_text="Payday — waiting for you")
    expect(card).to_contain_text("Zenith HYSA has $3,300 now")
    expect(card).to_contain_text("it will show $6,400 once this check lands")  # 3,300 + the 3,100 paycheck
    expect(hysa(page)).to_have_text("$3,300")  # asking didn't change anything


def test_i_got_paid_puts_the_check_in_the_hysa(imported: Page):
    page = imported
    correct_fund(page, "Emergency fund", "3300")
    page.get_by_role("button", name="I got paid $3,100").first.click()
    expect(hysa(page)).to_have_text("$6,400")
    expect(page.locator(".panel", has_text="Payday — send the transfers")).to_be_visible()


def test_each_transfer_comes_out_of_the_hysa_and_lands_where_it_went(imported: Page):
    page = imported
    correct_fund(page, "Emergency fund", "3300")
    page.get_by_role("button", name="I got paid $3,100").first.click()

    nav(page, "Paydays")
    card = nov30(page)
    send(page, "Acme card — bills")
    expect(card.locator(".line", has_text="Acme card — bills")).to_contain_text("Sent")
    nav(page, "Today")
    expect(hysa(page)).to_have_text("$4,500")  # 6,400 − the 1,900 bills

    nav(page, "Paydays")
    send(page, "Acme checking — spending")
    nav(page, "Today")
    expect(hysa(page)).to_have_text("$3,550")  # − 950
    expect(page.locator(".big").first).to_have_text("$1,450")  # checking: 500 + 950


def test_deciding_on_the_spot_how_much_goes_to_spending(imported: Page):
    page = imported
    page.get_by_role("button", name="I got paid $3,100").first.click()
    nav(page, "Paydays")
    amount = nov30(page).get_by_label("spending to checking")
    amount.fill("1200")
    amount.press("Enter")
    send(page, "Acme checking — spending")
    nav(page, "Today")
    expect(page.locator(".big").first).to_have_text("$1,700")  # 500 + the 1,200 chosen


def test_editing_a_sent_amount_corrects_the_balances_and_undo_puts_it_back(imported: Page):
    page = imported
    page.get_by_role("button", name="I got paid $3,100").first.click()
    nav(page, "Paydays")
    send(page, "Acme checking — spending")
    sent = nov30(page).get_by_label("spending to checking")
    sent.fill("1000")
    sent.press("Enter")
    nav(page, "Today")
    expect(page.locator(".big").first).to_have_text("$1,500")
    expect(hysa(page)).to_have_text("$2,100")  # 3,100 − 1,000

    nav(page, "Paydays")
    nov30(page).get_by_role("button", name="Undo").click()
    nav(page, "Today")
    expect(page.locator(".big").first).to_have_text("$500")
    expect(hysa(page)).to_have_text("$3,100")


def test_the_leftover_is_what_stays_in_the_hysa(imported: Page):
    page = imported
    page.get_by_role("button", name="I got paid $3,100").first.click()
    nav(page, "Paydays")
    card = nov30(page)
    expect(card.locator(".line", has_text="Leave in Zenith HYSA")).to_contain_text("$250")
    send(page, "Acme card — bills")
    send(page, "Acme checking — spending")
    nav(page, "Today")
    expect(hysa(page)).to_have_text("$250")  # 3,100 − 1,900 − 950


def test_sending_everything_finishes_the_payday_and_the_next_one_moves_up(imported: Page):
    page = imported
    page.get_by_role("button", name="I got paid $3,100").first.click()
    nav(page, "Paydays")
    for line in ["Acme card — bills", "Acme checking — spending"]:
        send(page, line)
    nav(page, "Today")
    expect(page.locator(".panel", has_text="Next payday")).to_contain_text("Tue, Dec 15")


def test_a_nov_30_paycheck_belongs_to_november(imported: Page):
    page = imported
    page.get_by_role("button", name="I got paid $3,100").first.click()
    assert [t["date"] for t in txns(page) if t["kind"] == "income"] == ["2026-11-30"]


def test_the_real_check_can_differ_from_the_plan(imported: Page):
    page = imported
    nav(page, "Paydays")
    head = nov30(page).get_by_label("paycheck", exact=True)
    head.fill("3250")
    head.press("Enter")
    page.get_by_role("button", name="I got paid $3,250").first.click()
    nav(page, "Today")
    expect(hysa(page)).to_have_text("$3,250")


def test_the_today_card_amounts_are_editable_and_flow_through(imported: Page):
    page = imported
    page.get_by_role("button", name="I got paid $3,100").first.click()
    card = page.locator(".panel", has_text="Payday — send the transfers")
    bills = card.locator(".line", has_text="Acme card — bills").get_by_role("spinbutton")
    bills.fill("2000")
    bills.press("Enter")
    expect(card.locator(".line", has_text="Leave in Zenith HYSA")).to_contain_text("$150")  # the extra 100 came out of what stays
