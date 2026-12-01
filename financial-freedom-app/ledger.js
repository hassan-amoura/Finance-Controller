/* Folio ledger — real money. Pure functions, no DOM. Works in the browser and in Node (for tests).

   Everything here is either typed (opening balances in the plan, transactions) or calculated from what was typed:
   an account's balance is never stored, it is  opening + money in − money out.

   A transaction is { id, date, kind, from, to, amount, note, payday, key }:
     income   → money lands in the HYSA        (from: null, to: "emergency")
     transfer → money moves between accounts   (HYSA → card, checking, a bucket, investing; or checking → bucket)
     spend    → money leaves for good          (from: an account, to: null)
     adjust   → "my real balance is different" (to: account, amount: signed difference)
   The HYSA (the account paychecks land in) is the emergency fund, so its id is "emergency".
   "card" and "car" are pass-throughs: money paid to them leaves the books and their balance stays 0. */
(function (root) {
  "use strict";
  const E = root.FolioEngine || (typeof require !== "undefined" ? require("./engine.js") : null);
  const num = E.num;
  const r2 = v => Math.round(v * 100) / 100;
  const PASS_THROUGH = ["card", "car"];

  // ---------- accounts ----------
  function accounts(plan) {
    const a = plan.accounts || {};
    return [
      { id: "emergency", kind: "hysa", name: a.emergency, opening: num(plan.emergency && plan.emergency.start) },
      { id: "checking", kind: "checking", name: a.checking, opening: num(plan.checking && plan.checking.start) },
      { id: "card", kind: "card", name: a.card, opening: 0 },
      ...(plan.buckets || []).map(b => ({ id: b.id, kind: "bucket", name: b.name, opening: num(b.start) })),
      { id: "invest", kind: "invest", name: a.invest, opening: num(plan.invest && plan.invest.start) }
    ];
  }
  const firstPayday = plan => E.dayStr(E.addMonths(plan.startMonth, -1), 31);
  /** The date an account's typed opening balance is "as of". */
  const openDate = (plan, id) => (id === "checking" ? (plan.checking && plan.checking.asOf) || firstPayday(plan) : firstPayday(plan));
  const counts = (plan, id, date) => {
    const o = openDate(plan, id);
    return id === "checking" && plan.checking && plan.checking.after ? date > o : date >= o;
  };

  /** Real balance of every account: opening + in − out, for transactions up to asOf (default: all). */
  function balances(plan, txns, asOf) {
    const out = {};
    for (const a of accounts(plan)) out[a.id] = a.kind === "card" ? 0 : a.opening;
    for (const t of txns || []) {
      if (asOf && t.date > asOf) continue;
      const amt = num(t.amount);
      if (t.from && t.from in out && !PASS_THROUGH.includes(t.from) && counts(plan, t.from, t.date)) out[t.from] -= amt;
      if (t.to && t.to in out && !PASS_THROUGH.includes(t.to) && counts(plan, t.to, t.date)) out[t.to] += amt;
    }
    for (const k in out) out[k] = r2(out[k]);
    return out;
  }

  // ---------- views of the ledger ----------
  const inMonth = (txns, ym) => (txns || []).filter(t => E.ymOf(t.date) === ym);
  /** Money spent out of checking in a calendar month. */
  const spentIn = (txns, ym) => r2(inMonth(txns, ym).filter(t => t.kind === "spend" && t.from === "checking").reduce((s, t) => s + num(t.amount), 0));
  /** The part of the ledger the plan engine needs, in the shape it already understands. */
  function actualView(txns, done) {
    const a = { spends: [], moves: [], purchases: [], adjust: [], done: done || {} };
    for (const t of txns || []) {
      if (t.kind === "spend" && t.from === "checking") a.spends.push({ id: t.id, date: t.date, amount: t.amount, note: t.note });
      else if (t.kind === "transfer" && t.from === "checking") a.moves.push({ id: t.id, date: t.date, amount: t.amount, bucket: t.to });
      else if (t.kind === "spend") a.purchases.push({ id: t.id, date: t.date, amount: t.amount, bucket: t.from, name: t.note });
    }
    return a;
  }

  // ---------- paydays ----------
  /** The transfers a payday sends out of the HYSA, from the plan's numbers: [{ key, to, amount }]. What's left stays in the HYSA. */
  function paydayLines(p) {
    const t = p.t, out = [];
    const add = (key, to, amount) => { if (num(amount) > 0) out.push({ key, to, amount: r2(num(amount)) }); };
    if (p.kind === "pay") {
      add("card", "card", t.card); add("checking", "checking", t.checking);
      for (const id in t.buckets || {}) add("bucket:" + id, id, t.buckets[id]);
      add("invest", "invest", t.invest);
    } else if (p.kind === "bonus") {
      add("car", "car", t.car); if (t.futureId) add("bucket:" + t.futureId, t.futureId, t.future); add("invest", "invest", t.invest);
    } else if (p.kind === "extra") {
      for (const key in t.alloc || {}) add(key, key.startsWith("bucket:") ? key.slice(7) : key, t.alloc[key]);
    }
    return out;
  }
  const incomeOf = (txns, pid) => (txns || []).find(t => t.kind === "income" && t.payday === pid) || null;
  const sentOf = (txns, pid) => { const m = {}; for (const t of txns || []) if (t.kind === "transfer" && t.payday === pid) m[t.key] = t; return m; };

  // ---------- migration from the old (v3) model, where paydays "just happened" on their date ----------
  /** v3 db + its simulation → ledger transactions that reproduce the same balances as of `today`. */
  function fromV3(db, sim, today) {
    const plan = db.plan, a = db.actual || {}, out = [];
    const first = firstPayday(plan);
    for (const s of a.spends || []) out.push({ id: "v3-spend-" + s.id, date: s.date, kind: "spend", from: "checking", to: null, amount: num(s.amount), note: s.note || "" });
    for (const m of a.moves || []) out.push({ id: "v3-move-" + m.id, date: m.date, kind: "transfer", from: "checking", to: m.bucket, amount: num(m.amount), note: "" });
    for (const w of a.purchases || []) out.push({ id: "v3-buy-" + w.id, date: w.date, kind: "spend", from: w.bucket, to: null, amount: num(w.amount), note: w.name || "" });
    for (const j of a.adjust || []) out.push({ id: "v3-adj-" + j.id, date: j.date, kind: "adjust", from: null, to: j.fund, amount: num(j.amount), note: "Balance correction" });
    for (const w of plan.withdrawals || []) if (w.date <= today && w.date >= first) out.push({ id: "v3-plan-" + w.id, date: w.date, kind: "spend", from: w.bucket, to: null, amount: num(w.amount), note: w.name || "" });
    for (const p of sim.paydays) {
      if (p.date > today || p.date < first || (p.kind !== "pay" && p.kind !== "bonus")) continue;
      out.push({ id: "v3-in-" + p.id, date: p.date, kind: "income", from: null, to: "emergency", amount: num(p.amount), note: p.label, payday: p.id });
      for (const l of paydayLines(p)) {
        if (l.key === "checking" && !counts(plan, "checking", p.date)) continue;
        out.push({ id: "v3-out-" + p.id + "-" + l.key, date: p.date, kind: "transfer", from: "emergency", to: l.to, amount: l.amount, note: "", payday: p.id, key: l.key });
      }
    }
    return out.filter(t => t.amount !== 0);
  }

  // ---------- projections ----------
  /** Where every account would stand at the end of horizonYm: real balances today + the plan still to come (+ a what-if).
   *  Pure: nothing is stored or changed. events: [{ date, amount, alloc: { checking|invest|bucket:id: amount } }]; the rest stays in the HYSA. */
  function forecast(plan, txns, sim, today, horizonYm, events) {
    const end = E.monthEnd(horizonYm), now = balances(plan, txns, today), out = { ...now };
    const move = (from, to, amt) => {
      if (from && from in out && !PASS_THROUGH.includes(from)) out[from] -= amt;
      if (to && to in out && !PASS_THROUGH.includes(to)) out[to] += amt;
    };
    for (const p of sim.paydays) { // paydays not yet received, and transfers not yet sent
      if (p.date > end) continue;
      const sent = sentOf(txns, p.id);
      if (!incomeOf(txns, p.id)) move(null, "emergency", num(p.amount));
      for (const l of paydayLines(p)) if (!sent[l.key]) move("emergency", l.to, l.amount);
    }
    for (const w of plan.withdrawals || []) if (w.date > today && w.date <= end) move(w.bucket, null, num(w.amount));
    const use = num(plan.checking && plan.checking.expectedUse), thisYm = E.ymOf(today);
    for (const r of sim.rows) if (r.ym >= thisYm && r.ym <= horizonYm) { const planned = num(r.spending) * use; move("checking", null, r.ym === thisYm ? Math.max(0, planned - spentIn(txns, r.ym)) : planned); }
    const base = { ...out };
    for (const ev of events || []) { // the what-if
      if (!ev.date || ev.date > end) continue;
      move(null, "emergency", num(ev.amount));
      for (const key in ev.alloc || {}) { const a = num(ev.alloc[key]); if (a > 0) move("emergency", key.startsWith("bucket:") ? key.slice(7) : key, a); }
    }
    const round = o => { const x = {}; for (const k in o) x[k] = r2(o[k]); return x; };
    return { now, base: round(base), scenario: round(out) };
  }

  // ---------- months & snapshots ----------
  const deepFreeze = o => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deepFreeze); } return o; };
  /** Finished calendar months (before today's) that have data but no snapshot yet, oldest first. */
  function monthsToClose(txns, snapshots, todayYm) {
    if (!txns || !txns.length) return [];
    const first = txns.map(t => E.ymOf(t.date)).sort()[0], out = [];
    for (let ym = first; ym < todayYm; ym = E.addMonths(ym, 1)) if (!(snapshots || {})[ym]) out.push(ym);
    return out;
  }
  /** A finished month, frozen: where every account stood (and what the budget said), as it was. It never changes afterwards. */
  function snapshot(plan, txns, sim, ym, closedOn) {
    const end = E.monthEnd(ym), prevEnd = E.monthEnd(E.addMonths(ym, -1));
    const row = sim.rows.find(r => r.ym === ym), mine = inMonth(txns, ym);
    const funds = accounts(plan).filter(a => a.kind !== "card" && a.kind !== "checking");
    const planEnd = {};
    for (const a of funds) planEnd[a.id] = r2(E.balanceAsOf(sim, a.id, end, a.opening));
    const sum = f => r2(mine.filter(f).reduce((t, x) => t + num(x.amount), 0));
    return deepFreeze(JSON.parse(JSON.stringify({
      ym, closedOn,
      accounts: accounts(plan).filter(a => a.kind !== "card").map(a => ({ id: a.id, kind: a.kind, name: a.name })),
      opening: balances(plan, txns, prevEnd), closing: balances(plan, txns, end),
      plan: { spending: row ? r2(row.spending) : null, end: planEnd },
      actual: { spent: spentIn(txns, ym), income: sum(t => t.kind === "income"), sent: sum(t => t.kind === "transfer" && t.from === "emergency"), moved: sum(t => t.kind === "transfer" && t.from === "checking") },
      paydays: sim.paydays.filter(p => E.ymOf(p.date) === ym).map(p => { const i = incomeOf(txns, p.id); return { id: p.id, date: p.date, label: p.label, planned: r2(p.amount), received: i ? r2(num(i.amount)) : null }; }),
      txns: mine
    })));
  }

  const api = { forecast, deepFreeze, monthsToClose, snapshot, accounts, openDate, balances, inMonth, spentIn, actualView, paydayLines, incomeOf, sentOf, fromV3, PASS_THROUGH, r2 };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FolioLedger = api;
})(this);
