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
pytest --device "iPhone 15" --browser webkit
pytest -n 4                              # in parallel
pytest --base-url https://hassan-amoura.github.io/Finance-Controller/   # against the live site
pytest --probes                          # also run the edge-case probes in test_probes.py
pytest --tracing retain-on-failure --screenshot only-on-failure
```

Every test pins "today" to 2026-12-10 (the app reads `?today=` from the URL), so the expected numbers don't change over time.

If the Sheet's layout changes, update `tests/fixtures/make_sample_budget.py` and run it to rebuild the sample file.
