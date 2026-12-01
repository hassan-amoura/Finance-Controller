from playwright.sync_api import Page

from conftest import SAMPLE_BUDGET, open_app


def test_friendly_error_when_the_excel_reader_cannot_load(page: Page, app_url):
    page.route("**/vendor/xlsx.full.min.js", lambda route: route.abort())
    open_app(page, app_url)
    with page.expect_event("dialog") as dialog:
        page.set_input_files("#fileSheet", SAMPLE_BUDGET)
    assert "Couldn't load the Excel reader" in dialog.value.message
    dialog.value.dismiss()


def test_excel_reader_is_served_by_the_app_not_a_cdn(page: Page, app_url):
    outside = []
    page.on("request", lambda r: outside.append(r.url) if not r.url.startswith(app_url) else None)
    open_app(page, app_url)
    page.set_input_files("#fileSheet", SAMPLE_BUDGET)
    page.get_by_role("heading", name="Review your import").wait_for()
    assert outside == []
