"""Builds sample-budget.xlsx: same tab layout as the real budget Sheet, made-up numbers.

Run it again if the layout of the Sheet changes:  python tests/fixtures/make_sample_budget.py

openpyxl writes formulas without a saved value, but Excel and Google Sheets always save one, so after writing the
file this script puts the calculated value next to every formula (see CACHED below) to make the fixture look like a
real export. It fails if a formula is left without one.
"""
import re
import zipfile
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
INPUT_ROWS = [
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
]
for row in INPUT_ROWS:
    inp.append(row)

# ---- saved values for every formula, calculated from the same inputs (Fund Balances rows 2 and 5 are empty = 0)
IN = {f"B{n}": row[1] for n, row in enumerate(INPUT_ROWS, 1)}
CACHED = {("Inputs", "B6"): IN["B25"]}
for i, c in enumerate(COLS):
    r9 = [1000, 600][i] if i < 2 else (0 if 0 >= IN["B14"] else IN["B22"] if 0 >= IN["B21"] else IN["B20"])
    future_base = 200 if i == 0 else 150 if i == 1 else 300
    toys_base = 120 if i == 1 else 150
    r12 = toys_base if i == 0 else min(toys_base, max(0, IN["B27"] - 0))
    r10, r13, r14 = (200 if i == 1 else 300), (250 if i == 0 else 100), 0
    r11 = future_base if i == 0 else future_base + (IN["B20"] - r9) * IN["B23"] + (toys_base - r12)
    if i >= 2:
        CACHED[("Monthly Plan", c + "9")] = r9
    if i >= 1:
        CACHED[("Monthly Plan", c + "11")] = r11
        CACHED[("Monthly Plan", c + "12")] = r12
    CACHED[("Monthly Plan", c + "14")] = r14
    CACHED[("Monthly Plan", c + "15")] = 0 - (r9 + r10 + r11 + r12 + r13 + r14)
for n in range(2, 6):
    CACHED[("Bonuses & Car", f"C{n}")] = IN["B12"]


def save_with_cached_values():
    wb.save(OUT)
    names = wb.sheetnames
    tmp = OUT.with_suffix(".tmp")
    done = set()
    with zipfile.ZipFile(OUT) as zin, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            m = re.fullmatch(r"xl/worksheets/sheet(\d+)\.xml", item.filename)
            if m:
                sheet = names[int(m.group(1)) - 1]

                def fill(mm):
                    key = (sheet, mm.group(1))
                    if key not in CACHED:
                        raise SystemExit(f"formula without a saved value: {key}")
                    done.add(key)
                    return f'<c r="{mm.group(1)}"{mm.group(2)}><f>{mm.group(3)}</f><v>{CACHED[key]}</v></c>'

                data = re.sub(r'<c r="([A-Z]+\d+)"([^>]*)><f>(.*?)</f><v\s*/?>(?:</v>)?</c>', fill, data.decode("utf-8")).encode("utf-8")
            zout.writestr(item, data)
    tmp.replace(OUT)
    unused = set(CACHED) - done
    if unused:
        raise SystemExit(f"saved values given for cells with no formula: {sorted(unused)}")


save_with_cached_values()
print("wrote", OUT)
