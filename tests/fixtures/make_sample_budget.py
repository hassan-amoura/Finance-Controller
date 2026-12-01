"""Builds sample-budget.xlsx: same tab layout as the real budget Sheet, made-up numbers.

Run it again if the layout of the Sheet changes:  python tests/fixtures/make_sample_budget.py
"""
from datetime import date
from pathlib import Path

from openpyxl import Workbook

OUT = Path(__file__).with_name("sample-budget.xlsx")
MONTHS = [date(2026 + (11 + i) // 12, (11 + i) % 12 + 1, 1) for i in range(13)]  # Dec 2026 .. Dec 2027
COLS = "BCDEFGHIJKLMN"

wb = Workbook()
wb.remove(wb.active)

# Monthly Plan -- Future and Toys are formulas in the real Sheet, so they are here too
mp = wb.create_sheet("Monthly Plan")
mp["A1"] = "Budget month"
for c, m in zip(COLS, MONTHS):
    mp[c + "1"] = m
    mp[c + "1"].number_format = "mmm yyyy"
mp["O1"] = "13-month total"
mp["A9"] = "→ Emergency fund (steps down, stops at goal)"
mp["A10"] = "→ Travel fund"
mp["A11"] = "→ Future fund (ring, wedding, honeymoon)"
mp["A12"] = "→ Toys & big purchases (capped)"
mp["A13"] = "→ Must-pay fund (car, vet, registration)"
mp["A14"] = "→ Investing (freed car payment + emergency step-down)"
mp["A15"] = "→ Spending money"
for i, c in enumerate(COLS):
    prev = COLS[i - 1] if i else None
    mp[c + "9"] = [1000, 600][i] if i < 2 else f"=IF('Fund Balances'!{prev}2>=Inputs!$B$14,0,IF('Fund Balances'!{prev}2>=Inputs!$B$21,Inputs!$B$22,Inputs!$B$20))"
    mp[c + "10"] = 200 if i == 1 else 300
    future_base = 200 if i == 0 else 150 if i == 1 else 300
    toys_base = 120 if i == 1 else 150
    mp[c + "11"] = future_base if i == 0 else f"={future_base}+(Inputs!$B$20-{c}9)*Inputs!$B$23+({toys_base}-{c}12)"
    mp[c + "12"] = toys_base if i == 0 else f"=MIN({toys_base},MAX(0,Inputs!$B$27-'Fund Balances'!{prev}5))"
    mp[c + "13"] = 250 if i == 0 else 100
    mp[c + "14"] = f"={c}7"
    mp[c + "15"] = f"={c}8-SUM({c}9:{c}14)"

# Transfers -- only the header row matters (account names)
tr = wb.create_sheet("Transfers")
tr["A1"] = "Every paycheck lands in your Zenith HYSA."
for col, text in zip("ABCDEFGHI", ["Payday", "Budget month", "Which check", "Paycheck (into Zenith)", "→ Pay Acme card (bills)",
                                    "→ Acme checking (spending)", "→ Acme HYSA buckets", "→ Investing", "Stays in Zenith (+) / from Zenith (−)"]):
    tr[col + "6"] = text

sa = wb.create_sheet("Spending Account")
sa["A1"], sa["B1"] = "Checking balance today (Nov 30)", 500

fb = wb.create_sheet("Fund Balances")
fb["A1"] = "Fund (end of month)"
fb["A10"] = "Planned withdrawals — type what you take out"
fb["A11"] = "Withdrawal"
fb["A12"] = "Travel (summer trip, holiday travel)"
fb["A13"] = "Toys & big purchases"
fb["A14"] = "Must-pay (registration, repairs, vet)"
for i, (c, m) in enumerate(zip(COLS, MONTHS)):
    fb[c + "11"] = m
    fb[c + "12"] = 1500 if m == date(2027, 7, 1) else 0
    fb[c + "13"] = 0
    fb[c + "14"] = 150 if m == date(2027, 1, 1) else 0

bc = wb.create_sheet("Bonuses & Car")
bc.append(["Payout date", "Quarter", "Attainment", "Take-home"])
for d, label in [(date(2027, 1, 31), "Q4 (Nov–Jan)"), (date(2027, 4, 30), "Q1 (Feb–Apr)"),
                 (date(2027, 7, 31), "Q2 (May–Jul)"), (date(2027, 10, 31), "Q3 (Aug–Oct)")]:
    bc.append([d, label, "=Inputs!$B$12"])
bc.append(["Total"])

inp = wb.create_sheet("Inputs")
for row in [
    ("Input", "Amount", "Notes"),
    ("Paycheck — Nov 30 & Dec 2026", 3100),
    ("Paycheck — Jan 2027 onward", 3000),
    ("Fixed bills per month", 3000),
    ("Paid on the 1st", 2500),
    ("January old-rent overlap (one time)", "=B25"),
    ("Car registration (January)", 150),
    ("Car payoff balance (Nov 30, 2026)", 9000),
    ("Car interest rate", 0.069),
    ("Monthly car payment", 300),
    ("Bonus per quarter at 100% (before tax)", 8000),
    ("Expected attainment", 0.8),
    ("Bonus take-home after taxes & 401(k)", 0.6),
    ("Emergency fund goal", 12000),
    ("Future fund goal", 30000),
    ("Bonus left over → Investing", 0.25),
    ("Bonus left over → Emergency fund", 0.5),
    ("Bonus left over → Future fund", 0.25),
    ("Checking cushion", 0),
    ("Emergency monthly — until step-down", 800),
    ("Emergency step-down point", 7000),
    ("Emergency monthly — after step-down", 500),
    ("Redirected emergency money → Future fund", 0.5),
    ("Share of spending money you expect to use", 0.85),
    ("Current rent (old place, through January)", 1000),
    ("New rent (from January 2027)", 1600),
    ("Toys & big purchases cap", 1200),
]:
    inp.append(row)

wb.save(OUT)
print("wrote", OUT)
