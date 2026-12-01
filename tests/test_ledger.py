"""The ledger (real money) is pure maths, so these tests call it directly in the page: no clicking needed."""
from playwright.sync_api import Page, expect

from conftest import open_app

PLAN = """
  const plan = FolioImporter.blankPlan('2026-12');
  plan.accounts = { emergency: 'Zenith HYSA', checking: 'Acme checking', card: 'Acme card', buckets: 'Zenith buckets', invest: 'Brokerage' };
  plan.emergency.start = 3300; plan.checking.start = 500; plan.checking.asOf = '2026-11-30';
  plan.buckets.forEach(b => b.start = 0); plan.invest.start = 0;
"""


def run(page: Page, app_url, js):
    open_app(page, app_url)
    return page.evaluate("() => {" + PLAN + js + "}")


def test_a_paycheck_lands_in_the_hysa_and_transfers_move_money(page: Page, app_url):
    got = run(page, app_url, """
      const L = FolioLedger, t = [];
      t.push({ id: 'a', date: '2026-11-30', kind: 'income', from: null, to: 'emergency', amount: 4470, payday: 'p1' });
      const afterPay = L.balances(plan, t).emergency;
      t.push({ id: 'b', date: '2026-11-30', kind: 'transfer', from: 'emergency', to: 'card', amount: 2000, payday: 'p1', key: 'card' });
      t.push({ id: 'c', date: '2026-11-30', kind: 'transfer', from: 'emergency', to: 'checking', amount: 950, payday: 'p1', key: 'checking' });
      t.push({ id: 'd', date: '2026-11-30', kind: 'transfer', from: 'emergency', to: 'travel', amount: 300, payday: 'p1', key: 'bucket:travel' });
      const b = L.balances(plan, t);
      return { afterPay, hysa: b.emergency, checking: b.checking, travel: b.travel, card: b.card };
    """)
    assert got == {"afterPay": 7770, "hysa": 4520, "checking": 1450, "travel": 300, "card": 0}


def test_logging_spending_drops_checking_by_exactly_that_amount(page: Page, app_url):
    got = run(page, app_url, """
      const L = FolioLedger, t = [{ id: 'a', date: '2026-12-01', kind: 'transfer', from: 'emergency', to: 'checking', amount: 950 }];
      const before = L.balances(plan, t).checking;
      t.push({ id: 's', date: '2026-12-03', kind: 'spend', from: 'checking', to: null, amount: 50, note: 'Dinner' });
      return { before, after: L.balances(plan, t).checking, spentDec: L.spentIn(t, '2026-12'), spentNov: L.spentIn(t, '2026-11') };
    """)
    assert got == {"before": 1450, "after": 1400, "spentDec": 50, "spentNov": 0}


def test_balances_are_never_stored_so_editing_a_transaction_changes_everything_after_it(page: Page, app_url):
    got = run(page, app_url, """
      const L = FolioLedger;
      const t = [{ id: 'a', date: '2026-12-01', kind: 'income', from: null, to: 'emergency', amount: 1000 },
                 { id: 'b', date: '2026-12-01', kind: 'transfer', from: 'emergency', to: 'travel', amount: 400 }];
      const one = L.balances(plan, t);
      t[1].amount = 100;
      const two = L.balances(plan, t);
      return { hysa: [one.emergency, two.emergency], travel: [one.travel, two.travel] };
    """)
    assert got == {"hysa": [3900, 4200], "travel": [400, 100]}


def test_adjust_corrects_a_balance_and_card_stays_zero(page: Page, app_url):
    got = run(page, app_url, """
      const L = FolioLedger;
      const t = [{ id: 'a', date: '2026-12-02', kind: 'adjust', from: null, to: 'checking', amount: -37.5, note: 'Correction' },
                 { id: 'b', date: '2026-12-02', kind: 'transfer', from: 'emergency', to: 'card', amount: 1000 }];
      const b = L.balances(plan, t);
      return { checking: b.checking, hysa: b.emergency, card: b.card };
    """)
    assert got == {"checking": 462.5, "hysa": 2300, "card": 0}


def test_the_v3_migration_reproduces_every_old_balance(imported: Page):
    """An existing v3 database (paydays 'just happen' on their date) must show the same money after migrating."""
    got = imported.evaluate("""() => {
      const TODAY = '2026-12-10', E = FolioEngine, L = FolioLedger;
      const plan = JSON.parse(localStorage.getItem('folio-v4')).plan;
      const actual = { spends: [{ id: 's1', date: '2026-12-03', amount: 62.4, note: 'Groceries' }],
        moves: [{ id: 'm1', date: '2026-12-04', amount: 80, bucket: 'travel' }],
        purchases: [{ id: 'p1', date: '2026-12-05', amount: 120, bucket: 'toys', name: 'Headphones' }],
        adjust: [{ id: 'j1', date: '2026-12-06', fund: 'emergency', amount: -45 }], done: {} };
      const sim = E.simulate(plan, actual, { today: TODAY });
      const txns = L.fromV3({ plan, actual }, sim, TODAY), real = L.balances(plan, txns, TODAY);
      const old = { checking: E.checking(plan, actual, sim, TODAY), emergency: E.balanceAsOf(sim, 'emergency', TODAY, plan.emergency.start), invest: E.balanceAsOf(sim, 'invest', TODAY, plan.invest.start) };
      for (const b of plan.buckets) old[b.id] = E.balanceAsOf(sim, b.id, TODAY, b.start);
      const diff = {}; for (const k in old) if (Math.abs(old[k] - real[k]) > 0.01) diff[k] = [old[k], real[k]];
      // and let the app itself migrate it: an old folio-v3 key, no folio-v4 yet
      localStorage.setItem('folio-v3', JSON.stringify({ version: 3, plan, actual, meta: {} }));
      localStorage.removeItem('folio-v4');
      return { diff, checking: old.checking, funds: Object.keys(old).length };
    }""")
    assert got["diff"] == {}, got
    assert got["funds"] >= 6

    imported.reload()
    expect(imported.locator(".big").first).to_have_text(f"${got['checking']:,.0f}")
    assert imported.evaluate("localStorage.getItem('folio-v3') !== null"), "the old copy must be left alone"
    assert imported.evaluate("JSON.parse(localStorage.getItem('folio-v4')).ledger.txns.length") > 5


def test_a_snapshot_is_frozen_and_chains_closing_to_opening(page: Page, app_url):
    got = run(page, app_url, """
      const L = FolioLedger, E = FolioEngine;
      const t = [{ id: 'a', date: '2026-12-02', kind: 'income', from: null, to: 'emergency', amount: 1000, payday: 'p' },
                 { id: 'b', date: '2026-12-03', kind: 'transfer', from: 'emergency', to: 'checking', amount: 400, payday: 'p', key: 'checking' },
                 { id: 'c', date: '2026-12-04', kind: 'spend', from: 'checking', to: null, amount: 25, note: 'x' },
                 { id: 'd', date: '2027-01-02', kind: 'spend', from: 'checking', to: null, amount: 10, note: 'y' }];
      const sim = E.simulate(plan, L.actualView(t, {}), { today: '2027-02-03' });
      const dec = L.snapshot(plan, t, sim, '2026-12', '2027-01-05'), jan = L.snapshot(plan, t, sim, '2027-01', '2027-02-03');
      return { frozen: Object.isFrozen(dec) && Object.isFrozen(dec.txns[0]), decClosing: dec.closing.checking, janOpening: jan.opening.checking, janClosing: jan.closing.checking,
               hysa: dec.closing.emergency, spent: [dec.actual.spent, jan.actual.spent], toClose: L.monthsToClose(t, { '2026-12': dec }, '2027-03') };
    """)
    assert got == {"frozen": True, "decClosing": 875, "janOpening": 875, "janClosing": 865, "hysa": 3900,
                   "spent": [25, 10], "toClose": ["2027-01", "2027-02"]}


def test_a_forecast_with_a_what_if_differs_only_by_what_you_placed(page: Page, app_url):
    got = run(page, app_url, """
      const L = FolioLedger, E = FolioEngine;
      const sim = E.simulate(plan, L.actualView([], {}), { today: '2026-12-10' });
      const ev = [{ date: '2026-12-20', amount: 5000, alloc: { 'bucket:travel': 2000, invest: 1000, checking: 500 } }];
      const none = L.forecast(plan, [], sim, '2026-12-10', '2027-03', []);
      const f = L.forecast(plan, [], sim, '2026-12-10', '2027-03', ev);
      const d = {}; for (const k in f.scenario) { const x = Math.round((f.scenario[k] - f.base[k]) * 100) / 100; if (x) d[k] = x; }
      const later = L.forecast(plan, [], sim, '2026-12-10', '2027-03', [{ date: '2027-06-01', amount: 999, alloc: {} }]);
      return { diff: d, sameWithoutEvents: JSON.stringify(none.base) === JSON.stringify(none.scenario), eventAfterHorizonIgnored: JSON.stringify(later.base) === JSON.stringify(later.scenario) };
    """)
    assert got == {"diff": {"travel": 2000, "invest": 1000, "checking": 500, "emergency": 1500},
                   "sameWithoutEvents": True, "eventAfterHorizonIgnored": True}
