from playwright.sync_api import Page, expect

from conftest import at_date, log_spending, nav, stored


def reports(page: Page):
    nav(page, "More")
    page.locator("#view").get_by_role("button", name="Reports").click()


def test_a_finished_month_is_saved_when_the_next_month_starts(imported: Page, app_url):
    page = imported
    log_spending(page, "50", "Dinner", "2026-12-03")
    assert stored(page)["snapshots"] == {}  # December isn't finished yet
    at_date(page, app_url, "2027-01-05")
    assert list(stored(page)["snapshots"]) == ["2026-12"]


def test_a_month_with_nothing_in_it_is_not_saved(imported: Page, app_url):
    page = imported
    at_date(page, app_url, "2027-02-03")
    assert stored(page)["snapshots"] == {}
    reports(page)
    expect(page.get_by_text("No finished months yet")).to_be_visible()


def test_the_report_shows_the_dashboard_as_it_was(imported: Page, app_url):
    page = imported
    log_spending(page, "50", "Dinner", "2026-12-03")
    at_date(page, app_url, "2027-01-05")
    reports(page)
    expect(page.locator(".month-nav strong")).to_have_text("December 2026")
    expect(page.get_by_text("Read-only snapshot of December 2026")).to_be_visible()
    expect(page.locator(".panel.deep .big")).to_have_text("$450")  # in the bank at the end of December
    expect(page.get_by_text("spent $50.00 of $1,900 spending money")).to_be_visible()
    expect(page.locator(".spend-log .log-line .w")).to_have_text(["Dinner"])


def test_a_snapshot_never_changes_and_has_nothing_to_edit(imported: Page, app_url):
    page = imported
    log_spending(page, "50", "Dinner", "2026-12-03")
    at_date(page, app_url, "2027-01-05")
    log_spending(page, "999", "Late entry for December", "2026-12-20")  # the live ledger changes...
    assert stored(page)["snapshots"]["2026-12"]["actual"]["spent"] == 50  # ...the snapshot doesn't
    reports(page)
    expect(page.locator("#view input")).to_have_count(0)
    expect(page.locator(".spend-log button")).to_have_count(0)
    assert page.evaluate("Object.isFrozen(db.snapshots['2026-12']) && Object.isFrozen(db.snapshots['2026-12'].txns)")


def test_flip_back_through_old_months(imported: Page, app_url):
    page = imported
    log_spending(page, "50", "Dinner", "2026-12-03")
    at_date(page, app_url, "2027-01-05")
    log_spending(page, "20", "Snacks", "2027-01-04")
    at_date(page, app_url, "2027-02-03")
    reports(page)
    expect(page.locator(".month-nav strong")).to_have_text("January 2027")
    expect(page.locator(".spend-log .log-line .w")).to_have_text(["Snacks"])
    page.get_by_role("button", name="Older month").click()
    expect(page.locator(".month-nav strong")).to_have_text("December 2026")
    expect(page.locator(".spend-log .log-line .w")).to_have_text(["Dinner"])
    page.get_by_role("button", name="Newer month").click()
    expect(page.locator(".month-nav strong")).to_have_text("January 2027")


def test_the_new_month_opens_with_the_real_balances_of_the_last_one(imported: Page, app_url):
    page = imported
    log_spending(page, "50", "Dinner", "2026-12-03")
    at_date(page, app_url, "2027-01-05")
    log_spending(page, "20", "Snacks", "2027-01-04")
    at_date(page, app_url, "2027-02-03")
    snaps = stored(page)["snapshots"]
    assert snaps["2027-01"]["opening"] == snaps["2026-12"]["closing"]
    assert snaps["2027-01"]["closing"]["checking"] == snaps["2026-12"]["closing"]["checking"] - 20


def test_the_tabs_are_today_paydays_plan_projections_and_more(imported: Page):
    page = imported
    visible = page.locator("#nav button:visible, #bottom button:visible")
    expect(visible).to_have_text(["Today", "Paydays", "Plan", "Projections", "More"])
    nav(page, "More")
    expect(page.locator("#view").get_by_role("button", name="Reports")).to_be_visible()
    expect(page.locator("#view").get_by_role("button", name="Settings")).to_be_visible()


def test_goals_live_inside_plan(imported: Page):
    page = imported
    nav(page, "Plan")
    page.get_by_role("button", name="Goals", exact=True).click()
    expect(page.get_by_role("heading", name="Goals")).to_be_visible()
    page.get_by_role("button", name="Budget", exact=True).click()
    expect(page.get_by_role("heading", name="Your plan")).to_be_visible()
