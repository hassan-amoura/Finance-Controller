/* Folio app — UI. Data lives only in this browser (localStorage). */
"use strict";
const E = window.FolioEngine, L = window.FolioLedger, I = window.FolioImporter;
const KEY = "folio-v4", OLD_KEY = "folio-v3";
const TABS = [
  ["today", "Today", '<path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'],
  ["paydays", "Paydays", '<path d="M4 6h16v12H4z M4 10h16 M8 15h3"/>'],
  ["plan", "Plan", '<path d="M4 19V9 M10 19V5 M16 19v-7 M22 19H2"/>'],
  ["projections", "Projections", '<path d="M3 17l6-6 4 4 8-9 M15 6h6v6"/>'],
  ["more", "More", '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>']
];
const MORE = ["more", "reports", "partner", "settings"]; // pages that live under the More tab
const params = new URLSearchParams(location.search);
const TODAY = /^\d{4}-\d{2}-\d{2}$/.test(params.get("today") || "") ? params.get("today") : E.todayStr();

let db = load();
let tab = (location.hash || "#today").slice(1);
const ui = { planMonth: null, showPast: false, planPane: "budget", reportMonth: null };
if (tab === "goals") { tab = "plan"; ui.planPane = "goals"; }
if (![...TABS.map(t => t[0]), ...MORE].includes(tab)) tab = "today";
let S = null; // the plan, simulated month by month (the budget)
let AV = null; // the part of the ledger the plan engine needs
let R = {}; // real balances today, worked out from the ledger

// ---------- storage ----------
function load() {
  try {
    let raw = localStorage.getItem(KEY);
    if (raw) return normalize(JSON.parse(raw));
    raw = localStorage.getItem(OLD_KEY); // an older folio: bring it over and leave the old copy where it is
    if (raw) { const d = normalize(JSON.parse(raw)); if (d) localStorage.setItem(KEY, JSON.stringify(d)); return d; }
    return null;
  } catch (e) { console.warn(e); return null; }
}
function normalize(d) {
  if (!d || !d.plan) return null;
  d.meta = d.meta || {};
  const base = I.blankPlan(d.plan.startMonth);
  for (const k of Object.keys(base)) if (d.plan[k] == null) d.plan[k] = base[k];
  d.plan.accounts = Object.assign({}, base.accounts, d.plan.accounts);
  (d.plan.buckets || []).forEach(b => { b.overrides = b.overrides || {}; });
  d.plan.emergency.overrides = d.plan.emergency.overrides || {};
  d.plan.invest.overrides = d.plan.invest.overrides || {};
  if (!d.ledger) { // a v3 database, where paydays "just happened" on their date: turn that history into ledger transactions
    const old = Object.assign({ spends: [], moves: [], purchases: [], done: {}, adjust: [] }, d.actual || {});
    d.ledger = { txns: L.fromV3({ plan: d.plan, actual: old }, E.simulate(d.plan, old, { today: TODAY }), TODAY) };
    d.actual = { done: old.done };
  }
  d.actual = Object.assign({ done: {} }, d.actual);
  d.snapshots = d.snapshots || {}; d.scenarios = d.scenarios || [];
  Object.values(d.snapshots).forEach(L.deepFreeze); // a finished month is read-only
  d.version = 4;
  return d;
}
function save(msg) {
  try { localStorage.setItem(KEY, JSON.stringify(db)); if (msg) toast(msg); }
  catch (e) { alert("Couldn't save on this device: " + e.message); }
}
function newDb(plan, example) { return { version: 4, plan, actual: { done: {} }, ledger: { txns: [] }, snapshots: {}, scenarios: [], meta: { created: TODAY, example: !!example } }; }

// ---------- helpers ----------
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n, cents) => (n < 0 ? "−" : "") + "$" + Math.abs(Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
const pct = n => Math.round((Number(n) || 0) * 100) + "%";
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
function toast(s) { const t = $("toast"); t.textContent = s; t.classList.add("show"); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("show"), 2200); }
function modal(title, html) { $("modal").innerHTML = `<div class="modal-head"><h2>${title}</h2><button class="btn ghost sm" onclick="closeModal()">Close</button></div>${html}`; $("back").classList.add("show"); const f = $("modal").querySelector("input:not([type=hidden]):not([type=checkbox]):not([type=radio])"); if (f && window.innerWidth > 700) f.focus(); }
function closeModal() { $("back").classList.remove("show"); }
document.addEventListener("keydown", e => { if (e.key === "Escape") closeModal(); });

const P = () => db.plan, A = () => AV, T = () => db.ledger.txns;
function funds() {
  const p = P(), a = p.accounts;
  return [
    { id: "emergency", name: "Emergency fund", acct: a.emergency, goal: p.emergency.goal, start: p.emergency.start },
    ...p.buckets.map(b => ({ id: b.id, name: b.name, acct: a.buckets, goal: b.goal, cap: b.cap, start: b.start, bucket: b })),
    { id: "invest", name: "Investing", acct: a.invest, start: p.invest.start }
  ];
}
const fundName = id => (funds().find(f => f.id === id) || { name: id }).name;
const nowBal = f => R[f.id] || 0; // what's really in the account
const planBal = f => E.balanceAsOf(S, f.id, TODAY, Number(f.start) || 0); // what the budget says it should be
const budgetMonthNow = () => E.ymOf(TODAY); // months are calendar months
const rowFor = ym => S.rows.find(r => r.ym === ym);
function spentIn(ym) { return L.spentIn(T(), ym); }
function carNow() {
  const ym = E.ymOf(TODAY);
  if (ym < P().startMonth) return Number(P().car.balance) || 0;
  const r = rowFor(ym); if (!r) return S.car;
  return r.car + r.bonuses.filter(b => b.date > TODAY).reduce((t, b) => t + b.toCar, 0);
}

// ---------- navigation ----------
function go(t) {
  if (t === "goals") { ui.planPane = "goals"; t = "plan"; } else if (t === "plan") ui.planPane = "budget";
  tab = t; history.replaceState(null, "", "#" + t); render(); window.scrollTo({ top: 0 });
}
function nav() {
  const on = id => (tab === id || (id === "more" && MORE.includes(tab))) ? "active" : "";
  const html = TABS.map(([id, label, icon]) => `<button class="${on(id)}" onclick="go('${id}')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg><span>${label}</span></button>`).join("");
  $("bottom").innerHTML = html;
  $("nav").innerHTML = TABS.map(([id, label]) => `<button class="${on(id)}" onclick="go('${id}')">${label}</button>`).join("");
}
function render() {
  $("todayTag").textContent = E.dateLabel(TODAY);
  if (!db) { $("nav").style.display = "none"; $("bottom").style.display = "none"; $("settingsBtn").style.display = "none"; $("view").innerHTML = welcomeView(); return; }
  $("nav").style.display = ""; $("bottom").style.display = ""; $("settingsBtn").style.display = "";
  AV = L.actualView(T(), db.actual.done);
  S = E.simulate(P(), AV, { today: TODAY });
  R = L.balances(P(), T(), TODAY);
  rollover();
  nav();
  const views = { today: todayView, paydays: paydaysView, plan: planPage, projections: projectionsView, more: moreView, partner: partnerView, reports: reportsView, settings: settingsView };
  const banner = db.meta.example ? `<div class="panel lilac" style="margin-bottom:14px"><strong>You're looking at example numbers.</strong><div class="small" style="margin-top:4px">Bring in your own budget spreadsheet when you're ready — nothing is uploaded anywhere.</div><div class="actions"><button class="btn sm" onclick="$('fileSheet').click()">Import my spreadsheet</button><button class="btn ghost sm" onclick="go('settings')">Set it up by hand</button></div></div>` : "";
  $("view").innerHTML = banner + (views[tab] || todayView)();
}

// ---------- welcome ----------
function welcomeView() {
  return `<div class="welcome"><div class="panel deep"><div class="eyebrow">Welcome to folio.</div><h1 style="margin-top:10px;color:#fff">Your plan, on your phone.</h1><p class="muted">See exactly what to move on each payday, how much spending money is left, and how every goal is tracking. Everything stays on this device.</p></div>
  <div class="panel"><button class="btn" onclick="$('fileSheet').click()">Import my budget spreadsheet<small>An .xlsx download of your budget Sheet, or a .csv of its Inputs tab</small></button>
  <button class="btn alt" onclick="$('fileBackup').click()">Restore a folio backup<small>A .json file you exported from folio</small></button>
  <button class="btn ghost" onclick="startExample()">Explore with example numbers<small>Fictional figures — replace them anytime</small></button>
  <button class="btn ghost" onclick="startBlank()">Start blank<small>Fill in everything in Settings</small></button></div>
  <p class="muted" style="text-align:center;margin-top:14px">No account, no bank connection, no tracking.</p></div>`;
}
function startBlank() { db = newDb(I.blankPlan(E.addMonths(TODAY.slice(0, 7), 1))); save(); go("settings"); }
function startExample() {
  const p = I.blankPlan(E.addMonths(TODAY.slice(0, 7), 1)), sm = p.startMonth;
  Object.assign(p, {
    pay: { schedule: [{ from: E.addMonths(sm, -1) + "-01", amount: 3000 }] },
    bills: { on1st: 1100, on15th: 450, rents: [{ name: "Apartment", amount: 1500, from: sm, to: "" }] },
    car: { balance: 9000, rate: 0.07, payment: 350 }
  });
  p.bonus = { base: 4000, attainment: 1, netPct: 0.65, split: { emergency: 0.5, future: 0.25, invest: 0.25 }, payouts: [1, 4, 7, 10].map(i => ({ id: "b" + i, date: E.dayStr(E.addMonths(sm, i), 31), label: "Quarterly" })) };
  Object.assign(p.emergency, { goal: 15000, stepDown: 8000, before: 800, after: 500 });
  p.buckets[0].monthly = 300; p.buckets[1].monthly = 300; p.buckets[1].goal = 25000; p.buckets[2].monthly = 150; p.buckets[2].cap = 1500; p.buckets[3].monthly = 100;
  p.withdrawals = [{ id: "ex1", date: E.addMonths(sm, 6) + "-15", bucket: "travel", amount: 1500, name: "Summer trip" }];
  p.checking = { start: 800, asOf: E.dayStr(E.addMonths(sm, -1), 31) > TODAY ? TODAY : E.dayStr(E.addMonths(sm, -1), 31), expectedUse: 0.85 };
  db = newDb(p, true); save(); go("today");
}

// ---------- TODAY ----------
function todayView() {
  const ym = budgetMonthNow(), r = rowFor(ym), chk = R.checking;
  const planned = r ? r.spending : 0, spent = spentIn(ym), left = planned - spent;
  const next = S.paydays.find(p => payState(p) !== "done");
  const waiting = S.paydays.filter(p => p !== next && p.date <= TODAY && payState(p) !== "done").length;
  const nst = next ? payState(next) : "";
  const nextEyebrow = !next ? "" : nst === "due" ? (next.date === TODAY ? "Payday — today" : "Payday — waiting for you") : nst === "received" ? "Payday — send the transfers" : "Next payday";
  const f = funds();
  const car = carNow(), nextBonus = (P().bonus.payouts || []).filter(b => b.date >= TODAY).sort((a, b) => a.date.localeCompare(b.date))[0];
  return `<div class="hero">
    <div class="panel deep"><div class="eyebrow">In the bank · ${esc(P().accounts.checking)}</div><button class="big tap" onclick="checkingForm()" title="Tap to enter your real balance">${fmt(chk)}</button>
      <div class="muted">${r ? `Spending-money budget for ${E.monthLabel(ym, true)}: <strong style="color:#fff">${fmt(left)}</strong> left of ${cell(`ui.scope='one';setCell('spending','spending','${ym}',this.value)`, planned, { label: "this month's spending money", ov: !!r.spendFixed })}` : "Outside your plan's months — extend it in Settings."}</div>
      ${r && r.over > 0.5 ? `<div class="note warnnote" style="margin-top:10px">${fmt(r.over, true)} over this month. ${r.catchUp > 0.5 ? `On the 15th, ${overspendText(r.cuts)} and that tops checking back up.` : "Next month's 15th paycheck will make it up from savings."}</div>` : ""}
      ${r ? `<div class="progress"><div style="width:${clamp(planned ? spent / planned * 100 : 0, 0, 100)}%"></div></div>` : ""}
      <div class="actions"><button class="btn alt" onclick="spendForm()">+ Log spending</button><button class="btn ghost" onclick="moveForm()">Move leftover to a bucket</button></div>
      ${spendLog(ym)}</div>
    <div class="panel">${next ? `<div class="eyebrow">${nextEyebrow}</div><div class="number">${E.dateLabel(next.date)}</div><div class="muted">${esc(next.label)} · ${fmt(L.incomeOf(T(), next.id) ? L.incomeOf(T(), next.id).amount : next.amount)}</div>
      ${gotPaidNote(next)}
      <div style="margin-top:8px">${transferLines(next).map(l => `<div class="line"><span class="l small">${l[0]}</span><strong class="r">${l[1]}</strong></div>`).join("")}</div>
      <div class="actions"><button class="btn sm" onclick="go('paydays')">Open payday</button>${waiting ? `<span class="pill warn">${waiting} more payday${waiting > 1 ? "s" : ""} waiting after this</span>` : ""}</div>`
      : `<div class="eyebrow">Paydays</div><div class="muted" style="margin-top:8px">No more paydays in this plan. Extend the plan in Settings.</div>`}</div>
  </div>
  <div class="section-head"><h2>Your funds</h2><button class="link" onclick="go('goals')">All goals →</button></div>
  ${!db.meta.hintBalances && !db.meta.example && f.every(x => !R[x.id]) ? `<div class="note" role="note" style="margin:0 0 12px">Your spreadsheet doesn't include bank balances. Tap each account below to enter the real balance from your bank. <button class="link" onclick="dismissHint()">Got it</button></div>` : ""}
  <div class="grid3 funds">${f.map(x => fundMini(x)).join("")}
    <div class="panel"><div class="eyebrow">Car loan</div><div class="number">${car > 0 ? fmt(car) : "Paid off"}</div><div class="muted small">${car > 0 ? (S.carPaidOn ? "On track to be paid off " + E.dateLabel(S.carPaidOn) : "Not paid off within this plan") : "Its payment now goes to investing"}</div>
      ${Number(P().car.balance) > 0 ? `<div class="progress"><div style="width:${clamp((1 - car / P().car.balance) * 100, 0, 100)}%"></div></div>` : ""}</div>
    ${nextBonus ? `<div class="panel lilac"><div class="eyebrow" style="color:#6e58a0">Next bonus</div><div class="number">${fmt(E.bonusNet(P(), nextBonus))}</div><div class="small">${E.dateLabel(nextBonus.date)} · ${esc(nextBonus.label)} · estimate</div></div>` : ""}
  </div>`;
}
function dismissHint() { db.meta.hintBalances = true; save(); render(); }
function fundMini(f) {
  const now = nowBal(f), target = Number(f.cap) > 0 ? Number(f.cap) : Number(f.goal) > 0 ? Number(f.goal) : 0;
  return `<div class="panel"><div class="eyebrow">${esc(f.name)}</div><button class="number tap" onclick="fundForm('${f.id}')" title="Tap to enter the real balance">${fmt(now)}</button>
    <div class="muted small"><span class="pill real">In the bank</span> ${esc(f.acct)}</div>
    <div class="muted small" style="margin-top:4px"><span class="pill budget">Budget</span> ${fmt(planBal(f))} by today${target ? " · " + (f.cap ? "cap " : "goal ") + fmt(target) : ""}</div>
    ${target ? `<div class="progress ${f.cap ? "purple" : ""}"><div style="width:${clamp(now / target * 100, 0, 100)}%"></div></div>` : ""}</div>`;
}

function overspendText(cuts, short) {
  const parts = Object.entries(cuts || {}).filter(([, v]) => v > 0.5).map(([id, v]) => fmt(v) + (short ? " from " : " less to ") + fundName(id));
  return parts.length ? parts.join(", ") : "savings";
}
// ---------- PAYDAYS ----------
const tcell = (pid, key, value, label, opts = {}) => `<input class="cell ${opts.ov ? "ov" : ""} ${value < 0 ? "negc" : ""}" type="number" inputmode="decimal" step="1" value="${Math.round(value)}" onfocus="this.select()" onchange="editTransfer('${pid}','${key}',this.value)" aria-label="${esc(label)}">`;
// A payday is: upcoming → due (its date has come, nothing recorded) → received (the check is in the HYSA) → done (everything sent).
function payState(p) {
  const inc = L.incomeOf(T(), p.id);
  if (A().done[p.id]) return "done";
  if (inc) { const sent = L.sentOf(T(), p.id); return L.paydayLines(p).every(l => sent[l.key]) ? "done" : "received"; }
  return p.date <= TODAY ? "due" : "upcoming";
}
function gotPaidNote(p) {
  if (payState(p) !== "due") return "";
  const acct = esc(P().accounts.emergency);
  return `<div class="note" style="margin-top:10px">${acct} has ${fmt(R.emergency)} now — it will show <strong>${fmt(R.emergency + p.amount)}</strong> once this check lands. <button class="btn sm" onclick="gotPaid('${p.id}')">I got paid ${fmt(p.amount)}</button></div>`;
}
function gotPaid(pid) { const p = S.paydays.find(x => x.id === pid); if (!p || L.incomeOf(T(), pid)) return; receivePayday(p); save("Paycheck received"); render(); }
function lineCtl(p, key, amount, label, opts = {}) {
  const inc = L.incomeOf(T(), p.id), s = L.sentOf(T(), p.id)[key];
  if (s) return `<input class="cell sent" type="number" inputmode="decimal" step="1" value="${Math.round(s.amount * 100) / 100}" onfocus="this.select()" onchange="editSent('${p.id}','${key}',this.value)" aria-label="${esc(label)}"> <span class="pill done">Sent</span> <button class="link" onclick="unsend('${p.id}','${key}')">Undo</button>`;
  let ctl = opts.fixed ? fmt(amount) : tcell(p.id, key, amount, label, opts);
  if (inc && amount > 0.004) ctl += ` <button class="btn sm send" onclick="sendKey('${p.id}','${key}')" title="Send ${esc(label)}">Send</button>`;
  return ctl;
}
function sendKey(pid, key) {
  const p = S.paydays.find(x => x.id === pid), l = p && L.paydayLines(p).find(x => x.key === key);
  if (!l || L.sentOf(T(), pid)[key]) return;
  sendLine(p, l); save("Sent"); render();
}
function unsend(pid, key) { const s = L.sentOf(T(), pid)[key]; if (!s) return; db.ledger.txns = T().filter(t => t !== s); delete A().done[pid]; save("Moved back"); render(); }
function editSent(pid, key, raw) {
  const s = L.sentOf(T(), pid)[key];
  if (!s || raw === "" || !Number.isFinite(Number(raw))) { render(); return; }
  s.amount = Math.max(0, Number(raw)); save("Updated"); render();
}
function editIncome(pid, raw) {
  const i = L.incomeOf(T(), pid);
  if (!i || raw === "" || !Number.isFinite(Number(raw))) { render(); return; }
  i.amount = Math.max(0, Number(raw)); save("Paycheck updated"); render();
}
/** What stays in the HYSA from this payday if every transfer goes out at its current amount. */
function staysFromPayday(p) {
  const inc = L.incomeOf(T(), p.id); if (!inc) return p.t.amex !== undefined ? p.t.amex : p.t.emergency;
  const sent = L.sentOf(T(), p.id);
  return inc.amount - L.paydayLines(p).reduce((t, l) => t + (sent[l.key] ? Number(sent[l.key].amount) : l.amount), 0);
}
function transferLines(p) {
  const a = P().accounts, t = p.t, out = [], pl = P(), r = rowFor(p.ym) || {};
  const isB = p.kind === "pay" && p.date.slice(8) === "15";
  if (p.kind === "pay") {
    const billsOv = isB ? E.has(pl.bills.on15thOverrides, p.ym) : E.has(pl.bills.on1stOverrides, p.ym);
    const inc = L.incomeOf(T(), p.id);
    out.push([`${esc(a.card)} — bills`, lineCtl(p, "card", t.card, "bills", { ov: billsOv })]);
    out.push([`${esc(a.checking)} — spending${t.topUp > 0.5 ? ` <span class="neg">(incl. ${fmt(t.topUp)} to cover overspending: ${overspendText(t.cuts, true)})</span>` : ""}`, lineCtl(p, "checking", t.checking, "spending to checking", { ov: !!r.spendFixed || E.has(pl.spendingSplitA, p.ym) })]);
    if (isB) for (const b of pl.buckets) out.push([`${esc(a.buckets)} · ${esc(b.name)}`, lineCtl(p, "bucket:" + b.id, t.buckets[b.id] || 0, b.name, { ov: E.has(b.overrides, p.ym) })]);
    if (isB || Math.round(t.invest)) out.push([`${esc(a.invest)} — investing${!isB ? ' <span class="muted">(freed-up car payment)</span>' : ""}`, lineCtl(p, "invest", t.invest, "investing", { ov: E.has(pl.invest.overrides, p.ym), fixed: !isB })]);
    const stays = staysFromPayday(p);
    out.push([stays >= 0 ? `Leave in ${esc(a.emergency)}` : `Pull from ${esc(a.emergency)} <span class="muted">(negative = this check is short)</span>`,
      inc ? `<strong class="${stays < 0 ? "neg" : ""}">${fmt(stays)}</strong>` : tcell(p.id, "amex", t.amex, "leave in emergency account", { ov: E.has(pl.emergency.overrides, p.ym) })]);
  } else if (p.kind === "extra") {
    for (const key in t.alloc) {
      const amt = Number(t.alloc[key]) || 0; if (amt <= 0) continue;
      const label = key === "checking" ? `${esc(a.checking)} — spending` : key === "invest" ? `${esc(a.invest)} — investing` : `${esc(a.buckets)} · ${esc(fundName(key.slice(7)))}`;
      out.push([label, lineCtl(p, key, amt, key === "checking" ? "spending to checking" : fundName(key.replace("bucket:", "")), { fixed: true })]);
    }
    out.push([`Leave in ${esc(a.emergency)}`, `<span class="pos">${fmt(L.incomeOf(T(), p.id) ? staysFromPayday(p) : t.emergency)}</span>`]);
  } else {
    if (t.car) out.push(["Car loan payoff", lineCtl(p, "car", t.car, "car payoff", { fixed: true })]);
    if (Math.round(t.future) && t.futureId) out.push([`${esc(a.buckets)} · ${esc(fundName(t.futureId))}`, lineCtl(p, "bucket:" + t.futureId, t.future, fundName(t.futureId), { fixed: true })]);
    if (Math.round(t.invest)) out.push([`${esc(a.invest)} — investing`, lineCtl(p, "invest", t.invest, "investing", { fixed: true })]);
    if (Math.round(t.emergency) || L.incomeOf(T(), p.id)) out.push([`Leave in ${esc(a.emergency)}`, `<span class="pos">${fmt(L.incomeOf(T(), p.id) ? staysFromPayday(p) : t.emergency)}</span>`]);
  }
  return out;
}
function paydayCard(p) {
  const st = payState(p), done = st === "done", past = p.date < TODAY, inc = L.incomeOf(T(), p.id);
  const head = inc ? `<input class="cell sent" type="number" inputmode="decimal" step="1" value="${Math.round(inc.amount * 100) / 100}" onfocus="this.select()" onchange="editIncome('${p.id}',this.value)" aria-label="${p.kind === "pay" ? "paycheck" : "bonus take-home"}">`
    : p.kind === "extra" ? `<strong>${fmt(p.amount)}</strong>`
    : p.kind === "pay" ? tcell(p.id, "pay", p.amount, "paycheck")
    : tcell(p.id, "bonus", p.amount, "bonus take-home", { ov: E.has(P().bonus.payouts.find(b => "bonus-" + b.id === p.id), "actualNet") });
  return `<div class="panel payday ${p.kind === "bonus" ? "bonus" : ""} ${done ? "past" : ""}">
    <div class="line" style="padding-top:0"><div class="l"><h3>${E.dateLabel(p.date)}${p.date === TODAY ? ' <span class="pill">Today</span>' : ""}</h3><div class="muted small">${esc(p.label)} · lands in ${esc(P().accounts.emergency)}${p.kind === "bonus" && !inc ? " · type the real check when it lands" : ""}</div></div><div class="r big-cell">${head}</div></div>
    ${gotPaidNote(p)}${inc ? `<div class="muted small" style="padding:6px 0">In the bank now: ${esc(P().accounts.emergency)} <strong>${fmt(R.emergency)}</strong></div>` : ""}
    ${transferLines(p).map(l => `<div class="line"><span class="l small">${l[0]}</span><strong class="r">${l[1]}</strong></div>`).join("")}
    ${p.kind === "extra" && !inc ? `<div class="muted small"><button class="link" onclick="removeExtra('${p.id.slice(6)}')">Remove this expected money from the plan</button></div>` : ""}
    <div class="actions" style="justify-content:space-between;align-items:center"><label class="check"><input type="checkbox" ${done ? "checked" : ""} onchange="markDone('${p.id}',this.checked)"> Transfers done</label>
    ${past && !done ? '<span class="pill warn">Not marked done</span>' : done ? '<span class="pill done">Done</span>' : ""}</div></div>`;
}
// On the Paydays screen, a change to bills, buckets, investing or the paycheck comes out of (or goes back to)
// what stays in the emergency account; spending money stays put. Changing what stays in the emergency
// account or the spending amount itself moves spending money instead.
function editTransfer(pid, key, raw) {
  const p = S.paydays.find(x => x.id === pid);
  if (!p || raw === "" || !Number.isFinite(Number(raw))) { render(); return; }
  const v = Number(raw), pos = Math.max(0, v), ym = p.ym, r = rowFor(ym), pl = P(), t = p.t;
  const isB = p.date.slice(8) === "15";
  const A = S.paydays.find(x => x.kind === "pay" && x.ym === ym && x.date.slice(8) !== "15");
  const B = S.paydays.find(x => x.kind === "pay" && x.ym === ym && x.date.slice(8) === "15");
  const checkA = A.t.checking, checkB = B.t.checking - (B.t.topUp || 0);
  pl.spendingOverrides = pl.spendingOverrides || {}; pl.spendingSplitA = pl.spendingSplitA || {};
  const setSpending = (a, b) => { pl.spendingOverrides[ym] = Math.max(0, a + b); pl.spendingSplitA[ym] = Math.max(0, a); delete pl.emergency.overrides[ym]; };
  const keepSpending = () => setSpending(checkA, checkB);
  if (key === "pay") { keepSpending(); const sc = ui.scope; ui.scope = "one"; setPay(p.date, pos); ui.scope = sc; return; }
  if (key === "bonus") { const b = pl.bonus.payouts.find(x => "bonus-" + x.id === pid); b.actualNet = pos; }
  else if (key === "card") {
    keepSpending();
    if (isB) { pl.bills.on15thOverrides = pl.bills.on15thOverrides || {}; pl.bills.on15thOverrides[ym] = pos; }
    else { pl.bills.on1stOverrides = pl.bills.on1stOverrides || {}; pl.bills.on1stOverrides[ym] = Math.max(0, pos - r.rent + r.freed); }
  } else if (key === "checking") {
    if (isB) setSpending(checkA, pos - (t.topUp || 0)); else setSpending(pos, checkB);
  } else if (key.startsWith("bucket:")) {
    keepSpending();
    const id = key.slice(7), b = pl.buckets.find(x => x.id === id), cut = (r.cuts || {})[id] || 0;
    const extra = (r.contrib[id] || 0) + cut - E.monthAmount(b, ym);
    b.overrides[ym] = Math.max(0, pos - extra + cut);
  } else if (key === "invest") {
    keepSpending();
    const cut = (r.cuts || {}).invest || 0, extra = t.invest + cut - E.monthAmount(pl.invest, ym);
    pl.invest.overrides[ym] = Math.max(0, pos - extra + cut);
  } else if (key === "amex") {
    if (isB) { // more or less left in the account on the 15th means less or more spending money on the 15th
      const newB = B.amount - B.t.card - B.t.bucketsTotal - B.t.invest - v - (B.t.topUp || 0);
      setSpending(checkA, newB);
    } else {
      const newA = A.amount - A.t.card - A.t.invest - v;
      setSpending(newA, checkB);
    }
  }
  db.meta.example = false;
  save(E.monthLabel(ym, true) + " rebalanced"); render();
}
function receivePayday(p, amount) { T().push({ id: uid(), date: p.date, kind: "income", from: null, to: "emergency", amount: amount == null ? p.amount : amount, note: p.label, payday: p.id }); }
function sendLine(p, l) { T().push({ id: uid(), date: p.date, kind: "transfer", from: "emergency", to: l.to, amount: l.amount, note: "", payday: p.id, key: l.key }); }
function markDone(id, v) {
  const p = S.paydays.find(x => x.id === id);
  if (v && p) {
    if (!L.incomeOf(T(), id)) receivePayday(p);
    const sent = L.sentOf(T(), id);
    for (const l of L.paydayLines(p)) if (!sent[l.key]) sendLine(p, l);
    A().done[id] = true;
  } else if (!v) { db.ledger.txns = T().filter(t => !(t.payday === id && t.kind === "transfer")); delete A().done[id]; }
  save(v ? "Marked done" : "Unmarked"); render();
}
function paydaysView() {
  const upcoming = S.paydays.filter(p => p.date >= TODAY || payState(p) !== "done");
  const list = ui.showPast ? S.paydays : upcoming;
  let lastYm = "", html = "";
  for (const p of list) {
    if (p.ym !== lastYm) { lastYm = p.ym; html += `<div class="section-head"><h2>${E.monthLabel(p.ym, true)} budget</h2><span class="muted small">Spending ${fmt(rowFor(p.ym).spending)}</span></div>`; }
    html += paydayCard(p);
  }
  return `<div class="section-head" style="margin-top:0"><div><h1>Paydays</h1><div class="muted">Each paycheck lands in ${esc(P().accounts.emergency)}. When it does, tap “I got paid”, then send each amount — what's left is what stays.</div></div>
    <button class="btn ghost sm" onclick="ui.showPast=!ui.showPast;render()">${ui.showPast ? "Hide finished" : "Show all"}</button></div>
    <div class="note">Every amount in a box can be changed right here; once an amount is sent, changing it corrects the real balances. Change bills, a bucket or investing and the difference comes out of (or goes back to) what stays in ${esc(P().accounts.emergency)}; change that or the spending amount and your spending money moves instead. Changes here apply to that month only — use the Plan tab to change every month.</div>
    ${html || '<div class="empty" style="margin-top:14px">No upcoming paydays in this plan.</div>'}`;
}

// ---------- SPENDING LOG (lives inside the checking box on Today) ----------
const shortDate = d => { const [y, m, day] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }); };
/** This month's entries that touch checking, newest first. */
function logItems(ym) {
  return L.inMonth(T(), ym).map((t, i) => ({ t, i })).filter(({ t }) => t.from === "checking" || (t.kind === "adjust" && t.to === "checking"))
    .sort((a, b) => b.t.date.localeCompare(a.t.date) || b.i - a.i).map(({ t }) => t);
}
function logLine(t) {
  const what = t.kind === "transfer" ? "→ " + fundName(t.to) : t.kind === "adjust" ? "Correction" : t.note || "Spending";
  const amt = t.kind === "adjust" ? (t.amount >= 0 ? "+" : "−") + fmt(Math.abs(t.amount), true) : "−" + fmt(t.amount, true);
  return `<button class="log-line" onclick="entryForm('${t.id}')" aria-label="${esc(what)} ${esc(amt)} on ${esc(shortDate(t.date))}"><span class="d">${shortDate(t.date)}</span><span class="w">${esc(what)}</span><span class="a">${amt}</span></button>`;
}
function spendLog(ym) {
  const items = logItems(ym);
  return `<div class="spend-log" role="list" aria-label="Spending log">${items.length ? items.map(logLine).join("") : '<div class="log-empty">Nothing logged this month yet.</div>'}</div>`;
}
function entryForm(id) {
  const t = T().find(x => x.id === id); if (!t) return;
  const title = t.kind === "transfer" ? "Money moved to " + fundName(t.to) : t.kind === "adjust" ? "Balance correction" : "Spending";
  modal(esc(title), `<form onsubmit="saveEntry(event,'${id}')"><div class="form-grid"><label class="field">Amount<input name="amount" type="number" inputmode="decimal" step=".01" ${t.kind === "adjust" ? "" : 'min=".01"'} required value="${esc(t.amount)}"></label><label class="field">Date<input name="date" type="date" value="${esc(t.date)}" required></label>${t.kind === "transfer" ? "" : `<label class="field full">What was it?<input name="note" value="${esc(t.note || "")}"></label>`}</div><div class="actions"><button class="btn">Save</button><button type="button" class="btn danger" onclick="delEntry('${id}')">Delete</button></div></form>`);
}
function saveEntry(e, id) {
  e.preventDefault(); const f = e.target.elements, t = T().find(x => x.id === id); if (!t) return;
  t.amount = Number(f.amount.value); t.date = f.date.value; if (f.note) t.note = f.note.value.trim();
  save("Saved"); closeModal(); render();
}
function spendForm() {
  modal("Log spending", `<form onsubmit="saveSpend(event)"><div class="form-grid"><label class="field">Amount<input name="amount" type="number" inputmode="decimal" step=".01" min=".01" required></label><label class="field">Date<input name="date" type="date" value="${TODAY}" required></label><label class="field full">What was it? (optional)<input name="note" placeholder="Date night, PS5 games, dog toys…"></label></div><div class="actions"><button class="btn full">Save</button></div></form>`);
}
function saveSpend(e) { e.preventDefault(); const f = e.target.elements; T().push({ id: uid(), kind: "spend", from: "checking", to: null, amount: Number(f.amount.value), date: f.date.value, note: f.note.value.trim() }); save("Spending logged"); closeModal(); render(); }
function moveForm() {
  const opts = P().buckets.map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join("") + `<option value="emergency">Emergency fund</option><option value="invest">Investing</option>`;
  modal("Move money to a bucket", `<p class="muted">Didn't need all your spending money? Move some out of checking so it keeps working for you.</p><form onsubmit="saveMove(event)"><div class="form-grid"><label class="field">Amount<input name="amount" type="number" inputmode="decimal" step=".01" min=".01" required></label><label class="field">To<select name="bucket">${opts}</select></label><label class="field">Date<input name="date" type="date" value="${TODAY}" required></label></div><div class="actions"><button class="btn full">Move it</button></div></form>`);
}
function saveMove(e) { e.preventDefault(); const f = e.target.elements; T().push({ id: uid(), kind: "transfer", from: "checking", to: f.bucket.value, amount: Number(f.amount.value), date: f.date.value, note: "" }); save("Moved — nice"); closeModal(); render(); }
function delEntry(id) { if (!confirm("Delete this entry?")) return; db.ledger.txns = T().filter(x => x.id !== id); save("Deleted"); closeModal(); render(); }

// ---------- PROJECTIONS: a sandbox. Nothing here changes real balances or the plan until you press Apply. ----------
const scenarioById = id => db.scenarios.find(x => x.id === id);
function activeScenario() { return scenarioById(ui.scenario) || db.scenarios[0] || null; }
function scenarioTargets() {
  return [{ key: "checking", name: P().accounts.checking }, ...P().buckets.map(b => ({ key: "bucket:" + b.id, name: b.name })), { key: "invest", name: P().accounts.invest }];
}
function newScenario() { const sc = { id: uid(), name: "Scenario " + (db.scenarios.length + 1), events: [] }; db.scenarios.push(sc); ui.scenario = sc.id; save(); render(); }
function renameScenario(id, v) { const sc = scenarioById(id); if (sc && v.trim()) { sc.name = v.trim(); save(); } render(); }
function delScenario(id) { if (!confirm("Delete this scenario? Nothing real changes.")) return; db.scenarios = db.scenarios.filter(x => x.id !== id); ui.scenario = null; save(); render(); }
function addEvent(sid) { const sc = scenarioById(sid); if (!sc) return; sc.events.push({ id: uid(), date: TODAY, amount: 0, label: "Bonus", alloc: {} }); save(); render(); }
function delEvent(sid, eid) { const sc = scenarioById(sid); if (!sc) return; sc.events = sc.events.filter(e => e.id !== eid); save(); render(); }
function setEvent(sid, eid, field, raw) {
  const ev = (scenarioById(sid) || { events: [] }).events.find(e => e.id === eid); if (!ev) return;
  if (field === "amount") ev.amount = Math.max(0, Number(raw) || 0); else if (field === "date") { if (raw) ev.date = raw; } else ev.label = raw;
  save(); render();
}
function setAlloc(sid, eid, key, raw) {
  const ev = (scenarioById(sid) || { events: [] }).events.find(e => e.id === eid); if (!ev) return;
  const v = Math.max(0, Number(raw) || 0); if (v > 0) ev.alloc[key] = v; else delete ev.alloc[key];
  save(); render();
}
function applyScenario(sid) {
  const sc = scenarioById(sid); if (!sc || sc.appliedOn) return;
  const evs = sc.events.filter(e => Number(e.amount) > 0 && e.date); if (!evs.length) return;
  if (!confirm(`Add ${evs.length} expected payment${evs.length > 1 ? "s" : ""} to your real plan? They'll show up on Paydays, ready to receive and send.`)) return;
  P().extras = P().extras || [];
  for (const e of evs) P().extras.push({ id: e.id, date: e.date, amount: Number(e.amount), label: e.label || "Extra money", alloc: { ...e.alloc } });
  sc.appliedOn = TODAY; db.meta.example = false; save("Applied to your plan"); render();
}
function removeExtra(id) { P().extras = (P().extras || []).filter(x => x.id !== id); db.scenarios.forEach(sc => { if (sc.events.some(e => e.id === id)) delete sc.appliedOn; }); save("Removed from the plan"); render(); }
function projectionsView() {
  const sc = activeScenario();
  const head = `<div class="section-head" style="margin-top:0"><div><h1>Projections</h1><div class="muted">A sandbox: type money you expect and where you'd put it. Nothing real changes unless you press Apply.</div></div></div>`;
  const months = S.months.filter(m => m >= E.ymOf(TODAY));
  if (!months.length) return head + `<div class="empty">Your plan has no months left. Extend it in Settings first.</div>`;
  const horizon = months.includes(ui.horizon) ? ui.horizon : months[months.length - 1];
  const bar = `<div class="plan-bar"><label class="field" style="margin:0">Scenario<select aria-label="Scenario" onchange="ui.scenario=this.value;render()">${db.scenarios.map(x => `<option value="${x.id}" ${sc && x.id === sc.id ? "selected" : ""}>${esc(x.name)}</option>`).join("") || "<option>—</option>"}</select></label>
    <label class="field" style="margin:0">Look at the end of<select aria-label="Horizon" onchange="ui.horizon=this.value;render()">${months.map(m => `<option value="${m}" ${m === horizon ? "selected" : ""}>${E.monthLabel(m, true)}</option>`).join("")}</select></label>
    <div class="actions" style="margin:0"><button class="btn sm" onclick="newScenario()">+ New scenario</button>${sc ? `<button class="btn ghost sm" onclick="delScenario('${sc.id}')">Delete scenario</button>` : ""}</div></div>`;
  if (!sc) return head + bar + `<div class="empty" style="margin-top:14px">No scenarios yet. Start one to try “what if I got a bonus?” without touching anything real.</div>`;
  const targets = scenarioTargets();
  const events = sc.events.map(ev => {
    const placed = Object.values(ev.alloc).reduce((a, b) => a + Number(b), 0), stays = Number(ev.amount) - placed;
    return `<div class="panel" style="margin-top:12px"><div class="form-grid"><label class="field">What is it<input aria-label="Label" value="${esc(ev.label)}" onchange="setEvent('${sc.id}','${ev.id}','label',this.value)" ${sc.appliedOn ? "disabled" : ""}></label>
      <label class="field">Amount<input aria-label="Amount" type="number" inputmode="decimal" step="1" value="${Number(ev.amount) || ""}" onchange="setEvent('${sc.id}','${ev.id}','amount',this.value)" ${sc.appliedOn ? "disabled" : ""}></label>
      <label class="field">When<input aria-label="Date" type="date" value="${esc(ev.date)}" onchange="setEvent('${sc.id}','${ev.id}','date',this.value)" ${sc.appliedOn ? "disabled" : ""}></label></div>
      <div class="eyebrow" style="margin-top:12px">Where would it go?</div>
      ${targets.map(t => `<div class="line"><span class="l small">${esc(t.name)}</span><span class="r"><input class="cell" type="number" inputmode="decimal" step="1" value="${ev.alloc[t.key] || ""}" placeholder="0" aria-label="Put in ${esc(t.name)}" onfocus="this.select()" onchange="setAlloc('${sc.id}','${ev.id}','${t.key}',this.value)" ${sc.appliedOn ? "disabled" : ""}></span></div>`).join("")}
      <div class="line total"><span class="l">Stays in ${esc(P().accounts.emergency)}</span><span class="r ${stays < 0 ? "neg" : ""}">${fmt(stays)}</span></div>
      ${stays < 0 ? '<div class="note warnnote">You\'ve placed more than the amount.</div>' : ""}
      ${sc.appliedOn ? "" : `<div class="actions"><button class="btn danger sm" onclick="delEvent('${sc.id}','${ev.id}')">Remove</button></div>`}</div>`;
  }).join("");
  const F = L.forecast(P(), T(), S, TODAY, horizon, sc.appliedOn ? [] : sc.events);
  const rows = L.accounts(P()).filter(a => a.kind !== "card").map(a => {
    const name = a.kind === "hysa" ? `Emergency fund · ${esc(a.name)}` : esc(a.name), diff = F.scenario[a.id] - F.base[a.id];
    return `<tr data-acct="${esc(a.id)}"><td>${name}</td><td>${fmt(F.now[a.id])}</td><td>${fmt(F.base[a.id])}</td><td><strong>${fmt(F.scenario[a.id])}</strong></td><td class="${diff > 0.5 ? "pos" : diff < -0.5 ? "neg" : "muted"}">${Math.abs(diff) < 0.5 ? "—" : (diff > 0 ? "+" : "−") + fmt(Math.abs(diff))}</td></tr>`;
  }).join("");
  return head + bar + (sc.appliedOn ? `<div class="note" style="margin-top:14px">Applied on ${E.dateLabel(sc.appliedOn)}: this money is now in your plan as expected paydays (see Paydays).</div>` : "")
    + events + (sc.appliedOn ? "" : `<div class="actions"><button class="btn ghost" onclick="addEvent('${sc.id}')">+ Add money I expect</button></div>`)
    + `<div class="section-head"><h2>What every account would look like</h2><span class="muted small">end of ${E.monthLabel(horizon, true)}</span></div>
    <div class="panel table-wrap" style="padding:8px 12px"><table class="table" id="projection"><thead><tr><th>Account</th><th><span class="pill real">In the bank</span> now</th><th><span class="pill budget">Budget</span> only</th><th>With this scenario</th><th>Change</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${sc.appliedOn || !sc.events.some(e => Number(e.amount) > 0) ? "" : `<div class="actions"><button class="btn" onclick="applyScenario('${sc.id}')">Apply to my plan</button><span class="muted small" style="align-self:center">Adds these as expected paydays. You can still remove them from Paydays.</span></div>`}`;
}

// ---------- MORE ----------
function moreView() {
  const row = (to, title, text) => `<button class="panel more-row" onclick="go('${to}')"><div><h3>${title}</h3><div class="muted">${text}</div></div><span aria-hidden="true">›</span></button>`;
  return `<div class="section-head" style="margin-top:0"><div><h1>More</h1></div></div>
  ${row("reports", "Reports", "Flip back through finished months and see them as they were.")}
  ${row("partner", "Partner", "Budget together. Coming soon.")}
  ${row("settings", "Settings", "Accounts, paychecks, bills, import and backup.")}`;
}

// ---------- PARTNER (placeholder: nothing is shared and nothing leaves this device) ----------
function partnerView() {
  return `<div class="section-head" style="margin-top:0"><div><h1>Partner</h1></div><button class="btn ghost sm" onclick="go('more')">Back</button></div>
  <div class="panel lilac"><div class="eyebrow" style="color:#6e58a0">Partner</div><div class="number">Coming soon</div></div>`;
}

// ---------- MONTHS & REPORTS ----------
/** On the 1st of a new month, every finished month that has data is saved as a read-only snapshot. Balances carry over as they are. */
function rollover() {
  const todo = L.monthsToClose(T(), db.snapshots, E.ymOf(TODAY)); if (!todo.length) return;
  for (const ym of todo) db.snapshots[ym] = L.snapshot(P(), T(), S, ym, TODAY);
  save(todo.length === 1 ? E.monthLabel(todo[0], true) + " saved to Reports" : todo.length + " finished months saved to Reports");
}
function reportsView() {
  const keys = Object.keys(db.snapshots).sort().reverse();
  const head = `<div class="section-head" style="margin-top:0"><div><h1>Reports</h1><div class="muted">Every finished month, saved as it was. Nothing in here can be changed.</div></div><button class="btn ghost sm" onclick="go('more')">Back</button></div>`;
  if (!keys.length) return head + `<div class="empty">No finished months yet. When a month ends, folio saves it here on the 1st.</div>`;
  const ym = keys.includes(ui.reportMonth) ? ui.reportMonth : keys[0], i = keys.indexOf(ym);
  return head + `<div class="month-nav"><button class="btn ghost sm" ${i >= keys.length - 1 ? "disabled" : ""} onclick="ui.reportMonth='${keys[i + 1]}';render()" aria-label="Older month">‹</button><strong>${E.monthLabel(ym, true)}</strong><button class="btn ghost sm" ${i <= 0 ? "disabled" : ""} onclick="ui.reportMonth='${keys[i - 1]}';render()" aria-label="Newer month">›</button></div>
  ${snapshotDashboard(db.snapshots[ym])}`;
}
function snapshotDashboard(sn) {
  const name = id => (sn.accounts.find(a => a.id === id) || { name: id }).name;
  const spent = sn.actual.spent, allowance = sn.plan.spending;
  const log = sn.txns.map((t, i) => ({ t, i })).filter(({ t }) => t.from === "checking" || (t.kind === "adjust" && t.to === "checking")).sort((a, b) => b.t.date.localeCompare(a.t.date) || b.i - a.i).map(({ t }) => t);
  const line = t => { const what = t.kind === "transfer" ? "→ " + name(t.to) : t.kind === "adjust" ? "Correction" : t.note || "Spending"; return `<div class="log-line"><span class="d">${shortDate(t.date)}</span><span class="w">${esc(what)}</span><span class="a">${t.kind === "adjust" ? (t.amount >= 0 ? "+" : "−") + fmt(Math.abs(t.amount), true) : "−" + fmt(t.amount, true)}</span></div>`; };
  const funds = sn.accounts.filter(a => a.kind !== "checking");
  return `<div class="note">Read-only snapshot of ${E.monthLabel(sn.ym, true)}, saved ${E.dateLabel(sn.closedOn)}.</div>
  <div class="hero" style="margin-top:14px">
    <div class="panel deep"><div class="eyebrow">In the bank · ${esc(name("checking"))} · end of month</div><div class="big">${fmt(sn.closing.checking)}</div>
      <div class="muted">${allowance == null ? "This month was outside the plan." : `Budget: spent <strong style="color:#fff">${fmt(spent, true)}</strong> of ${fmt(allowance)} spending money`}</div>
      <div class="spend-log" role="list" aria-label="Spending log">${log.length ? log.map(line).join("") : '<div class="log-empty">Nothing logged this month.</div>'}</div></div>
    <div class="panel"><div class="eyebrow">Paydays</div>${sn.paydays.length ? sn.paydays.map(p => `<div class="line"><span class="l small">${E.dateLabel(p.date)} · ${esc(p.label)}</span><strong class="r">${p.received == null ? "not received" : fmt(p.received)}</strong></div>`).join("") : '<div class="muted" style="margin-top:8px">No paydays this month.</div>'}</div>
  </div>
  <div class="section-head"><h2>Your funds</h2></div>
  <div class="grid3 funds">${funds.map(a => `<div class="panel"><div class="eyebrow">${esc(a.kind === "hysa" ? "Emergency fund" : a.name)}</div><div class="number">${fmt(sn.closing[a.id])}</div>
    <div class="muted small"><span class="pill real">In the bank</span> opened the month with ${fmt(sn.opening[a.id])}</div>
    <div class="muted small" style="margin-top:4px"><span class="pill budget">Budget</span> ${fmt(sn.plan.end[a.id])} by month end</div></div>`).join("")}</div>`;
}

// ---------- PLAN page: the budget, with Goals folded in ----------
function planPage() {
  const seg = `<div class="seg" role="radiogroup" aria-label="Show" style="margin-bottom:16px"><button class="${ui.planPane === "budget" ? "on" : ""}" onclick="ui.planPane='budget';render()">Budget</button><button class="${ui.planPane === "goals" ? "on" : ""}" onclick="ui.planPane='goals';render()">Goals</button></div>`;
  return seg + (ui.planPane === "goals" ? goalsView() : planView());
}

// ---------- GOALS ----------
function goalsView() {
  const ym = budgetMonthNow(), r = rowFor(ym);
  const cards = funds().map(f => {
    const now = nowBal(f), end = S.end[f.id], target = Number(f.cap) > 0 ? Number(f.cap) : Number(f.goal) > 0 ? Number(f.goal) : 0;
    const thisMonth = r ? (f.id === "emergency" ? r.emergency : f.id === "invest" ? r.invest : r.contrib[f.id] || 0) : 0;
    const planned = P().withdrawals.filter(w => w.bucket === f.id && w.date >= TODAY);
    const bought = A().purchases.filter(w => w.bucket === f.id).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
    let hint = "";
    if (f.id === "emergency") hint = `Drops to ${fmt(P().emergency.after)}/mo at ${fmt(P().emergency.stepDown)}, stops at ${fmt(P().emergency.goal)}.`;
    if (f.cap) hint = `Stops filling at ${fmt(f.cap)} — extra goes to ${esc(fundName(f.bucket.overflowTo || "future"))}. Bigger buys come from the Future fund.`;
    return `<div class="panel"><div class="line" style="padding-top:0"><div class="l"><h3>${esc(f.name)}</h3><div class="muted small">${esc(f.acct)}</div></div><div class="r"><button class="number tap" style="margin:0" onclick="fundForm('${f.id}')">${fmt(now)}</button><div class="muted small">now · tap to correct</div></div></div>
      ${target ? `<div class="progress ${f.cap ? "purple" : ""}"><div style="width:${clamp(now / target * 100, 0, 100)}%"></div></div><div class="kv muted"><span>${f.cap ? "Cap" : "Goal"} ${fmt(target)}</span><span>${pct(clamp(now / target, 0, 1))}</span></div>` : ""}
      <div class="kv"><span class="muted">This month</span><button class="tap inline strong" onclick="ui.planMonth='${ym}';go('plan')">${fmt(thisMonth)}</button></div>
      <div class="kv"><span class="muted">End of plan (${E.monthLabel(S.months[S.months.length - 1])})</span><strong>${fmt(end)}</strong></div>
      ${hint ? `<div class="note">${hint}</div>` : ""}
      ${planned.length ? `<div style="margin-top:10px"><div class="eyebrow">Planned</div>${planned.map(w => `<div class="line"><span class="l small">${E.dateLabel(w.date)} · ${esc(w.name)}</span><span class="r"><strong>−${fmt(w.amount)}</strong> <button class="link" onclick="withdrawalForm('${w.id}')">Edit</button></span></div>`).join("")}</div>` : ""}
      ${bought.length ? `<div style="margin-top:10px"><div class="eyebrow">Bought</div>${bought.map(w => `<div class="line"><span class="l small">${E.dateLabel(w.date)} · ${esc(w.name)}</span><span class="r"><strong>−${fmt(w.amount, true)}</strong> <button class="link" onclick="delPurchase('${w.id}')">Delete</button></span></div>`).join("")}</div>` : ""}
      <div class="actions"><button class="btn sm" onclick="purchaseForm('${f.id}')">Record a purchase</button><button class="btn ghost sm" onclick="withdrawalForm(null,'${f.id}')">Plan one</button></div></div>`;
  }).join("");
  const car = carNow();
  return `<div class="section-head" style="margin-top:0"><div><h1>Goals</h1><div class="muted">Where every fund stands today and where it's headed.</div></div></div>
  <div class="grid2">${cards}</div>
  <div class="section-head"><h2>Car loan & bonuses</h2></div>
  <div class="grid2"><div class="panel"><div class="eyebrow">Car loan</div><div class="number">${car > 0 ? fmt(car) : "Paid off"}</div>
    <div class="kv"><span class="muted">Payment</span><strong>${fmt(P().car.payment)}/mo at ${(Number(P().car.rate) * 100).toFixed(2)}%</strong></div>
    <div class="kv"><span class="muted">Paid off</span><strong>${S.carPaidOn ? E.dateLabel(S.carPaidOn) : "After this plan"}</strong></div>
    <div class="note">Every bonus pays the car first. After that, the ${fmt(P().car.payment)} payment moves to investing each month.</div></div>
    <div class="panel"><div class="eyebrow">Bonus checks</div>${(P().bonus.payouts || []).slice().sort((a, b) => a.date.localeCompare(b.date)).map(b => {
      const info = S.rows.flatMap(r => r.bonuses).find(x => x.id === b.id);
      const real = E.has(b, "actualNet");
      return `<div class="line"><div class="l"><strong>${esc(b.label)}</strong><div class="muted small">${E.dateLabel(b.date)} · ${real ? "real check" : (pct(E.has(b, "attainment") ? b.attainment : P().bonus.attainment) + " attainment est.")}${info && info.toCar ? " · " + fmt(info.toCar) + " to car" : ""}</div></div><div class="r"><strong>${fmt(E.bonusNet(P(), b))}</strong><div><button class="link" onclick="bonusForm('${b.id}')">${real ? "Edit" : "Enter real amount"}</button></div></div></div>`;
    }).join("") || '<div class="empty">No bonus payouts set up.</div>'}</div></div>`;
}
function purchaseForm(fund) {
  modal("Record a purchase", `<p class="muted">Bought something with money from ${esc(fundName(fund))}? Log it and the fund updates.</p><form onsubmit="savePurchase(event,'${fund}')"><div class="form-grid"><label class="field full">What did you buy?<input name="name" required placeholder="PS5, headphones, desk chair…"></label><label class="field">Amount<input name="amount" type="number" inputmode="decimal" step=".01" min=".01" required></label><label class="field">Date<input name="date" type="date" value="${TODAY}" required></label></div><div class="actions"><button class="btn full">Save purchase</button></div></form>`);
}
function savePurchase(e, fund) { e.preventDefault(); const f = e.target.elements; T().push({ id: uid(), kind: "spend", from: fund, to: null, amount: Number(f.amount.value), date: f.date.value, note: f.name.value.trim() }); save("Purchase recorded"); closeModal(); render(); }
function delPurchase(id) { if (!confirm("Delete this purchase?")) return; db.ledger.txns = T().filter(x => x.id !== id); save("Deleted"); render(); }
function withdrawalForm(id, fund) {
  const w = P().withdrawals.find(x => x.id === id) || { name: "", amount: "", date: E.addMonths(TODAY.slice(0, 7), 1) + "-15", bucket: fund };
  const opts = funds().map(f => `<option value="${esc(f.id)}" ${f.id === w.bucket ? "selected" : ""}>${esc(f.name)}</option>`).join("");
  modal(id ? "Edit planned withdrawal" : "Plan a withdrawal", `<p class="muted">A trip, a registration fee, a big purchase — the plan subtracts it from the fund in that month.</p><form onsubmit="saveWithdrawal(event,'${id || ""}')"><div class="form-grid"><label class="field full">Name<input name="name" required value="${esc(w.name)}"></label><label class="field">Amount<input name="amount" type="number" step=".01" min=".01" required value="${esc(w.amount)}"></label><label class="field">Date<input name="date" type="date" required value="${esc(w.date)}"></label><label class="field full">From<select name="bucket">${opts}</select></label></div><div class="actions"><button class="btn">Save</button>${id ? `<button type="button" class="btn danger" onclick="delWithdrawal('${id}')">Delete</button>` : ""}</div></form>`);
}
function saveWithdrawal(e, id) {
  e.preventDefault(); const f = e.target.elements;
  const w = { id: id || uid(), name: f.name.value.trim(), amount: Number(f.amount.value), date: f.date.value, bucket: f.bucket.value };
  if (id) P().withdrawals = P().withdrawals.map(x => (x.id === id ? w : x)); else P().withdrawals.push(w);
  save("Plan updated"); closeModal(); render();
}
function delWithdrawal(id) { P().withdrawals = P().withdrawals.filter(x => x.id !== id); save("Removed"); closeModal(); render(); }
function bonusForm(id) {
  const b = P().bonus.payouts.find(x => x.id === id); if (!b) return;
  modal(esc(b.label) + " bonus", `<p class="muted">Paid ${E.dateLabel(b.date)}. Enter the attainment when your statement lands, or the exact amount once the check hits.</p><form onsubmit="saveBonus(event,'${id}')"><div class="form-grid"><label class="field">Attainment %<input name="att" type="number" step=".1" min="0" value="${E.has(b, "attainment") ? +(b.attainment * 100).toFixed(1) : ""}" placeholder="${+(P().bonus.attainment * 100).toFixed(1)} (default)"></label><label class="field">Actual take-home $<input name="net" type="number" step=".01" min="0" value="${E.has(b, "actualNet") ? b.actualNet : ""}" placeholder="From your pay stub"></label><label class="field">Payout date<input name="date" type="date" value="${b.date}" required></label></div><p class="muted small">The actual amount wins if both are filled in. Leave both blank to use the planning default.</p><div class="actions"><button class="btn">Save</button></div></form>`);
}
function saveBonus(e, id) {
  e.preventDefault(); const f = e.target.elements, b = P().bonus.payouts.find(x => x.id === id);
  b.attainment = f.att.value === "" ? null : Number(f.att.value) / 100;
  b.actualNet = f.net.value === "" ? null : Number(f.net.value);
  b.date = f.date.value;
  save("Bonus updated"); closeModal(); render();
}

// ---------- PLAN ----------
const cell = (attrs, value, opts = {}) => `<input class="cell ${opts.ov ? "ov" : ""} ${opts.neg ? "negc" : ""}" type="number" inputmode="decimal" step="1" value="${Math.round(value)}" ${opts.disabled ? "disabled" : ""} onfocus="this.select()" onchange="${attrs}" aria-label="${esc(opts.label || "amount")}">`;
function planView() {
  const months = S.months, ym = ui.planMonth && months.includes(ui.planMonth) ? ui.planMonth : (months.includes(budgetMonthNow()) ? budgetMonthNow() : months[0]);
  ui.planMonth = ym; ui.scope = ui.scope || "one";
  const r = rowFor(ym), i = months.indexOf(ym), p = P();
  const reset = (kind, id) => `<button class="reset" title="Back to the default" onclick="clearCell('${kind}','${id}','${ym}')">↺</button>`;
  const rf = Number(p.emergency.redirectToFuture) || 0, rb = p.emergency.redirectBucket || "future";
  const bucketLines = p.buckets.map(b => {
    const base = E.monthAmount(b, ym), shown = r.contrib[b.id] || 0, cut = (r.cuts || {})[b.id] || 0;
    const redirectPart = b.id === rb ? r.redirect * rf : 0, extra = shown + cut - base - redirectPart;
    const notes = [];
    if (redirectPart > 0.5) notes.push("+" + fmt(redirectPart) + " emergency step-down");
    if (extra > 0.5) notes.push("+" + fmt(extra) + " from a full bucket");
    if (extra < -0.5) notes.push("full — " + fmt(-extra) + " goes elsewhere");
    if (cut > 0.5) notes.push(`<span class="neg">−${fmt(cut)} overspending</span>`);
    const ov = E.has(b.overrides, ym);
    return `<div class="line"><span class="l">→ ${esc(b.name)}${notes.length ? `<div class="muted small">${notes.join(" · ")} = ${fmt(shown)}</div>` : ""}</span><span class="r">${ov ? reset("bucket", b.id) : ""}${cell(`setCell('bucket','${b.id}','${ym}',this.value)`, base, { ov, label: b.name })}</span></div>`;
  }).join("");
  const invBase = E.monthAmount(p.invest, ym), invCut = (r.cuts || {}).invest || 0, invExtra = r.invest + invCut - invBase;
  const eOv = E.has(p.emergency.overrides, ym), sOv = !!r.spendFixed, eCut = (r.cuts || {}).emergency || 0;
  const eNote = sOv ? "whatever's left after spending" : eOv ? "set for this month" : `automatic: ${fmt(p.emergency.before)} → ${fmt(p.emergency.after)} at ${fmt(p.emergency.stepDown)}`;
  const table = S.rows.map(x => `<tr class="${x.ym === ym ? "current" : ""}" onclick="ui.planMonth='${x.ym}';render()" style="cursor:pointer"><td>${E.monthLabel(x.ym)}</td><td>${fmt(x.income)}</td><td>${fmt(x.bills)}</td><td>${fmt(x.emergency + Object.values(x.contrib).reduce((a, b) => a + b, 0) + x.invest)}</td><td><strong>${fmt(x.spending)}</strong>${x.over > 0.5 ? ` <span class="neg small">(spent ${fmt(x.spent)})</span>` : ""}</td><td>${fmt(x.end.emergency)}</td><td>${x.car > 0 ? fmt(x.car) : "—"}</td></tr>`).join("");
  const payCell = (date, v) => cell(`setPay('${date}',this.value)`, v, { label: "paycheck" });
  return `<div class="section-head" style="margin-top:0"><div><h1>Your plan</h1><div class="muted">Every number in a box is editable — change one and everything else updates, like the spreadsheet.</div></div></div>
  <div class="plan-bar"><div class="month-nav"><button class="btn ghost sm" ${i <= 0 ? "disabled" : ""} onclick="ui.planMonth='${months[i - 1]}';render()">‹</button><strong>${E.monthLabel(ym, true)}</strong><button class="btn ghost sm" ${i >= months.length - 1 ? "disabled" : ""} onclick="ui.planMonth='${months[i + 1]}';render()">›</button></div>
    <div class="seg" role="radiogroup" aria-label="Edits apply to"><span class="muted small">Edits apply to</span><button class="${ui.scope === "one" ? "on" : ""}" onclick="ui.scope='one';render()">This month</button><button class="${ui.scope === "on" ? "on" : ""}" onclick="ui.scope='on';render()">This month & after</button></div></div>
  <div class="grid2" style="margin-top:14px">
    <div class="panel"><h2>Money in & bills</h2>
      <div class="line"><span class="l">Paycheck ${E.dateLabel(r.dateA)}</span><span class="r">${payCell(r.dateA, r.payA)}</span></div>
      <div class="line"><span class="l">Paycheck ${E.dateLabel(r.dateB)}</span><span class="r">${payCell(r.dateB, r.payB)}</span></div>
      <div class="line"><span class="l">Bills on the 1st<div class="muted small">car, insurance… every month${r.freed ? " · car paid off: −" + fmt(r.freed) : ""}</div></span><span class="r">${cell(`setPlanValue('bills.on1st',this.value)`, p.bills.on1st, { label: "bills on the 1st" })}</span></div>
      ${r.rent ? `<div class="line"><span class="l">Rent<div class="muted small">${(p.bills.rents || []).filter(x => x.from <= ym && (!x.to || ym <= x.to)).map(x => esc(x.name)).join(" + ")} — edit in Settings</div></span><strong class="r">${fmt(r.rent)}</strong></div>` : ""}
      <div class="line"><span class="l">Mid-month bills<div class="muted small">groceries, gas… every month</div></span><span class="r">${cell(`setPlanValue('bills.on15th',this.value)`, p.bills.on15th, { label: "mid-month bills" })}</span></div>
      <div class="line total"><span class="l">Left after bills</span><span class="r">${fmt(r.avail)}</span></div>
      ${r.bonuses.map(b => `<div class="note"><strong>${esc(b.label)} bonus ${fmt(b.net)}</strong> on ${E.dateLabel(b.date)}: ${b.toCar ? fmt(b.toCar) + " to the car, " : ""}${fmt(b.toEmergency)} emergency, ${fmt(b.toFuture)} future, ${fmt(b.toInvest)} investing. <button class="link" onclick="bonusForm('${b.id}')">Edit</button></div>`).join("")}
    </div>
    <div class="panel"><h2>Where it goes</h2>
      <div class="line"><span class="l">→ Emergency fund<div class="muted small">${eNote}${eCut > 0.5 ? ` · <span class="neg">−${fmt(eCut)} overspending</span>` : ""}</div></span><span class="r">${eOv ? reset("emergency", "emergency") : ""}${cell(`setCell('emergency','emergency','${ym}',this.value)`, sOv ? r.planned.emergency : r.planned.emergency, { ov: eOv, disabled: sOv, label: "emergency fund", neg: r.planned.emergency < 0 })}</span></div>
      ${bucketLines}
      <div class="line"><span class="l">→ Investing${invExtra > 0.5 || invCut > 0.5 ? `<div class="muted small">${invExtra > 0.5 ? "+" + fmt(invExtra) + " freed up" : ""}${invCut > 0.5 ? ` <span class="neg">−${fmt(invCut)} overspending</span>` : ""} = ${fmt(r.invest)}</div>` : ""}</span><span class="r">${E.has(p.invest.overrides, ym) ? reset("invest", "invest") : ""}${cell(`setCell('invest','invest','${ym}',this.value)`, invBase, { ov: E.has(p.invest.overrides, ym), label: "investing" })}</span></div>
      <div class="line total"><span class="l">→ Spending money<div class="muted small" style="font-weight:500">${sOv ? "set by you — the emergency fund takes the difference" : "what's left — or type an amount and the emergency fund adjusts"}</div></span><span class="r">${sOv ? reset("spending", "spending") : ""}${cell(`setCell('spending','spending','${ym}',this.value)`, r.spending, { ov: sOv, label: "spending money", neg: r.spending < 0 })}</span></div>
      ${r.over > 0.5 ? `<div class="note warnnote">You've spent ${fmt(r.spent, true)} — ${fmt(r.over, true)} over. ${r.catchUp > 0.5 ? "This month's 15th paycheck sends less to savings (shown in red) and tops checking back up." : "Next month's 15th paycheck will make up the difference."}</div>` : ""}
      ${r.spending < 0 || r.planned.emergency < 0 ? '<div class="note warnnote">This month is overcommitted — lower something above.</div>' : ""}
      ${r.withdrawals.length ? `<div class="note">Planned from funds this month: ${r.withdrawals.map(w => esc(w.name) + " " + fmt(w.amount) + " (" + esc(fundName(w.bucket)) + ")").join(", ")}</div>` : ""}
    </div></div>
  <div class="section-head"><h2>Month by month</h2><button class="link" onclick="exportPlanCSV()">Download as CSV</button></div>
  <div class="panel table-wrap" style="padding:8px 12px"><table class="table"><thead><tr><th>Month</th><th>Income</th><th>Bills</th><th>Saved</th><th>Spending</th><th>Emergency</th><th>Car left</th></tr></thead><tbody>${table}</tbody></table></div>
  <div class="section-head"><h2>End of plan</h2><span class="muted small">${E.monthLabel(S.months[S.months.length - 1], true)}</span></div>
  <div class="grid3">${funds().map(f => `<div class="panel"><div class="eyebrow">${esc(f.name)}</div><div class="number">${fmt(S.end[f.id])}</div></div>`).join("")}</div>`;
}
function amountTarget(kind, id) {
  if (kind === "spending") { P().spendingOverrides = P().spendingOverrides || {}; return { overrides: P().spendingOverrides }; }
  return kind === "emergency" ? P().emergency : kind === "invest" ? P().invest : P().buckets.find(b => b.id === id);
}
function setCell(kind, id, ym, raw) {
  if (raw === "" || !Number.isFinite(Number(raw))) { render(); return; }
  const v = Math.max(0, Number(raw)), t = amountTarget(kind, id);
  if (ui.scope === "on") {
    if (kind === "emergency" || kind === "spending") { for (const m of S.months) if (m >= ym) t.overrides[m] = v; }
    else {
      // earlier months keep what they had; this becomes the default from here on
      const old = Number(t.monthly) || 0;
      for (const m of S.months) if (m < ym && !E.has(t.overrides, m)) t.overrides[m] = old;
      for (const k of Object.keys(t.overrides)) if (k >= ym) delete t.overrides[k];
      t.monthly = v;
    }
  } else t.overrides[ym] = v;
  if (kind === "spending" && t.overrides) for (const m of Object.keys(t.overrides)) if (E.has(P().emergency.overrides, m) && m >= ym && (ui.scope === "on" || m === ym)) delete P().emergency.overrides[m];
  if (kind === "emergency") for (const m of Object.keys(P().spendingOverrides || {})) if (m === ym || (ui.scope === "on" && m >= ym)) delete P().spendingOverrides[m];
  db.meta.example = false; save("Updated"); render();
}
function clearCell(kind, id, ym) { delete amountTarget(kind, id).overrides[ym]; save("Back to default"); render(); }
function setPlanValue(path, raw) { if (raw === "" || !Number.isFinite(Number(raw))) { render(); return; } setPath(P(), path, Math.max(0, Number(raw))); save("Updated"); render(); }
function setPay(date, raw) {
  if (raw === "" || !Number.isFinite(Number(raw))) { render(); return; }
  if (!S) S = E.simulate(P(), A(), { today: TODAY });
  const v = Math.max(0, Number(raw)), sched = P().pay.schedule, old = E.payOn(P(), date);
  const next = S.paydays.filter(p => p.kind === "pay" && p.date > date).map(p => p.date)[0];
  const upsert = (from, amount) => { const x = sched.find(s => s.from === from); if (x) x.amount = amount; else sched.push({ from, amount }); };
  upsert(date, v);
  if (ui.scope === "one" && next && !sched.some(s => s.from > date && s.from <= next)) upsert(next, old);
  if (ui.scope === "on") P().pay.schedule = sched.filter(s => s.from <= date);
  P().pay.schedule.sort((a, b) => a.from.localeCompare(b.from));
  save("Paycheck updated"); render();
}

// ---------- quick edits from the dashboard ----------
function checkingForm() {
  modal("What's in checking right now?", `<p class="muted">Type the real balance from your bank. folio lines up with it and keeps counting from here.</p><form onsubmit="saveChecking(event)"><label class="field">${esc(P().accounts.checking)}<input name="v" type="number" inputmode="decimal" step=".01" required value="${R.checking.toFixed(2)}"></label><div class="actions"><button class="btn full">Update</button></div></form>`);
}
function adjustTo(id, value) { // a correction is a transaction too, so the ledger still adds up
  const delta = Math.round((value - (R[id] || 0)) * 100) / 100;
  if (Math.abs(delta) >= 0.01) T().push({ id: uid(), date: TODAY, kind: "adjust", from: null, to: id, amount: delta, note: "Balance correction" });
}
function saveChecking(e) { e.preventDefault(); adjustTo("checking", Number(e.target.elements.v.value)); save("Checking updated"); closeModal(); render(); }
function fundForm(id) {
  const f = funds().find(x => x.id === id); if (!f) return;
  const now = nowBal(f);
  modal(esc(f.name), `<p class="muted">Is the real balance in ${esc(f.acct)} different? Type it and every projection updates from here.</p><form onsubmit="saveFund(event,'${id}')"><label class="field">Real balance today<input name="v" type="number" inputmode="decimal" step=".01" required value="${now.toFixed(2)}"></label>
    <div class="actions"><button class="btn">Update balance</button><button type="button" class="btn ghost" onclick="closeModal();purchaseForm('${id}')">Record a purchase instead</button></div></form>
    ${corrections(id).length ? `<p class="muted small" style="margin-top:12px">Past corrections: ${corrections(id).map(a => E.dateLabel(a.date) + " " + (a.amount >= 0 ? "+" : "") + fmt(a.amount)).join(", ")} <button class="link" onclick="clearAdjust('${id}')">Undo all</button></p>` : ""}`);
}
function saveFund(e, id) {
  e.preventDefault(); adjustTo(id, Number(e.target.elements.v.value));
  save("Balance updated"); closeModal(); render();
}
const corrections = id => T().filter(t => t.kind === "adjust" && t.to === id);
function clearAdjust(id) { db.ledger.txns = T().filter(t => !(t.kind === "adjust" && t.to === id)); save("Corrections removed"); closeModal(); render(); }

// ---------- SETTINGS ----------
const getPath = (o, path) => path.split(".").reduce((x, k) => (x == null ? x : x[k]), o);
function setPath(o, path, v) { const ks = path.split("."), last = ks.pop(); const t = ks.reduce((x, k) => x[k], o); t[last] = v; }
function inp(path, label, type, opts) {
  opts = opts || {};
  let v = getPath(P(), path);
  if (type === "pct") v = v == null || v === "" ? "" : +(Number(v) * 100).toFixed(2);
  const htmlType = { money: "number", number: "number", pct: "number", date: "date", month: "month", text: "text" }[type] || "text";
  const step = type === "pct" ? "0.1" : type === "money" ? "0.01" : "";
  return `<label class="field ${opts.full ? "full" : ""}">${label}<input type="${htmlType}" ${step ? `step="${step}"` : ""} ${htmlType === "number" ? 'inputmode="decimal"' : ""} value="${esc(v ?? "")}" placeholder="${esc(opts.ph || "")}" data-path="${path}" data-type="${type}" onchange="setField(this)"></label>`;
}
function setField(el) {
  const type = el.dataset.type, raw = el.value;
  let v = raw;
  if (type === "money" || type === "number") v = raw === "" ? (el.dataset.path.match(/\.(goal|cap)$/) ? null : 0) : Number(raw);
  if (type === "pct") v = raw === "" ? null : Number(raw) / 100;
  setPath(P(), el.dataset.path, v);
  if (db.meta.example) db.meta.example = false;
  save("Saved");
}
function listAdd(path, item) { getPath(P(), path).push(item); save(); render(); }
function listDel(path, i) { if (!confirm("Remove this row?")) return; getPath(P(), path).splice(i, 1); save(); render(); }
function overspendOrder() {
  const all = ["toys", "travel", "emergency", "future", "invest", ...P().buckets.map(b => b.id)].filter((v, i, a) => a.indexOf(v) === i && (v === "emergency" || v === "invest" || P().buckets.some(b => b.id === v)));
  const cur = (P().overspendOrder || []).filter(id => all.includes(id));
  return [...cur, ...all.filter(id => !cur.includes(id))];
}
function moveOrder(i, d) { const o = overspendOrder(); [o[i], o[i + d]] = [o[i + d], o[i]]; P().overspendOrder = o; save("Order saved"); render(); }
function addBucket() {
  const name = prompt("Name for the new bucket (e.g. Pets, Gifts, House)"); if (!name) return;
  P().buckets.push({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" + uid().slice(0, 3), name: name.trim(), monthly: 0, overrides: {}, start: 0 });
  save("Bucket added"); render();
}
function settingsView() {
  const p = P();
  const sec = (title, body, open) => `<details class="panel settings-section" ${open ? "open" : ""}><summary>${title}</summary><div style="margin-top:14px">${body}</div></details>`;
  const rows = (path, cols, cells, addItem, addLabel) => getPath(p, path).map((x, i) => `<div class="row-grid" style="--cols:${cols} 36px">${cells(i)}<button class="x" title="Remove" onclick="listDel('${path}',${i})">×</button></div>`).join("") + `<div class="actions"><button class="btn ghost sm" onclick='listAdd("${path}",${JSON.stringify(addItem)})'>${addLabel}</button></div>`;
  const overflowOpts = b => p.buckets.filter(x => x.id !== b.id).map(x => `<option value="${esc(x.id)}" ${x.id === (b.overflowTo || "future") ? "selected" : ""}>${esc(x.name)}</option>`).join("");
  return `<div class="section-head" style="margin-top:0"><div><h1>Settings</h1><div class="muted">Everything the plan is built from. Changes save as you go.</div></div><button class="btn ghost sm" onclick="go('today')">Done</button></div>
  ${sec("Import or back up", `<div class="actions" style="margin-top:0"><button class="btn" onclick="$('fileSheet').click()">Import spreadsheet (.xlsx / .csv)</button><button class="btn alt" onclick="exportBackup()">Export backup</button><button class="btn ghost" onclick="$('fileBackup').click()">Restore backup</button></div>
    <div class="note">Importing your budget Sheet replaces the plan numbers (pay, bills, buckets, bonuses…) but keeps everything you've logged — spending, purchases and checked-off paydays. Your data never leaves this device; export a backup now and then.</div>`, true)}
  ${sec("Accounts", `<div class="form-grid">${inp("accounts.emergency", "Where paychecks land (emergency fund)", "text")}${inp("accounts.checking", "Spending account", "text")}${inp("accounts.buckets", "Savings buckets account", "text")}${inp("accounts.card", "Card that pays the bills", "text")}${inp("accounts.invest", "Investing account", "text")}</div>`)}
  ${sec("Paychecks", `<p class="muted">Paid on the 15th and the last day of each month. Add a row when the amount changes.</p>${rows("pay.schedule", "1fr 1fr", i => inp(`pay.schedule.${i}.from`, "Starting", "date") + inp(`pay.schedule.${i}.amount`, "Each paycheck", "money"), { from: TODAY, amount: 0 }, "+ Pay change")}`)}
  ${sec("Bills & rent", `<div class="form-grid">${inp("bills.on1st", "Due on the 1st, not counting rent (car payment, insurance…)", "money")}${inp("bills.on15th", "Mid-month (groceries, gas…)", "money")}</div>
    <h3 style="margin:16px 0 8px">Rent</h3><p class="muted small">Overlapping months (moving) just mean two rents in that month.</p>${rows("bills.rents", "1.2fr 1fr 1fr 1fr", i => inp(`bills.rents.${i}.name`, "Place", "text") + inp(`bills.rents.${i}.amount`, "Rent", "money") + inp(`bills.rents.${i}.from`, "From", "month") + inp(`bills.rents.${i}.to`, "Through", "month"), { name: "Rent", amount: 0, from: p.startMonth, to: "" }, "+ Rent")}`)}
  ${sec("Car loan", `<div class="form-grid">${inp("car.balance", "Payoff balance at plan start", "money")}${inp("car.rate", "Interest rate %", "pct")}${inp("car.payment", "Monthly payment (part of the bills on the 1st)", "money")}</div>`)}
  ${sec("Bonus", `<div class="form-grid">${inp("bonus.base", "Bonus per quarter at 100% (before tax)", "money")}${inp("bonus.attainment", "Expected attainment %", "pct")}${inp("bonus.netPct", "Take-home % after taxes & 401(k)", "pct")}</div>
    <h3 style="margin:16px 0 8px">After the car is paid off, split each bonus</h3><div class="form-grid">${inp("bonus.split.emergency", "Emergency fund %", "pct")}${inp("bonus.split.future", "Future fund %", "pct")}${inp("bonus.split.invest", "Investing %", "pct")}</div>
    <h3 style="margin:16px 0 8px">Payouts</h3>${rows("bonus.payouts", "1fr 1.3fr", i => inp(`bonus.payouts.${i}.date`, "Paid on", "date") + inp(`bonus.payouts.${i}.label`, "Label", "text"), { id: uid(), date: TODAY, label: "Quarterly", attainment: null, actualNet: null }, "+ Payout")}`)}
  ${sec("Emergency fund", `<div class="form-grid">${inp("emergency.goal", "Goal", "money")}${inp("emergency.before", "Monthly amount until the step-down", "money")}${inp("emergency.stepDown", "Step down once it reaches", "money")}${inp("emergency.after", "Monthly amount after the step-down", "money")}${inp("emergency.redirectToFuture", "Share of the difference that goes to the Future fund %", "pct")}${inp("emergency.start", "Balance at plan start", "money")}</div><p class="muted small">The rest of the difference goes to investing. Contributions stop once the goal is reached.</p>`)}
  ${sec("Savings buckets", p.buckets.map((b, i) => `<div class="panel" style="background:var(--soft);box-shadow:none"><div class="form-grid">${inp(`buckets.${i}.name`, "Name", "text")}${inp(`buckets.${i}.monthly`, "Every month", "money")}${inp(`buckets.${i}.goal`, "Goal (optional)", "money", { ph: "none" })}${inp(`buckets.${i}.cap`, "Cap — stop filling at (optional)", "money", { ph: "none" })}
    ${Number(b.cap) > 0 ? `<label class="field">Once full, send its money to<select onchange="P().buckets[${i}].overflowTo=this.value;save('Saved')">${overflowOpts(b)}</select></label>` : ""}${inp(`buckets.${i}.start`, "Balance at plan start", "money")}</div>
    <div class="actions"><button class="btn danger sm" onclick="listDel('buckets',${i})">Remove bucket</button>${Object.keys(b.overrides || {}).length ? `<span class="muted small">${Object.keys(b.overrides).length} month(s) set differently — change them on the Plan tab</span>` : ""}</div></div>`).join("") + `<div class="actions"><button class="btn ghost sm" onclick="addBucket()">+ Bucket</button></div>`)}
  ${sec("When you overspend", `<p class="muted">If a month's spending goes over plan, the next 15th paycheck sends less to savings — in this order — and tops checking back up. Anything left over comes out of the emergency fund.</p>${overspendOrder().map((id, i, arr) => `<div class="line"><span class="l"><strong>${i + 1}.</strong> ${esc(fundName(id))}</span><span class="r"><button class="btn ghost sm" ${i === 0 ? "disabled" : ""} onclick="moveOrder(${i},-1)">↑</button> <button class="btn ghost sm" ${i === arr.length - 1 ? "disabled" : ""} onclick="moveOrder(${i},1)">↓</button></span></div>`).join("")}`)}
  ${sec("Investing", `<div class="form-grid">${inp("invest.monthly", "Every month (on top of freed-up car payment)", "money")}${inp("invest.start", "Balance at plan start", "money")}</div>`)}
  ${sec("Spending & checking", `<div class="form-grid">${inp("checking.start", "Checking balance", "money")}${inp("checking.asOf", "…on this date (before that day's transfer)", "date")}${inp("checking.expectedUse", "Share of spending money you expect to use %", "pct")}</div><p class="muted small">Update the balance whenever you want to line the app up with your bank.</p>`)}
  ${sec("Plan range", `<div class="form-grid">${inp("startMonth", "First budget month", "month")}${inp("months", "Number of months", "number")}</div><p class="muted small">A budget month starts with the last paycheck of the month before.</p>`)}
  ${sec("Erase", `<p class="muted">Removes everything folio saved in this browser. Export a backup first if you might want it back.</p><button class="btn danger" onclick="eraseAll()">Erase all data on this device</button>`)}`;
}

// ---------- import / export ----------
function download(name, content, type) { const url = URL.createObjectURL(new Blob([content], { type })), a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1500); }
function exportBackup() { download("folio-backup-" + TODAY + ".json", JSON.stringify({ format: "folio-v4", exported: TODAY, db }, null, 2), "application/json"); toast("Backup downloaded"); }
function exportPlanCSV() {
  const head = ["Month", "Paychecks", "Bills", "Emergency", ...P().buckets.map(b => b.name), "Investing", "Spending", "Emergency balance", "Car left"];
  const lines = S.rows.map(r => [r.ym, r.income, r.bills, r.emergency, ...P().buckets.map(b => r.contrib[b.id] || 0), r.invest, r.spending, r.end.emergency, r.car].map((v, i) => (i ? Math.round(v) : v)));
  download("folio-plan.csv", [head, ...lines].map(r => r.map(x => '"' + String(x).replace(/"/g, '""') + '"').join(",")).join("\n"), "text/csv");
}
function eraseAll() { if (!confirm("Erase all folio data on this device? This can't be undone.")) return; localStorage.removeItem(KEY); localStorage.removeItem(OLD_KEY); db = null; render(); }
async function onBackupFile(e) {
  const file = e.target.files[0]; e.target.value = ""; if (!file) return;
  try {
    const j = JSON.parse(await file.text());
    if (!["folio-v3", "folio-v4"].includes(j.format) || !j.db) throw Error("This isn't a folio backup.");
    if (db && !confirm("Replace everything on this device with this backup?")) return;
    db = normalize(j.db); save("Backup restored"); go("today");
  } catch (err) { alert("Couldn't restore: " + err.message); }
}
let XLSXPromise = null;
function loadXLSX() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return (XLSXPromise = XLSXPromise || new Promise((res, rej) => {
    const s = document.createElement("script"); s.src = "vendor/xlsx.full.min.js";
    s.onload = () => res(window.XLSX); s.onerror = () => { XLSXPromise = null; rej(Error("Couldn\x27t load the Excel reader. Try again, or export the Inputs tab as .csv instead.")); };
    document.head.appendChild(s);
  }));
}
let pendingImport = null;
async function onSheetFile(e) {
  const file = e.target.files[0]; e.target.value = ""; if (!file) return;
  try {
    const base = db ? JSON.parse(JSON.stringify(db.plan)) : I.blankPlan(E.addMonths(TODAY.slice(0, 7), 1));
    const ext = file.name.split(".").pop().toLowerCase();
    let res;
    if (ext === "csv") res = I.fromCSV(await file.text(), file.name, base);
    else { const X = await loadXLSX(); res = I.fromWorkbook(X, X.read(await file.arrayBuffer(), { type: "array", cellFormula: true, sheetStubs: true }), base); }
    if (!res.found.length) throw Error("Nothing recognisable was found. Use the .xlsx download of your budget Sheet, or a .csv of its Inputs tab.");
    pendingImport = res.plan;
    const sim = E.simulate(res.plan, db ? AV : {}, { today: TODAY }), r0 = sim.rows.find(r => r.ym >= E.ymOf(TODAY)) || sim.rows[0];
    modal("Review your import", `<p class="muted">Found in <strong>${esc(file.name)}</strong>:</p><div>${res.found.map(f => `<span class="pill" style="margin:0 6px 6px 0">${esc(f)}</span>`).join("")}</div>
      ${(res.warnings || []).map(w => `<div class="note warnnote" role="alert">${esc(w)}</div>`).join("")}
      <div class="panel" style="margin-top:12px;background:var(--soft);box-shadow:none">
        <div class="kv"><span>Plan</span><strong>${E.monthLabel(sim.months[0])} – ${E.monthLabel(sim.months[sim.months.length - 1])}</strong></div>
        <div class="kv"><span>Spending money in ${E.monthLabel(r0.ym)}</span><strong>${fmt(r0.spending)}</strong></div>
        <div class="kv"><span>Emergency fund at the end</span><strong>${fmt(sim.end.emergency)}</strong></div>
        <div class="kv"><span>Car paid off</span><strong>${sim.carPaidOn ? E.dateLabel(sim.carPaidOn) : "—"}</strong></div></div>
      <p class="muted small">${db ? "Your logged spending, purchases and checked-off paydays stay as they are." : ""} You can fine-tune anything afterwards in Settings or on the Plan tab.</p>
      <div class="actions"><button class="btn" onclick="applyImport()">Use this plan</button><button class="btn ghost" onclick="closeModal()">Cancel</button></div>`);
  } catch (err) { alert("Import couldn't finish: " + err.message); }
}
function applyImport() {
  if (!pendingImport) return;
  if (!db) db = newDb(pendingImport); else { db.plan = pendingImport; db.meta.example = false; }
  db = normalize(db); pendingImport = null; save("Plan imported"); closeModal(); go("today");
}

// ---------- boot ----------
render();
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
