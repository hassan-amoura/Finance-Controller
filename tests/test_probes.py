"""Edge cases that are less about folio and more about how the suite runs.
Off by default; run with --probes."""
import pytest
from playwright.sync_api import Browser, Page, expect

from conftest import TODAY, open_app

_attempts = {"count": 0}


@pytest.mark.probe
@pytest.mark.flaky(reruns=2)
def test_fails_once_then_passes(page: Page, app_url):
    """Should be reported as flaky, not failed."""
    _attempts["count"] += 1
    open_app(page, app_url)
    assert _attempts["count"] > 1, "first attempt fails on purpose"


@pytest.mark.probe
def test_data_stays_on_one_device_with_block(imported: Page, browser: Browser, app_url):
    """A second context is a second device: it must not see the first one's data.
    Closes its own context with a with-block, the way a lot of real suites do."""
    with browser.new_context(service_workers="block") as other:
        p2 = other.new_page()
        p2.goto(f"{app_url}index.html?today={TODAY}")
        expect(p2.get_by_role("button", name="Import my budget spreadsheet")).to_be_visible()


@pytest.fixture
def second_device(browser: Browser):
    ctx = browser.new_context(service_workers="block")
    yield ctx
    ctx.close()


@pytest.mark.probe
def test_data_stays_on_one_device_fixture(imported: Page, second_device, app_url):
    """Same check, with the extra context closed by a fixture instead of the test."""
    p2 = second_device.new_page()
    p2.goto(f"{app_url}index.html?today={TODAY}")
    expect(p2.get_by_role("button", name="Import my budget spreadsheet")).to_be_visible()


@pytest.mark.probe
def test_runs_longer_than_a_few_minutes(imported: Page):
    """Holds the session open ~4 minutes, for checking video/steps on long tests."""
    for _ in range(24):
        imported.wait_for_timeout(10_000)
        imported.mouse.wheel(0, 200)
    expect(imported.locator(".big").first).to_be_visible()
