/* Folio importer — turns the budget spreadsheet (.xlsx export or a .csv of one tab) into a Folio plan.
   Works in the browser (with SheetJS loaded) and in Node for tests. */
(function (root) {
  "use strict";
  const E = root.FolioEngine || (typeof require !== "undefined" ? require("./engine.js") : null);
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const pad = n => String(n).padStart(2, "0");
  const clone = o => JSON.parse(JSON.stringify(o));

  // ---------- value parsing ----------
  function toNumber(v) {
    if (v == null || v === "") return null;
    if (typeof v === "number") return v;
    let s = String(v).trim(), pct = s.endsWith("%");
    s = s.replace(/[$,%\s]/g, "").replace(/^\((.*)\)$/, "-$1").replace(/[−–]/g, "-");
    const n = Number(s);
    if (!Number.isFinite(n)) return null;
    return pct ? n / 100 : n;
  }
  const toPct = v => { const n = toNumber(v); return n == null ? null : n > 1 ? n / 100 : n; };
  function serialToDate(n) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 864e5);
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  }
  function toDate(v) {
    if (v == null || v === "") return null;
    if (v instanceof Date) return v.getUTCFullYear() + "-" + pad(v.getUTCMonth() + 1) + "-" + pad(v.getUTCDate());
    if (typeof v === "number" && v > 20000 && v < 80000) return serialToDate(v);
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
    if (m) return m[1] + "-" + m[2] + "-" + (m[3] || "01");
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (m) return (m[3].length === 2 ? "20" + m[3] : m[3]) + "-" + pad(m[1]) + "-" + pad(m[2]);
    m = s.toLowerCase().match(/([a-z]{3})[a-z]*\.?\s+(\d{1,2},\s*)?(\d{4})/);
    if (m && MONTHS.includes(m[1])) return m[3] + "-" + pad(MONTHS.indexOf(m[1]) + 1) + "-" + pad(m[2] ? parseInt(m[2]) : 1);
    return null;
  }
  // "Paycheck — Jan 2027 onward" → "2027-01"; "(January)" + context year → next January
  function monthIn(label, afterYm) {
    const s = String(label).toLowerCase();
    let m = s.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{4})/);
    if (m) return m[2] + "-" + pad(MONTHS.indexOf(m[1]) + 1);
    m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/);
    if (m && afterYm) {
      let ym = afterYm;
      for (let i = 0; i < 12; i++) { if (Number(ym.slice(5)) === MONTHS.indexOf(m[1]) + 1) return ym; ym = E.addMonths(ym, 1); }
    }
    return null;
  }

  // ---------- grids: every source becomes rows of {v, f} cells ----------
  function gridFromSheetJS(XLSX, sheet) {
    if (!sheet || !sheet["!ref"]) return [];
    const r = XLSX.utils.decode_range(sheet["!ref"]), rows = [];
    for (let R = r.s.r; R <= r.e.r; R++) {
      const row = [];
      for (let C = 0; C <= r.e.c; C++) {
        const c = sheet[XLSX.utils.encode_cell({ r: R, c: C })];
        // A formula with no saved value comes out of SheetJS as a stub {t:"z", v:0}: that 0 is fake, so treat it as unknown.
        const noCache = !!c && !!c.f && (c.t === "z" || c.v == null);
        row.push(c ? { v: noCache ? null : c.v, f: c.f || null, noCache } : { v: null, f: null });
      }
      rows.push(row);
    }
    return rows;
  }
  function parseCSV(text) {
    const out = []; let row = [], cell = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') { if (q && text[i + 1] === '"') { cell += '"'; i++; } else q = !q; }
      else if (c === "," && !q) { row.push(cell); cell = ""; }
      else if ((c === "\n" || c === "\r") && !q) { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); out.push(row); row = []; cell = ""; }
      else cell += c;
    }
    row.push(cell); if (row.some(x => x !== "")) out.push(row);
    return out.map(r => r.map(v => ({ v: v === "" ? null : v, f: null })));
  }
  const text = c => (c && c.v != null ? String(c.v).trim() : "");
  const low = c => text(c).toLowerCase();

  // ---------- recognisers for each tab ----------
  const isInputs = g => g.slice(0, 3).some(r => low(r[0]) === "input" || low(r[0]).includes("paycheck"));
  const dateHeaderRow = g => g.findIndex(r => r.slice(1).filter(c => toDate(c.v) && (typeof c.v === "number" || /\d{4}/.test(text(c)))).length >= 3);

  function readInputs(g, plan, found) {
    const v = {};
    for (const r of g) {
      const label = low(r[0]); if (!label || label === "input") continue;
      v[label] = { raw: r[1] ? r[1].v : null, label: text(r[0]) };
    }
    const find = (...keys) => Object.keys(v).find(k => keys.every(x => k.includes(x)));
    const get = (...keys) => { const k = find(...keys); return k ? v[k].raw : null; };
    const n = (...keys) => toNumber(get(...keys));
    const p = (...keys) => toPct(get(...keys));
    const set = (obj, key, val, what) => { if (val != null) { obj[key] = val; found.add(what); } };

    // pay
    const kFirst = find("paycheck", "dec") || find("paycheck", "nov");
    const kLater = find("paycheck", "onward");
    const sched = [];
    if (kFirst && toNumber(v[kFirst].raw) != null) sched.push({ from: "2000-01-01", amount: toNumber(v[kFirst].raw) });
    if (kLater && toNumber(v[kLater].raw) != null) {
      const ym = monthIn(v[kLater].label) || plan.startMonth;
      sched.push({ from: ym + "-01", amount: toNumber(v[kLater].raw) });
    }
    if (sched.length) { plan.pay.schedule = sched; found.add("Paychecks"); }

    // bills & rent
    const fixed = n("fixed bills"), on1stTotal = n("paid on the 1st");
    const kNew = find("new rent"), kOld = find("current rent") || find("old rent");
    const newRent = kNew ? toNumber(v[kNew].raw) : null, oldRent = kOld ? toNumber(v[kOld].raw) : null;
    if (fixed != null && on1stTotal != null) {
      plan.bills.on15th = Math.max(0, fixed - on1stTotal);
      plan.bills.on1st = on1stTotal - (newRent || 0);
      found.add("Bills");
    }
    if (newRent != null) {
      const from = monthIn(v[kNew].label, plan.startMonth) || plan.startMonth;
      const rents = [];
      if (oldRent != null) {
        let to = monthIn(v[kOld].label, E.addMonths(from, -11));
        if (!to || to > from) to = from; // the old lease can't run past the month the new one starts
        rents.push({ name: "Current place", amount: oldRent, from: "2000-01", to });
      }
      rents.push({ name: "New place", amount: newRent, from, to: "" });
      plan.bills.rents = rents; found.add("Rent");
    }

    // car
    set(plan.car, "balance", n("car", "balance"), "Car loan");
    const rate = n("car", "interest"); if (rate != null) set(plan.car, "rate", rate > 1 ? rate / 100 : rate, "Car loan");
    set(plan.car, "payment", n("car payment"), "Car loan");

    // bonus
    set(plan.bonus, "base", n("bonus", "100%"), "Bonus");
    set(plan.bonus, "attainment", p("expected attainment"), "Bonus");
    set(plan.bonus, "netPct", p("bonus", "take-home"), "Bonus");
    const si = p("bonus", "investing"), se = p("bonus", "emergency"), sf = p("bonus", "future");
    if (si != null || se != null || sf != null) plan.bonus.split = { invest: si || 0, emergency: se || 0, future: sf || 0 };

    // emergency
    set(plan.emergency, "goal", n("emergency fund goal"), "Emergency fund");
    set(plan.emergency, "before", n("emergency monthly", "until"), "Emergency fund");
    set(plan.emergency, "stepDown", n("step-down point"), "Emergency fund");
    set(plan.emergency, "after", n("emergency monthly", "after"), "Emergency fund");
    set(plan.emergency, "redirectToFuture", p("redirected"), "Emergency fund");

    // buckets
    const fut = plan.buckets.find(b => b.id === "future"); if (fut) set(fut, "goal", n("future fund goal"), "Future fund goal");
    const toys = plan.buckets.find(b => b.id === "toys"); if (toys) set(toys, "cap", n("toys", "cap"), "Toys cap");

    // spending
    set(plan.checking, "expectedUse", p("share of spending"), "Spending");

    // registration (used only if no withdrawals tab is imported)
    const kReg = find("registration");
    if (kReg && toNumber(v[kReg].raw)) {
      const ym = monthIn(v[kReg].label, plan.startMonth) || plan.startMonth;
      plan._registration = { id: "reg", date: ym + "-05", bucket: "mustpay", amount: toNumber(v[kReg].raw), name: "Car registration" };
    }
  }

  function headerMonths(g, hr) {
    return g[hr].map((c, i) => (i === 0 ? null : toDate(c.v))).map(d => (d ? d.slice(0, 7) : null));
  }

  function readMonthlyPlan(g, plan, found) {
    const hr = dateHeaderRow(g); if (hr < 0) return;
    const cols = headerMonths(g, hr), months = cols.filter(Boolean);
    if (months.length) { plan.startMonth = months[0]; plan.months = months.length; found.add("Months " + months[0] + " → " + months[months.length - 1]); }
    const hasFormulas = g.some(r => r.some(c => c.f));
    const rowFor = (...keys) => g.slice(hr + 1).find(r => keys.some(k => low(r[0]).includes(k)));
    const valsOf = (row, id) => {
      const vals = {};
      cols.forEach((ym, i) => {
        const c = row && row[i]; if (!ym || !c || (c.v == null && !c.f)) return;
        let b = null;
        if (!c.f) b = toNumber(c.v);
        else if (id === "toys") { const m = String(c.f).match(/MIN\(\s*(-?\d+(?:\.\d+)?)/i); b = m ? Number(m[1]) : null; }
        else { const m = String(c.f).match(/^=?\s*(-?\d+(?:\.\d+)?)\s*\+/); b = m ? Number(m[1]) : toNumber(c.v); } // "=400+redirect+overflow"; otherwise the saved value
        if (b != null) vals[ym] = b;
      });
      return vals;
    };
    const setMonthly = (target, vals) => {
      const keys = Object.keys(vals).sort(); if (!keys.length) return false;
      const last = vals[keys[keys.length - 1]];
      target.monthly = last; target.overrides = {};
      for (const k of keys) if (vals[k] !== last) target.overrides[k] = vals[k];
      return true;
    };

    // emergency: typed (non-formula) months become fixed amounts; the rest follow the step-down rule
    const er = rowFor("emergency"), ev = er ? valsOf(er, "emergency") : {};
    if (er) {
      const ov = {};
      if (hasFormulas) cols.forEach((ym, i) => { if (ym && er[i] && er[i].v != null && !er[i].f) ov[ym] = toNumber(er[i].v); });
      else for (const ym of months) { if (ev[ym] == null || ev[ym] === plan.emergency.before) break; ov[ym] = ev[ym]; }
      plan.emergency.overrides = ov; found.add("Emergency amounts by month");
    }
    // in a CSV the Future/Toys values already include redirects/overflow: only trust months before those kick in
    let cutoff = null;
    if (!hasFormulas) for (const ym of months) { if (ev[ym] != null && !(ym in plan.emergency.overrides) && ev[ym] < plan.emergency.before) { cutoff = ym; break; } }
    const map = [["travel", ["travel"]], ["toys", ["toys"]], ["future", ["future fund"]], ["mustpay", ["must-pay", "must pay"]]];
    let toysCut = null;
    for (const [id, keys] of map) {
      const b = plan.buckets.find(x => x.id === id), row = rowFor(...keys); if (!b || !row) continue;
      let vals = valsOf(row, id);
      if (!hasFormulas && (id === "future" || id === "toys")) {
        if (id === "toys") { let prev = null; for (const ym of months) { if (prev != null && vals[ym] < prev) { toysCut = ym; break; } prev = vals[ym]; } }
        const cut = [cutoff, toysCut].filter(Boolean).sort()[0];
        if (cut) vals = Object.fromEntries(Object.entries(vals).filter(([k]) => k < cut));
      }
      if (setMonthly(b, vals)) found.add(b.name + " by month");
    }
    const inv = rowFor("investing");
    if (inv) {
      // investing in the sheet is formula-driven (freed car payment + step-down); keep only typed amounts
      const ov = {};
      if (hasFormulas) cols.forEach((ym, i) => { if (ym && inv[i] && inv[i].v != null && !inv[i].f && toNumber(inv[i].v)) ov[ym] = toNumber(inv[i].v); });
      plan.invest.overrides = ov;
    }
  }

  function readBonuses(g, plan, found) {
    const hr = g.findIndex(r => low(r[0]).includes("payout date")); if (hr < 0) return;
    const out = [];
    for (const r of g.slice(hr + 1)) {
      const d = toDate(r[0] && r[0].v); if (!d) break;
      const att = r[2] && r[2].v != null && !r[2].f ? toPct(r[2].v) : null;
      out.push({ id: "b" + d.replace(/-/g, ""), date: d, label: text(r[1]).replace(/\s+/g, " "), attainment: att, actualNet: null });
    }
    if (out.length) { plan.bonus.payouts = out; found.add(out.length + " bonus payouts"); }
  }

  function readWithdrawals(g, plan, found) {
    const hr = g.findIndex(r => low(r[0]) === "withdrawal"); if (hr < 0) return false;
    const cols = headerMonths(g, hr), out = [];
    for (const r of g.slice(hr + 1)) {
      const l = low(r[0]); if (!l) break;
      const id = l.includes("travel") ? "travel" : l.includes("toys") ? "toys" : l.includes("must") ? "mustpay" : null;
      if (!id) continue;
      cols.forEach((ym, i) => {
        const a = r[i] && toNumber(r[i].v);
        if (ym && a) {
          const name = id === "travel" ? (Number(ym.slice(5)) >= 11 ? "Holiday travel" : "Summer trip") : id === "mustpay" ? (r[i].f && /registration|B\$?7/i.test(r[i].f) ? "Car registration" : "Planned expense") : "Planned purchase";
          out.push({ id: "w" + id + ym.replace("-", ""), date: ym + (id === "mustpay" ? "-05" : "-15"), bucket: id, amount: a, name });
        }
      });
    }
    plan.withdrawals = out; found.add(out.length + " planned withdrawals");
    return true;
  }

  function readChecking(g, plan, found) {
    const r = g.find(r => low(r[0]).includes("checking balance today"));
    if (r && toNumber(r[1] && r[1].v) != null) {
      plan.checking.start = toNumber(r[1].v);
      plan.checking.asOf = E.dayStr(E.addMonths(plan.startMonth, -1), 31);
      found.add("Checking balance");
    }
  }

  /** grids: [{name, grid}] → {plan, found:[...]} */
  function buildPlan(grids, basePlan) {
    const plan = clone(basePlan), found = new Set();
    const byName = n => grids.find(x => x.name.toLowerCase().includes(n));
    const all = grids.map(x => x.grid);
    // month range first, so month-relative labels resolve
    const mp = byName("monthly plan") || grids.find(x => dateHeaderRow(x.grid) >= 0 && x.grid.some(r => low(r[0]).includes("travel") && !low(r[0]).includes("withdraw")));
    if (mp) { const hr = dateHeaderRow(mp.grid); const ms = headerMonths(mp.grid, hr).filter(Boolean); if (ms.length) plan.startMonth = ms[0]; }
    const inp = byName("inputs") || grids.find(x => isInputs(x.grid));
    if (inp) readInputs(inp.grid, plan, found);
    if (mp) readMonthlyPlan(mp.grid, plan, found);
    const bc = byName("bonus") || grids.find(x => x.grid.some(r => low(r[0]).includes("payout date")));
    if (bc) readBonuses(bc.grid, plan, found);
    const fb = byName("fund balances") || grids.find(x => x.grid.some(r => low(r[0]) === "withdrawal"));
    const gotW = fb ? readWithdrawals(fb.grid, plan, found) : false;
    if (!gotW && plan._registration) { plan.withdrawals = (plan.withdrawals || []).filter(w => w.id !== "reg").concat(plan._registration); found.add("Car registration"); }
    delete plan._registration;
    // account names from the Transfers tab headers ("→ Pay Cap One card (bills)", "Stays in Amex (emergency)"…)
    const tr = byName("transfers");
    if (tr) {
      const hdr = tr.grid.find(r => r.some(c => /^stays in/i.test(text(c))) && r.some(c => /^→/.test(text(c))));
      if (hdr) {
        const clean = s => s.replace(/^→\s*/, "").replace(/\s*\(.*?\)\s*/g, " ").trim();
        for (const c of hdr) {
          const h = text(c), l = h.toLowerCase();
          // only real column headers: short, and starting with "→" or "Stays in" — not a note sentence that mentions them
          if (h.length > 60 || /[.!?]\s/.test(h)) continue;
          if (/^stays in/.test(l)) { const n = clean(h.replace(/^stays in/i, "")).replace(/\s*\/.*$/, "").trim(); if (n) plan.accounts.emergency = /hysa|savings/i.test(n) ? n : n + " HYSA"; }
          else if (!/^→/.test(h)) continue;
          else if (/card/.test(l)) plan.accounts.card = clean(h.replace(/^→\s*pay\s*/i, ""));
          else if (/checking/.test(l)) plan.accounts.checking = clean(h);
          else if (/hysa|buckets/.test(l)) plan.accounts.buckets = clean(h).replace(/\s*buckets$/i, "");
        }
        found.add("Account names");
      }
    }
    const sa = byName("spending") || grids.find(x => x.grid.some(r => low(r[0]).includes("checking balance today")));
    if (sa) readChecking(sa.grid, plan, found);
    void all;
    // formulas the file saved without a value can't be read: say so instead of quietly importing zeros
    const unsaved = all.reduce((n, g) => n + g.reduce((m, r) => m + r.filter(c => c.noCache).length, 0), 0);
    const warnings = unsaved ? [unsaved + " formula cell" + (unsaved === 1 ? " has" : "s have") + " no saved value, so " + (unsaved === 1 ? "it was" : "they were") + " skipped. Open the file in Excel or Google Sheets, save it, and import it again."] : [];
    return { plan, found: [...found], warnings };
  }

  function fromWorkbook(XLSX, wb, basePlan) {
    const grids = wb.SheetNames.map(name => ({ name, grid: gridFromSheetJS(XLSX, wb.Sheets[name]) }));
    return buildPlan(grids, basePlan);
  }
  function fromCSV(textContent, fileName, basePlan) {
    return buildPlan([{ name: fileName || "csv", grid: parseCSV(textContent) }], basePlan);
  }

  function blankPlan(startMonth) {
    const sm = startMonth || E.todayStr().slice(0, 7);
    return {
      version: 3, startMonth: sm, months: 13,
      accounts: { emergency: "High-yield savings (emergency)", checking: "Checking (spending)", buckets: "Savings buckets", card: "Credit card (bills)", invest: "Brokerage / IRA" },
      pay: { schedule: [{ from: E.addMonths(sm, -1) + "-01", amount: 0 }] },
      bills: { on1st: 0, on15th: 0, rents: [] },
      car: { balance: 0, rate: 0, payment: 0 },
      bonus: { base: 0, attainment: 1, netPct: 0.6, split: { emergency: 0.5, future: 0.25, invest: 0.25 }, payouts: [] },
      emergency: { goal: 0, stepDown: 0, before: 0, after: 0, redirectToFuture: 0.5, redirectBucket: "future", overrides: {}, start: 0 },
      invest: { monthly: 0, overrides: {}, start: 0 },
      buckets: [
        { id: "travel", name: "Travel", monthly: 0, overrides: {}, start: 0 },
        { id: "future", name: "Future fund", monthly: 0, overrides: {}, goal: 0, start: 0 },
        { id: "toys", name: "Toys & big purchases", monthly: 0, overrides: {}, cap: 0, overflowTo: "future", start: 0 },
        { id: "mustpay", name: "Must-pay", monthly: 0, overrides: {}, start: 0 }
      ],
      withdrawals: [],
      checking: { start: 0, asOf: E.addMonths(sm, -1) + "-28", expectedUse: 0.85 }
    };
  }

  const api = { fromWorkbook, fromCSV, buildPlan, parseCSV, toDate, toNumber, blankPlan };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FolioImporter = api;
})(this);
