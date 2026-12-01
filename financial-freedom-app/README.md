# folio. — your money plan, on your phone

A private, installable web app (no build step, no accounts, no tracking). Built around a payday-by-payday plan:

- **Today** – checking balance, spending money left this month, the next payday's transfers, every fund at a glance.
- **Paydays** – exactly what to send where on each paycheck and bonus; tick it off when done.
- **Spend** – log spending from checking, or move leftovers into a bucket.
- **Goals** – emergency fund, buckets (with caps), investing, car payoff and bonus checks. Record purchases or plan withdrawals.
- **Plan** – works like the spreadsheet: every number in a box is editable (paychecks, bills, each bucket, investing, even spending money) for one month or from then on, and everything downstream recalculates.
- **Overspending** flows through automatically: go over a month's spending and the next 15th paycheck sends less to savings (in the order you choose in Settings) and tops checking back up. Underspending stays in checking.
- Tap any balance on Today or Goals to type the real number from your bank; projections continue from there.
- **Settings** – every assumption, plus import / backup / restore.

## Import your budget spreadsheet
Settings → **Import spreadsheet** and choose the `.xlsx` download of the budget Sheet (or a `.csv` of its Inputs tab).
folio reads the Inputs, Monthly Plan, Bonuses & Car, Fund Balances, Transfers and Spending Account tabs, shows what it found, and only applies it when you tap **Use this plan**. Re-importing later replaces plan numbers but keeps what you've logged.

## Deploy (GitHub Pages)
Replace the contents of `financial-freedom-app/` with these files (you can delete the old `folio.html` and `folio2.js`). The existing Pages workflow publishes that folder. On iPhone: open the site in Safari → Share → Add to Home Screen.

## Privacy
Your numbers live only in this browser's storage on your device. **Never commit your spreadsheet or backup `.json` files to the repo** — the repo is public. Export a backup now and then (Settings → Export backup); browser storage doesn't sync between devices.

Planning estimates only — not financial or tax advice.

`vendor/xlsx.full.min.js` is SheetJS Community Edition (Apache-2.0, see `vendor/xlsx-LICENSE.txt`), bundled so imports work offline.
