from openpyxl import Workbook
from playwright.sync_api import Page, expect

from conftest import open_app

NOTE = "Every paycheck lands in your Zenith HYSA. On each payday, whatever stays in Zenith is your emergency fund."


def transfers_workbook(path, extra_header_cells=()):
    """A made-up Transfers tab; extra_header_cells land in the same row as the real column headers."""
    wb = Workbook()
    wb.remove(wb.active)
    ws = wb.create_sheet("Transfers")
    ws["A1"] = "Every paycheck lands in your Zenith HYSA."
    heads = ["Payday", "Budget month", "Which check", "Paycheck (into Zenith)", "→ Pay Acme card (bills)",
             "→ Acme checking (spending)", "→ Acme HYSA buckets", "→ Investing",
             "Stays in Zenith (+) / from Zenith (−)", *extra_header_cells]
    for i, h in enumerate(heads, 1):
        ws.cell(row=6, column=i, value=h)
    wb.save(path)
    return path


def import_and_read_accounts(page: Page, app_url, path):
    open_app(page, app_url)
    page.set_input_files("#fileSheet", path)
    page.locator("#modal").get_by_role("button", name="Use this plan").click()
    page.locator("#settingsBtn").click()
    return {
        "emergency": page.get_by_label("Where paychecks land").input_value(),
        "checking": page.get_by_label("Spending account").input_value(),
    }


def test_account_names_come_from_the_column_headers(page: Page, app_url, tmp_path):
    accounts = import_and_read_accounts(page, app_url, transfers_workbook(tmp_path / "plain.xlsx"))
    assert accounts == {"emergency": "Zenith HYSA", "checking": "Acme checking"}


def test_a_note_sentence_in_the_header_row_is_not_used_as_an_account_name(page: Page, app_url, tmp_path):
    accounts = import_and_read_accounts(page, app_url, transfers_workbook(tmp_path / "note.xlsx", [NOTE]))
    assert accounts["emergency"] == "Zenith HYSA"
    assert "lands in" not in accounts["emergency"]
