/* Folio engine — pure planning math, no DOM. Works in the browser and in Node (for tests). */
(function (root) {
  "use strict";

  // ---------- date helpers (strings only, no time zones) ----------
  const pad = n => String(n).padStart(2, "0");
  const ymOf = d => d.slice(0, 7);
  const addMonths = (ym, n) => {
    let [y, m] = ym.split("-").map(Number);
    const t = y * 12 + (m - 1) + n;
    return Math.floor(t / 12) + "-" + pad((t % 12) + 1);
  };
  const lastDay = ym => {
    const [y, m] = ym.split("-").map(Number);
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  };
  const dayStr = (ym, d) => ym + "-" + pad(Math.min(d, lastDay(ym)));
  const monthEnd = ym => dayStr(ym, 31);
  const todayStr = () => {
    const d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  };
  // A "budget month" runs from the last day of the previous month (payday) to the day before the last day of this month.
  const budgetMonthOf = date => {
    const ym = ymOf(date);
    return Number(date.slice(8, 10)) >= lastDay(ym) ? addMonths(ym, 1) : ym;
  };
  const monthLabel = (ym, long) => {
    const [y, m] = ym.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: long ? "long" : "short", year: "numeric", timeZone: "UTC" });
  };
  const dateLabel = d => {
    const [y, m, day] = d.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
  };

  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const has = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k) && o[k] !== null && o[k] !== "";

  // ---------- plan helpers ----------
  const payOn = (plan, date) => {
    const list = (plan.pay.schedule || []).slice().sort((a, b) => a.from.localeCompare(b.from));
    let amt = 0;
    for (const p of list) if (p.from <= date) amt = num(p.amount);
    return amt;
  };
  const rentFor = (plan, ym) =>
    (plan.bills.rents || []).filter(r => r.from <= ym && (!r.to || ym <= r.to)).reduce((s, r) => s + num(r.amount), 0);
  const monthAmount = (item, ym) => (has(item.overrides, ym) ? num(item.overrides[ym]) : num(item.monthly));

  function bonusNet(plan, p) {
    if (has(p, "actualNet")) return num(p.actualNet);
    const att = has(p, "attainment") ? num(p.attainment) : num(plan.bonus.attainment);
    return num(plan.bonus.base) * att * num(plan.bonus.netPct);
  }

  /**
   * Simulate the plan month by month.
   * actual = { moves:[{date,amount,bucket}], purchases:[{date,amount,bucket,name}] }
   */
  function simulate(plan, actual, opts) {
    actual = actual || {};
    const months = [];
    for (let i = 0; i < Math.max(1, Math.min(60, num(plan.months) || 13)); i++) months.push(addMonths(plan.startMonth, i));

    const buckets = plan.buckets || [];
    const bal = { emergency: 0, invest: 0 };
    buckets.forEach(b => (bal[b.id] = num(b.start)));
    bal.emergency = num(plan.emergency.start);
    bal.invest = num(plan.invest.start);

    let car = num(plan.car.balance), carPaidOn = car <= 0 ? plan.startMonth + "-01" : null;
    const rate = num(plan.car.rate) / 12, payment = num(plan.car.payment);

    const withdrawals = [
      ...(plan.withdrawals || []).map(w => ({ ...w, planned: true })),
      ...(actual.purchases || []).map(w => ({ ...w, planned: false }))
    ];
    const moves = actual.moves || [];
    const rows = [], events = [], paydays = [];
    const redirectTo = plan.emergency.redirectBucket || "future";
    const today = opts && opts.today || todayStr(), done = actual.done || {};
    const order = (plan.overspendOrder && plan.overspendOrder.length ? plan.overspendOrder : ["toys", "travel", "emergency", "future", "invest"]).slice();
    if (!order.includes("emergency")) order.push("emergency");
    const spendTotals = {};
    for (const sp of actual.spends || []) { const m = ymOf(sp.date); spendTotals[m] = (spendTotals[m] || 0) + num(sp.amount); }
    let carry = 0;

    for (const ym of months) {
      const prev = addMonths(ym, -1);
      const dateA = dayStr(prev, 31), dateB = dayStr(ym, 15);
      const payA = payOn(plan, dateA), payB = payOn(plan, dateB);

      // car: regular payment on the 1st
      let freed = 0, carInterest = 0;
      if (car > 0) {
        carInterest = car * rate;
        car = Math.max(0, car + carInterest - payment);
        if (car < 0.005) { car = 0; carPaidOn = ym + "-01"; }
      } else freed = payment;

      const rent = rentFor(plan, ym);
      const bo1 = plan.bills.on1stOverrides || {}, bo15 = plan.bills.on15thOverrides || {};
      const on1st = (has(bo1, ym) ? num(bo1[ym]) : num(plan.bills.on1st)) + rent - freed;
      const on15 = has(bo15, ym) ? num(bo15[ym]) : num(plan.bills.on15th);
      const avail = payA + payB - on1st - on15; // freed car payment stays inside avail and goes to investing

      // emergency fund: override, or step-down rule based on last month's balance
      const eo = plan.emergency.overrides || {}, so = plan.spendingOverrides || {};
      const spendFixed = has(so, ym);
      let e = has(eo, ym) ? num(eo[ym])
        : bal.emergency >= num(plan.emergency.goal) ? 0
        : bal.emergency >= num(plan.emergency.stepDown) ? num(plan.emergency.after)
        : num(plan.emergency.before);
      const redirect = has(eo, ym) || spendFixed ? 0 : Math.max(0, num(plan.emergency.before) - e);
      const rf = num(plan.emergency.redirectToFuture);

      // buckets (caps overflow into another bucket)
      const contrib = {};
      buckets.forEach(b => (contrib[b.id] = 0));
      for (const b of buckets) {
        let c = monthAmount(b, ym);
        if (b.cap != null && b.cap !== "" && num(b.cap) > 0) {
          const room = Math.max(0, num(b.cap) - bal[b.id]);
          const kept = Math.min(c, room), over = c - kept;
          c = kept;
          const to = b.overflowTo && contrib.hasOwnProperty(b.overflowTo) ? b.overflowTo : null;
          if (over > 0 && to) contrib[to] += over;
        }
        contrib[b.id] += c;
      }
      if (contrib.hasOwnProperty(redirectTo)) contrib[redirectTo] += redirect * rf;
      const investBase = monthAmount(plan.invest, ym);
      const investA = freed;
      let investB = investBase + redirect * (1 - rf);
      let bucketsTotal = Object.values(contrib).reduce((s, v) => s + v, 0);
      let spending;
      if (spendFixed) { spending = num(so[ym]); e = avail - bucketsTotal - investA - investB - spending; } // the emergency fund absorbs the difference
      else spending = avail - e - bucketsTotal - investA - investB;
      const planned = { emergency: e, contrib: { ...contrib }, invest: investA + investB };

      // overspending: the extra comes out of savings on the next 15th paycheck that hasn't happened yet,
      // and that money tops checking back up
      const spent = spendTotals[ym] || 0, over = Math.max(0, spent - spending);
      let catchUp = carry + over; carry = 0;
      const cuts = {};
      const pastB = dateB < today || !!done["pay-" + dateB];
      if (catchUp > 0 && pastB) { carry = catchUp; catchUp = 0; }
      if (catchUp > 0) {
        let need = catchUp, eLeft = Math.max(0, e);
        for (const id of order) {
          if (need <= 0) break;
          const room = id === "emergency" ? eLeft : id === "invest" ? investB : contrib[id] || 0;
          const take = Math.min(need, Math.max(0, room));
          if (take <= 0) continue;
          if (id === "emergency") eLeft -= take; else if (id === "invest") investB -= take; else contrib[id] -= take;
          cuts[id] = take; need -= take;
        }
        if (need > 0) cuts.emergency = (cuts.emergency || 0) + need; // nothing left to trim: it comes out of the emergency account
        bucketsTotal = Object.values(contrib).reduce((s, v) => s + v, 0);
      }
      const splitA = plan.spendingSplitA || {};
      const half = has(splitA, ym) ? Math.min(num(splitA[ym]), spending) : Math.round(spending / 2);
      const investM = investA + investB;

      const tA = { card: on1st, checking: half, buckets: {}, bucketsTotal: 0, invest: investA };
      tA.amex = payA - tA.card - tA.checking - tA.invest;
      const tB = { card: on15, checking: spending - half + catchUp, topUp: catchUp, cuts, buckets: { ...contrib }, bucketsTotal, invest: investB };
      tB.amex = payB - tB.card - tB.checking - tB.bucketsTotal - tB.invest;
      e = tA.amex + tB.amex;

      paydays.push({ id: "pay-" + dateA, date: dateA, kind: "pay", label: "End-of-month paycheck", ym, amount: payA, t: tA });
      paydays.push({ id: "pay-" + dateB, date: dateB, kind: "pay", label: "15th paycheck", ym, amount: payB, t: tB });

      bal.emergency += tA.amex + tB.amex;
      events.push({ date: dateA, fund: "emergency", amount: tA.amex }, { date: dateB, fund: "emergency", amount: tB.amex });
      for (const id in contrib) { bal[id] += contrib[id]; events.push({ date: dateB, fund: id, amount: contrib[id] }); }
      bal.invest += investM;
      if (investA) events.push({ date: dateA, fund: "invest", amount: investA });
      if (investB) events.push({ date: dateB, fund: "invest", amount: investB });

      // bonuses paid this calendar month
      const bonuses = [];
      for (const p of (plan.bonus.payouts || []).filter(p => ymOf(p.date) === ym)) {
        const net = bonusNet(plan, p);
        const toCar = Math.min(net, car);
        car -= toCar;
        if (toCar > 0 && car < 0.005) { car = 0; carPaidOn = p.date; }
        const rest = net - toCar, sp = plan.bonus.split || {};
        const be = rest * num(sp.emergency), bf = rest * num(sp.future), bi = rest * num(sp.invest);
        bal.emergency += be; bal.invest += bi;
        const fut = contrib.hasOwnProperty(redirectTo) ? redirectTo : null;
        if (fut) bal[fut] += bf;
        bonuses.push({ ...p, net, toCar, rest, toEmergency: be, toFuture: bf, toInvest: bi, carAfter: car });
        events.push({ date: p.date, fund: "emergency", amount: be }, { date: p.date, fund: "invest", amount: bi });
        if (fut) events.push({ date: p.date, fund: fut, amount: bf });
        paydays.push({ id: "bonus-" + p.id, date: p.date, kind: "bonus", label: (p.label || "Bonus") + " bonus", ym, amount: net,
          t: { car: toCar, emergency: be, future: bf, invest: bi, futureId: fut } });
      }

      // extra expected money (an applied scenario): lands in the HYSA, part of it goes where it was told to
      for (const x of (plan.extras || []).filter(x => ymOf(x.date) === ym)) {
        const alloc = x.alloc || {}; let used = 0;
        for (const key in alloc) {
          const amt = num(alloc[key]); if (amt <= 0) continue;
          const id = key === "invest" ? "invest" : key.startsWith("bucket:") ? key.slice(7) : null; // "checking" is real money only: the plan doesn't track it as a fund
          used += amt;
          if (id && bal.hasOwnProperty(id)) { bal[id] += amt; events.push({ date: x.date, fund: id, amount: amt }); }
        }
        const rest = num(x.amount) - used;
        bal.emergency += rest; events.push({ date: x.date, fund: "emergency", amount: rest });
        paydays.push({ id: "extra-" + x.id, date: x.date, kind: "extra", label: x.label || "Extra money", ym, amount: num(x.amount), t: { alloc: { ...alloc }, emergency: rest } });
      }

      // money moved from checking into a bucket (actual)
      for (const mv of moves.filter(m => ymOf(m.date) === ym)) {
        if (bal.hasOwnProperty(mv.bucket)) { bal[mv.bucket] += num(mv.amount); events.push({ date: mv.date, fund: mv.bucket, amount: num(mv.amount) }); }
      }
      // corrections to a fund's real balance
      for (const ad of (actual.adjust || []).filter(a => ymOf(a.date) === ym)) {
        if (bal.hasOwnProperty(ad.fund)) { bal[ad.fund] += num(ad.amount); events.push({ date: ad.date, fund: ad.fund, amount: num(ad.amount) }); }
      }
      // withdrawals / purchases from funds
      const wd = withdrawals.filter(w => ymOf(w.date) === ym);
      for (const w of wd) {
        if (bal.hasOwnProperty(w.bucket)) { bal[w.bucket] -= num(w.amount); events.push({ date: w.date, fund: w.bucket, amount: -num(w.amount) }); }
      }

      rows.push({
        ym, dateA, dateB, payA, payB, income: payA + payB, rent, on1st, on15, bills: on1st + on15, freed, carInterest,
        avail, emergency: e, redirect, contrib, invest: investM, spending, spent, over, catchUp, cuts, carryOut: carry, planned, spendFixed, bonuses, withdrawals: wd,
        end: { ...bal }, car
      });
    }
    paydays.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === "pay" ? -1 : 1));
    return { months, rows, events, paydays, end: { ...bal }, car, carPaidOn };
  }

  const balanceAsOf = (sim, fund, date, start) =>
    (start || 0) + sim.events.filter(e => e.fund === fund && e.date <= date).reduce((s, e) => s + e.amount, 0);

  function checking(plan, actual, sim, date) {
    const c = plan.checking || {};
    const asOf = c.asOf || plan.startMonth + "-01";
    let v = num(c.start);
    const inRange = d => (c.after ? d > asOf : d >= asOf) && d <= date;
    for (const p of sim.paydays) if (p.kind === "pay" && inRange(p.date)) v += p.t.checking;
    for (const s of actual.spends || []) if (inRange(s.date)) v -= num(s.amount);
    for (const m of actual.moves || []) if (inRange(m.date)) v -= num(m.amount);
    return v;
  }

  const api = { simulate, balanceAsOf, checking, bonusNet, payOn, rentFor, monthAmount,
    addMonths, lastDay, dayStr, monthEnd, todayStr, budgetMonthOf, monthLabel, dateLabel, ymOf, num, has };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FolioEngine = api;
})(this);
