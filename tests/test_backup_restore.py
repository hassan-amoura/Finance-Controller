import json

from playwright.sync_api import Page, expect

from conftest import SAMPLE_BUDGET, at_date, log_spending, nav, open_app, stored


def export_backup(page: Page, tmp_path):
    page.locator("#settingsBtn").click()
    with page.expect_download() as dl:
        page.get_by_role("button", name="Export backup").click()
    path = tmp_path / dl.value.suggested_filename
    dl.value.save_as(path)
    return path


def erase_everything(page: Page):
    page.locator("#settingsBtn").click()
    page.locator("summary", has_text="Erase").click()
    page.once("dialog", lambda d: d.accept())
    page.get_by_role("button", name="Erase all data on this device").click()
    expect(page.get_by_role("button", name="Restore a folio backup")).to_be_visible()


def build_rich_state(page: Page, app_url):
    """Real money, a finished month, a scenario and an applied extra: everything the backup has to carry."""
    page.get_by_role("button", name="I got paid $3,100").first.click()
    log_spending(page, "50", "Dinner", "2026-12-03")
    at_date(page, app_url, "2027-01-05")  # December becomes a snapshot
    nav(page, "Projections")
    page.get_by_role("button", name="+ New scenario").click()
    page.get_by_role("button", name="+ Add money I expect").click()
    page.get_by_label("Amount", exact=True).fill("700")
    page.get_by_label("Amount", exact=True).press("Enter")


def test_the_backup_carries_the_whole_database(imported: Page, app_url, tmp_path):
    page = imported
    build_rich_state(page, app_url)
    backup = json.loads(export_backup(page, tmp_path).read_text())
    assert backup["format"] == "folio-v4"
    db = backup["db"]
    assert len(db["ledger"]["txns"]) >= 2 and db["scenarios"][0]["events"][0]["amount"] == 700
    assert list(db["snapshots"]) == ["2026-11", "2026-12"]


def test_restore_brings_everything_back_and_snapshots_stay_read_only(imported: Page, app_url, tmp_path):
    page = imported
    build_rich_state(page, app_url)
    before = stored(page)
    backup = export_backup(page, tmp_path)
    erase_everything(page)

    page.set_input_files("#fileBackup", backup)
    expect(page.locator(".big").first).to_be_visible()
    after = stored(page)
    assert after["ledger"] == before["ledger"] and after["snapshots"] == before["snapshots"] and after["scenarios"] == before["scenarios"]
    assert page.evaluate("Object.isFrozen(db.snapshots['2026-12'])")
    nav(page, "More")
    page.locator("#view").get_by_role("button", name="Reports").click()
    expect(page.locator(".month-nav strong")).to_have_text("December 2026")


def test_an_old_v3_backup_still_restores(imported: Page, tmp_path):
    page = imported
    plan = stored(page)["plan"]
    old = {"format": "folio-v3", "exported": "2026-12-09", "db": {
        "version": 3, "plan": plan, "meta": {},
        "actual": {"spends": [{"id": "s1", "date": "2026-12-03", "amount": 75, "note": "Old entry"}], "moves": [], "purchases": [], "adjust": [], "done": {}}}}
    path = tmp_path / "old.json"
    path.write_text(json.dumps(old))
    erase_everything(page)
    page.set_input_files("#fileBackup", path)
    expect(page.locator(".big").first).to_have_text("$1,375")  # v3 meant paydays had already landed: 500 + 950 − 75
    expect(page.locator(".spend-log").get_by_text("Old entry")).to_be_visible()


def test_a_file_that_is_not_a_backup_is_refused_and_changes_nothing(imported: Page, tmp_path):
    page = imported
    before = stored(page)
    path = tmp_path / "nope.json"
    path.write_text(json.dumps({"hello": "world"}))
    messages = []
    page.on("dialog", lambda d: (messages.append(d.message), d.accept()))
    page.set_input_files("#fileBackup", path)
    page.wait_for_timeout(300)
    assert any("isn't a folio backup" in m for m in messages)
    assert stored(page) == before


def test_importing_the_spreadsheet_again_keeps_everything_you_logged(imported: Page, app_url):
    page = imported
    build_rich_state(page, app_url)
    before = stored(page)
    page.locator("#settingsBtn").click()
    page.set_input_files("#fileSheet", SAMPLE_BUDGET)
    page.locator("#modal").get_by_role("button", name="Use this plan").click()
    after = stored(page)
    assert after["ledger"] == before["ledger"] and after["snapshots"] == before["snapshots"] and after["scenarios"] == before["scenarios"]


def test_a_fresh_import_reminds_you_to_enter_bank_balances_once(imported: Page):
    page = imported
    note = page.get_by_role("note")
    expect(note).to_contain_text("Tap each account below to enter the real balance from your bank")
    note.get_by_role("button", name="Got it").click()
    expect(note).to_have_count(0)
    page.reload()
    expect(page.get_by_role("note")).to_have_count(0)


def test_nothing_ever_leaves_the_device(imported: Page, app_url, tmp_path):
    page = imported
    outside = []
    page.on("request", lambda r: outside.append(r.url) if not r.url.startswith(app_url) else None)
    log_spending(page, "5", "Gum")
    for tab in ["Paydays", "Plan", "Projections", "More", "Today"]:
        nav(page, tab)
    nav(page, "More")
    page.locator("#view").get_by_role("button", name="Reports").click()
    export_backup(page, tmp_path)
    assert outside == [], outside
