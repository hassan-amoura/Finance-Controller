import json

from openpyxl import Workbook
from playwright.sync_api import Page, expect

from conftest import SAMPLE_BUDGET, open_app


def uncached_workbook(path):
    """openpyxl saves formulas without a value, like a file built by a script (Excel and Sheets always save one)."""
    wb = Workbook()
    wb.remove(wb.active)
    ws = wb.create_sheet("Inputs")
    for row in [("Input", "Amount"), ("Paycheck — Dec 2026", 3100), ("Paycheck — Jan 2027 onward", "=B2-100"),
                ("Fixed bills per month", 3000), ("Paid on the 1st", "=B4-500")]:
        ws.append(row)
    wb.save(path)
    return path


def test_formulas_without_a_saved_value_are_flagged_not_imported_as_zero(page: Page, app_url, tmp_path):
    open_app(page, app_url)
    page.set_input_files("#fileSheet", uncached_workbook(tmp_path / "script-made.xlsx"))

    review = page.locator("#modal")
    expect(review.get_by_role("alert")).to_contain_text("2 formula cells have no saved value")
    review.get_by_role("button", name="Use this plan").click()

    db = json.loads(page.evaluate("localStorage.getItem('folio-v3')"))
    schedule = (db.get("db") or db)["plan"]["pay"]["schedule"]
    assert [p["amount"] for p in schedule] == [3100]  # the typed paycheck, and no fake $0 for the formula one


def test_a_normal_export_has_no_warning(page: Page, app_url):
    open_app(page, app_url)
    page.set_input_files("#fileSheet", SAMPLE_BUDGET)
    review = page.locator("#modal")
    expect(review.get_by_role("heading", name="Review your import")).to_be_visible()
    expect(review.get_by_role("alert")).to_have_count(0)
