import functools
import http.server
import os
import re
import threading
from pathlib import Path

import pytest
from playwright.sync_api import Page, expect

ROOT = Path(__file__).resolve().parent.parent
APP_DIR = Path(os.environ.get("FOLIO_APP_DIR", ROOT / "financial-freedom-app"))
SAMPLE_BUDGET = Path(__file__).parent / "fixtures" / "sample-budget.xlsx"

# Every test pins "today" so the numbers don't drift as real time passes.
TODAY = "2026-12-10"


def pytest_addoption(parser):
    parser.addoption("--probes", action="store_true", help="also run the edge-case probe tests")


def pytest_collection_modifyitems(config, items):
    if config.getoption("--probes"):
        return
    skip = pytest.mark.skip(reason="probe test, run with --probes")
    for item in items:
        if "probe" in item.keywords:
            item.add_marker(skip)


@pytest.fixture(scope="session")
def app_url(pytestconfig):
    """--base-url if given (e.g. the GitHub Pages site), otherwise serve the app folder locally."""
    base = pytestconfig.getoption("base_url", None)
    if base:
        yield base.rstrip("/") + "/"
        return
    handler = functools.partial(QuietHandler, directory=str(APP_DIR))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", int(os.environ.get("FOLIO_PORT", 0))), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_address[1]}/"
    server.shutdown()


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@pytest.fixture(scope="session")
def browser_context_args(browser_context_args):
    # the app registers a service worker; keep it out of the way so page.route() sees every request
    return {**browser_context_args, "service_workers": "block"}


def open_app(page: Page, app_url: str, today: str = TODAY):
    page.goto(f"{app_url}index.html?today={today}")
    expect(page.locator(".logo")).to_have_text("folio.")


def nav(page: Page, name: str):
    """Click a tab in whichever nav is showing (top on desktop, bottom on a phone)."""
    page.locator("#nav button:visible, #bottom button:visible").filter(has_text=re.compile(rf"^{name}$")).click()


@pytest.fixture
def imported(page: Page, app_url):
    """App opened with the sample budget imported."""
    open_app(page, app_url)
    page.set_input_files("#fileSheet", SAMPLE_BUDGET)
    expect(page.get_by_role("heading", name="Review your import")).to_be_visible()
    page.get_by_role("button", name="Use this plan").click()
    expect(page.locator(".big").first).to_be_visible()
    return page


def log_spending(page: Page, amount: str, note: str = "", date: str | None = None):
    """Log spending from the checking box on Today."""
    page.get_by_role("button", name="+ Log spending").first.click()
    modal = page.locator("#modal")
    modal.get_by_label("Amount").fill(amount)
    if date:
        modal.get_by_label("Date").fill(date)
    modal.get_by_label("What was it? (optional)").fill(note)
    modal.get_by_role("button", name="Save").click()


def stored(page: Page) -> dict:
    """The saved database, straight from localStorage."""
    import json
    return json.loads(page.evaluate("localStorage.getItem('folio-v4')"))


def at_date(page: Page, app_url, today: str):
    """Reopen the app as if it were `today` (the saved data stays)."""
    page.goto(f"{app_url}index.html?today={today}")
    expect(page.locator(".logo")).to_have_text("folio.")
