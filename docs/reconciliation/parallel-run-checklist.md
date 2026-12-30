# Parallel-Run Reconciliation Checklist (1–2 Weeks)

Before retiring the Google Sheets workbook, run **Finance Tracker** in parallel with Google Sheets for **7–14 days** of real daily usage. Do not retire the spreadsheet until every sign-off gate below passes with zero unexplained discrepancies.

---

## Phase 1: Day 0 — Baseline Cutover Verification

1. **Freeze & import the latest workbook snapshot:**
   - Export `Accounts.csv`, `Goals.csv`, `Transactions.csv`, and `Dashboard.csv` (with 2-decimal USD formatting `$#,##0.00`).
   - Run `python manage.py import_workbook <dir> --dry-run` and review all warnings/counts.
   - Run `python manage.py import_workbook <dir>` to commit into production PostgreSQL.
2. **Verify exact Day 0 parity** (using the same USD/COP reference rate in both tools):
   - [ ] **Net Worth (COP)** matches to the exact peso/cent.
   - [ ] **COP Total** and **USD Total** match exactly.
   - [ ] **Available COP** matches exactly.
   - [ ] **Every Account balance** (all active and zero-balance historical accounts) matches on the `Accounts` view.
   - [ ] **Every Goal** (`Reserved`, `Spent`, `Progress`, `Remaining`, `%`, `Req. Monthly`) matches on the `Goals` view and Dashboard `Goals` card.
   - [ ] **Dashboard `Health` badge** reads `OK` (all 10 integrity checks + category reconciliations pass).
3. **Run initial backup & verify restore:**
   - [ ] Create an encrypted backup (`./scripts/backup_db.sh`).
   - [ ] Verify round-trip restore in a scratch DB (`./scripts/restore_db.sh --verify-scratch ...`).
   - [ ] Copy the encrypted `.dump.gpg` + `.sha256` to off-site storage.
4. **Install PWA on phone/tablet:**
   - [ ] Install to home screen over HTTPS.
   - [ ] Verify login, Quick-Log FAB (`+`), and read-only offline banner when airplane mode is toggled.

---

## Phase 2: Daily Dual-Entry Protocol (Days 1–14)

For every real transaction during the parallel run:
1. Log the transaction first in **Finance Tracker** (via Quick-Log `+` on mobile or desktop).
2. Log the identical transaction in **Google Sheets**.
3. Pay special attention to:
   - **New USD transactions:** Confirm the auto-locked `Transaction FX Rate` in the app matches what you record in Sheets.
   - **FX conversion transfers (COP ↔ USD):** Use the app's **FX Transfer** flow so both legs share the same `Transfer ID` and locked `fx_rate`, and verify `Health` stays `OK`.
   - **Goal-tagged direct spending** (e.g., paying a goal expense directly from `PiBank`): Verify `Reserved` decreases and `Spent` increases without double-counting `Progress`.
   - **Lending (`Lend` / `Return`):** Verify balances update without inflating Income or Expenses.

---

## Phase 3: End-of-Week Reconciliation (Day 7 & Day 14)

Temporarily align the USD/COP valuation rate in both tools (using the app's manual FX override or comparing at the same live rate) and fill in the table:

| Metric | Google Sheets | Finance Tracker | Difference (Must be `0`) |
| --- | --- | --- | --- |
| Net Worth (COP) | | | |
| COP Total | | | |
| USD Total | | | |
| Available COP | | | |
| Period Income (This Month) | | | |
| Period Expenses (This Month) | | | |
| Period Savings & Savings Rate | | | |
| Active Goals: Reserved / Spent / Remaining | | | |
| Health Status | `OK` | `OK` | |

If any difference is non-zero:
1. Check `Health` modal for any failing integrity check (e.g., unmatched `Transfer ID`, account-currency mismatch, duplicate entry).
2. Compare transaction counts for the period (`Transactions` page vs. Sheets filter).
3. Fix the entry error or log a bug before proceeding—never adjust expected numbers to force parity.

---

## Phase 4: Final Cutover Sign-Off (Retiring Google Sheets)

Retire Google Sheets only when **all** boxes are checked:

- [ ] **14 consecutive days** (or at least 7 days with a full week of real expenses, income, transfers, and at least one USD/FX or goal transaction) reconciled with **0 discrepancy**.
- [ ] **Mobile PWA daily logging** feels fast and reliable on phone/tablet.
- [ ] **Automated/scheduled encrypted backups** are running and at least one **scratch-DB restore test** passed on a real production backup.
- [ ] **In-app Export** (`Export JSON` and `Export CSV (.zip)`) tested from the production URL and verified readable.
- [ ] **Final archival copy** of the Google Sheets workbook saved as read-only archive before stopping dual entry.
