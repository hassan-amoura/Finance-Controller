from playwright.sync_api import Page, expect

from conftest import nav, stored


def new_bonus(page: Page, amount: str, travel: str = "", invest: str = ""):
    """In the sandbox: a new scenario with one expected bonus, and where it would go."""
    nav(page, "Projections")
    page.get_by_role("button", name="+ New scenario").click()
    page.get_by_role("button", name="+ Add money I expect").click()
    page.get_by_label("Amount", exact=True).fill(amount)
    page.get_by_label("Amount", exact=True).press("Enter")
    for label, value in [("Put in Travel", travel), ("Put in Brokerage / IRA", invest)]:
        if value:
            box = page.get_by_label(label)
            box.fill(value)
            box.press("Enter")


def change(page: Page, acct: str):
    return page.locator(f'#projection tr[data-acct="{acct}"] td').last


def test_the_sandbox_shows_what_every_account_would_look_like(imported: Page):
    page = imported
    new_bonus(page, "5000", travel="2000", invest="1000")
    expect(change(page, "travel")).to_have_text("+$2,000")
    expect(change(page, "invest")).to_have_text("+$1,000")
    expect(change(page, "emergency")).to_have_text("+$2,000")  # 5,000 − 2,000 − 1,000 stays in the HYSA
    expect(change(page, "checking")).to_have_text("—")
    expect(page.locator(".line.total", has_text="Stays in Zenith HYSA")).to_contain_text("$2,000")


def test_nothing_real_changes_while_you_play(imported: Page):
    page = imported
    before = stored(page)
    new_bonus(page, "5000", travel="2000")
    after = stored(page)
    assert after["ledger"] == before["ledger"]
    assert after["plan"] == before["plan"]
    assert len(after["scenarios"]) == 1
    nav(page, "Today")
    expect(page.locator(".big").first).to_have_text("$500")  # real checking untouched


def test_the_in_the_bank_column_is_real_money_today(imported: Page):
    page = imported
    new_bonus(page, "5000", travel="2000")
    expect(page.locator('#projection tr[data-acct="travel"] td').nth(1)).to_have_text("$0")
    expect(page.locator('#projection tr[data-acct="checking"] td').nth(1)).to_have_text("$500")


def test_placing_more_than_the_amount_is_flagged(imported: Page):
    page = imported
    new_bonus(page, "1000", travel="1500")
    expect(page.get_by_text("You've placed more than the amount.")).to_be_visible()


def test_scenarios_survive_a_reload(imported: Page):
    page = imported
    new_bonus(page, "5000", travel="2000")
    page.reload()
    nav(page, "Projections")
    expect(page.get_by_label("Amount", exact=True)).to_have_value("5000")
    expect(change(page, "travel")).to_have_text("+$2,000")


def test_apply_makes_it_a_real_expected_payday_you_can_receive_and_send(imported: Page):
    page = imported
    new_bonus(page, "5000", travel="2000")
    page.once("dialog", lambda d: d.accept())
    page.get_by_role("button", name="Apply to my plan").click()
    assert len(stored(page)["plan"]["extras"]) == 1
    expect(page.get_by_text("Applied on")).to_be_visible()

    nav(page, "Paydays")
    card = page.locator(".payday", has_text="Thu, Dec 10")
    expect(card).to_contain_text("Bonus")
    card.get_by_role("button", name="I got paid $5,000").click()
    card.locator(".line", has_text="Travel").get_by_role("button", name="Send").click()
    nav(page, "Today")
    expect(page.locator(".panel", has=page.get_by_text("Travel", exact=True)).first.locator(".number.tap")).to_have_text("$2,000")


def test_an_applied_payday_can_be_taken_back_out_of_the_plan(imported: Page):
    page = imported
    new_bonus(page, "5000", travel="2000")
    page.once("dialog", lambda d: d.accept())
    page.get_by_role("button", name="Apply to my plan").click()
    nav(page, "Paydays")
    page.get_by_role("button", name="Remove this expected money from the plan").click()
    assert stored(page)["plan"]["extras"] == []
    nav(page, "Projections")
    expect(page.get_by_role("button", name="Apply to my plan")).to_be_visible()  # the scenario is editable again
