# Tests

End-to-end tests for folio, written with pytest + pytest-playwright.
They use `tests/fixtures/sample-budget.xlsx`, which has the same tabs as the real budget Sheet but made-up numbers. Keep it that way, this repo is public.

## Setup (Python 3.12+)

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements-test.txt
python -m playwright install chromium firefox webkit
```

## Run

```bash
pytest                                   # serves financial-freedom-app/ locally, Chromium
pytest --browser webkit --browser firefox
pytest --device "iPhone 15" --browser webkit   # phone-sized screen (use --browser chromium if WebKit isn't installed)
pytest -n 4                              # in parallel
pytest --base-url https://hassan-amoura.github.io/Finance-Controller/   # against the live site
pytest --probes                          # also run the edge-case probes in test_probes.py
pytest --tracing retain-on-failure --screenshot only-on-failure
```

Every test pins "today" to 2026-12-10 (the app reads `?today=` from the URL), so the expected numbers don't change over time.

## What's covered

| File | What it checks |
| --- | --- |
| `test_ledger.py` | The money maths, called directly: balances, transfers, corrections, the v3 migration, snapshots, forecasts |
| `test_real_money.py`, `test_spend_log.py` | Real balances vs. the budget; the spending log inside the checking box |
| `test_payday_flow.py` | Date hits → I got paid → send each transfer → balances follow |
| `test_reports.py` | Month rollover, read-only snapshots, flipping back through months, the tabs |
| `test_projections.py`, `test_partner.py` | The sandbox and Apply; the Coming soon page |
| `test_backup.py`, `test_backup_restore.py` | Backup and restore (including old v3 backups), nothing leaves the device |
| `test_import*.py` | Spreadsheet import, account names, formulas with no saved value |
| `test_mobile.py` | Navigation fits, nothing scrolls sideways |

Tests that need other dates reopen the app with `?today=` (see `at_date` in `conftest.py`). Tests that need an unusual workbook build a throwaway one in `tmp_path` with openpyxl, so no extra `.xlsx` files live in the repo. The sample fixture carries saved formula values, like a real Excel or Sheets export.

If the Sheet's layout changes, update `tests/fixtures/make_sample_budget.py` and run it to rebuild the sample file.
