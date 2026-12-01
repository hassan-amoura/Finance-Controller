# folio. — your money plan, on your phone

A private, installable web app (no build step, no accounts, no tracking). It works like a spreadsheet: every number is either something you typed or something calculated from what you typed, so change an input and everything that depends on it updates.

**Real money vs. the budget.** folio tracks real accounts with real balances: the HYSA where paychecks land (whatever stays in it *is* the emergency fund), checking, and the savings buckets (Travel, Future fund, Toys & big purchases, Must-pay, Investing). Balances are never stored — each is its starting balance plus transfers in minus transfers out. The plan is the target you compare against, and the screens label which is which: **In the bank** (real) and **Budget** (the plan).

- **Today** – checking in the bank, with the spending log inside the green box (newest first, tap a line to edit or delete); the budget for the month; the next payday and its transfers (every amount editable); every account at a glance.
- **Paydays** – when a paycheck's date arrives, folio asks if it landed. Tap **I got paid** and the check is added to the HYSA; then **Send** each transfer (bills, spending, buckets, investing) and it moves out of the HYSA into where it went, so the screen matches your bank. What's left is what stays. You decide on the spot how much goes to spending.
- **Plan** – the budget, month by month: every number in a box is editable for one month or from then on. **Goals** (funds, caps, car loan, bonuses, planned purchases) is the second view on this tab.
- **Projections** – a sandbox. Type money you expect (a bonus, say) and where you'd put it, and see what every account would look like. Nothing real changes until you press **Apply**, which adds it to your plan as expected money on Paydays.
- **More** – **Reports**, **Partner** (coming soon) and **Settings**.
- **Months** are calendar months. On the 1st, the finished month is saved as a read-only snapshot; the new month starts from the real balances with an empty spending log. Flip back through old months in Reports to see the dashboard as it was. A paycheck dated Nov 30 belongs to November.
- **Corrections** – tap any balance to type the real number from your bank. That is recorded as a correction, so the books still add up.
- **Overspending** flows through automatically: go over a month's spending and the next 15th paycheck sends less to savings (in the order you choose in Settings) and tops checking back up.

## Import your budget spreadsheet
Settings → **Import spreadsheet** and choose the `.xlsx` download of the budget Sheet (or a `.csv` of its Inputs tab).
folio reads the Inputs, Monthly Plan, Bonuses & Car, Fund Balances, Transfers and Spending Account tabs, shows what it found, and only applies it when you tap **Use this plan**. Re-importing later replaces plan numbers but keeps everything in the ledger, your snapshots and your scenarios. The spreadsheet doesn't carry bank balances, so tap each account on Today once to enter the real balance. If the file has formulas with no saved value (typical of a file built by a script, not exported from Excel or Sheets), folio says so on the review screen and skips them instead of importing zeros.

## Deploy (GitHub Pages)
The Pages workflow publishes the `financial-freedom-app/` folder, so only the app is published — `tests/` stays out of the site. On iPhone: open the site in Safari → Share → Add to Home Screen.

## Privacy
Your numbers live only in this browser's storage on your device; nothing is sent anywhere (the tests check that). **Never commit your spreadsheet or backup `.json` files to the repo** — the repo is public. Export a backup now and then (Settings → Export backup; it carries the ledger, snapshots and scenarios, and older folio backups still restore); browser storage doesn't sync between devices.

Planning estimates only — not financial or tax advice.

`vendor/xlsx.full.min.js` is SheetJS Community Edition (Apache-2.0, see `vendor/xlsx-LICENSE.txt`), bundled so imports work offline.
