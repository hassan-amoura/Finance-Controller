from playwright.sync_api import Page, expect

from conftest import nav


def test_backup_and_restore(imported: Page, tmp_path):
    page = imported
    nav(page, "Spend")
    page.get_by_role("button", name="+ Log spending").first.click()
    page.locator("#modal").get_by_label("Amount").fill("75")
    page.locator("#modal").get_by_role("button", name="Save").click()

    page.locator("#settingsBtn").click()
    with page.expect_download() as dl:
        page.get_by_role("button", name="Export backup").click()
    backup = tmp_path / dl.value.suggested_filename
    dl.value.save_as(backup)
    assert backup.stat().st_size > 1000

    page.locator("summary", has_text="Erase").click()
    page.once("dialog", lambda d: d.accept())
    page.get_by_role("button", name="Erase all data on this device").click()
    expect(page.get_by_role("button", name="Restore a folio backup")).to_be_visible()

    page.set_input_files("#fileBackup", backup)
    expect(page.locator(".big").first).to_have_text("$1,375")  # 1,450 - the 75 logged before the backup
