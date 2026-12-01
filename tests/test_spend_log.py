from playwright.sync_api import Page, expect


def log_spending(page: Page, amount: str, note: str = "", date: str | None = None):
    page.get_by_role("button", name="+ Log spending").first.click()
    modal = page.locator("#modal")
    modal.get_by_label("Amount").fill(amount)
    if date:
        modal.get_by_label("Date").fill(date)
    modal.get_by_label("What was it? (optional)").fill(note)
    modal.get_by_role("button", name="Save").click()


def box(page: Page):
    return page.locator(".panel.deep").first


def test_the_log_sits_inside_the_green_checking_box_under_log_spending(imported: Page):
    page = imported
    log_spending(page, "12.5", "Coffee beans")
    log = box(page).locator(".spend-log")
    expect(log).to_be_visible()
    line = log.locator(".log-line").first
    expect(line.locator(".d")).to_have_text("Dec 10")
    expect(line.locator(".w")).to_have_text("Coffee beans")
    expect(line.locator(".a")).to_have_text("−$12.50")
    # the button comes first, then the log
    button_y = box(page).get_by_role("button", name="+ Log spending").bounding_box()["y"]
    assert log.bounding_box()["y"] > button_y


def test_newest_entry_is_at_the_top(imported: Page):
    page = imported
    log_spending(page, "10", "Older", "2026-12-02")
    log_spending(page, "20", "Newest", "2026-12-08")
    log_spending(page, "30", "Middle", "2026-12-05")
    expect(box(page).locator(".log-line .w")).to_have_text(["Newest", "Middle", "Older"])


def test_the_box_stays_the_same_size_and_only_the_log_scrolls(imported: Page):
    page = imported
    before = box(page).bounding_box()["height"]
    for i in range(14):
        log_spending(page, str(5 + i), f"Item {i}")
    after = box(page).bounding_box()["height"]
    assert abs(after - before) < 1, (before, after)
    scrolls = page.evaluate("() => { const e = document.querySelector('.spend-log'); return e.scrollHeight > e.clientHeight }")
    assert scrolls


def test_tapping_a_line_edits_it_and_checking_follows(imported: Page):
    page = imported
    log_spending(page, "50", "Dinner")
    expect(page.locator(".big").first).to_have_text("$450")
    box(page).locator(".log-line", has_text="Dinner").click()
    page.locator("#modal").get_by_label("Amount").fill("80")
    page.locator("#modal").get_by_role("button", name="Save").click()
    expect(page.locator(".big").first).to_have_text("$420")
    expect(box(page).locator(".log-line .a").first).to_have_text("−$80.00")


def test_tapping_a_line_can_delete_it(imported: Page):
    page = imported
    log_spending(page, "50", "Dinner")
    page.once("dialog", lambda d: d.accept())
    box(page).locator(".log-line", has_text="Dinner").click()
    page.locator("#modal").get_by_role("button", name="Delete").click()
    expect(page.locator(".big").first).to_have_text("$500")
    expect(box(page).get_by_text("Nothing logged this month yet.")).to_be_visible()


def test_a_new_month_starts_with_an_empty_log(imported: Page, app_url):
    page = imported
    log_spending(page, "50", "Dinner")
    page.goto(f"{app_url}index.html?today=2027-01-05")
    expect(box(page).get_by_text("Nothing logged this month yet.")).to_be_visible()
    expect(page.locator(".big").first).to_have_text("$450")  # but the money is still short by what was spent
