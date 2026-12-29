# ADR-001: Milestone 0 — Product, Accounting & Architecture Decisions

**Status:** Approved  
**Date:** 2026-12-29  
**Product Owner:** Matías  
**References:** `SPEC.md`, `GEMINI.md`

This record locks all open Milestone 0 decisions resolved during the `/grill-me` requirements interview prior to Milestone 1 planning and implementation.

---

## Confirmed Decisions

### 1. Technology Stack
Approve the preferred stack defined in `GEMINI.md`:
- **Frontend:** React + TypeScript + Vite + Tailwind CSS + TanStack Query.
- **Backend:** Python + Django + Django REST Framework.
- **Database:** PostgreSQL.
- **Testing:** `pytest` + `pytest-django` (backend); `Vitest` + React Testing Library (frontend); Playwright (E2E when configured).
- **Linting & Formatting:** `ruff` (backend); ESLint + Prettier + `tsc` (frontend).

### 2. USD Transaction FX Handling (`SPEC.md` §10.1)
- **Historical imported rows with blank `Transaction FX Rate`:** Import with `Transaction FX Rate = null` (do not silently invent or backfill rates). Dynamically compute `COP Equivalent` using the current live/reference USD/COP rate until the owner manually enters and locks the actual historical rate in the UI.
- **New USD transactions created in the app:** Going forward, whenever a new USD transaction is created, the app must **auto-fetch and lock the current live/reference USD/COP rate by default** (editable by the user before saving), so future historical entries never float when the live rate changes.
- **Visibility:** Track and display the count of USD transactions missing a locked FX rate as an informational metric (matching the workbook's Dashboard indicator).

### 3. Lending, Borrowing & Historical Row Fidelity
- Keep `Lend` and `Return` as distinct transaction types alongside `Transfer`.
- All three (`Transfer`, `Lend`, `Return`) are excluded from cash-flow Income, Expenses, Period Savings, and Savings Rate, and adjust account balances identically (`From Account -= Amount`, `To Account += Amount`).
- Allow `Lend` and `Return` on both `Money Lent` (Receivable) and `Money Borrowed` (Liability) accounts.
- Preserve historical rows faithfully during import without rewriting their transaction type (e.g., a historical repayment logged as `Transfer` remains `Transfer`).

### 4. Goals Display Currency, `Req. Monthly`, and Import Whitespace
- **Display currency:**
  - Dashboard `Goals` widget converts USD goals to COP using the current live/reference USD/COP rate (matching the workbook Dashboard).
  - The dedicated `Goals` view displays each goal in its native currency (`COP` or `USD`).
- **`Req. Monthly` calculation & rounding:**
  - Compute remaining months inclusively from the current calendar month through the deadline calendar month:  
    `months = max(1, (deadline.year - today.year) * 12 + (deadline.month - today.month) + 1)`
  - Compute `Req. Monthly = Remaining / months` (or `0` when `Remaining <= 0`).
  - Standardize rounding to **2 decimal places using Python `Decimal` with `ROUND_HALF_UP`**.
- **Whitespace normalization on import:** Trim leading and trailing whitespace on Account, Goal, and Category names during CSV import and record a warning in the import report.

### 5. Dashboard `Health` Badge & Integrity Checks
- Implement all **10 workbook integrity checks** plus Expense and Income category reconciliations in the authoritative backend domain layer:
  1. Unmatched FX / Split Transfers
  2. Account–Currency Mismatches
  3. Missing Required Fields
  4. Invalid Amounts / FX Rates
  5. Unknown Accounts
  6. Unknown Goals
  7. Self-Transfers
  8. Potential Duplicate Transactions
  9. Duplicate Goal Allocation (FX Pairs)
  10. Invalid Goal Targets / Currencies
- The top-bar `Health` badge displays `OK` when all 10 integrity checks and category reconciliations pass, and `WARNING` if any fail.
- Clicking the `Health` badge displays the full check-by-check breakdown plus the informational count of USD transactions missing a locked FX rate (missing FX rates alone do not flip `Health` to `WARNING`).

### 6. Account Net Worth Inclusion & `Net Worth Evolution`
- Add an `include_in_net_worth` boolean field to `Account`, imported from the `Net Worth` (`Yes`/`No`) column of `Accounts.csv`.
- Compute `Net Worth Evolution` (monthly series) to match the workbook: value each month's ending USD balance at the current live/reference USD/COP rate.

### 7. Live USD/COP FX Provider, Caching, Fallback & Override (`SPEC.md` §10.2)
- **Primary provider:** Free no-key market FX API (`open.er-api.com`).
- **Fallback provider:** Colombia official TRM API (`datos.gov.co`).
- **Caching:** Store fetched rates in PostgreSQL with a **4-hour TTL**, plus a manual refresh action.
- **Outage behavior:** If all external providers fail, fall back to the last stored rate in PostgreSQL and surface a visible stale-rate indicator with the last-updated timestamp.
- **Manual override:** Allow the owner to set and clear an explicit manual USD/COP valuation override in the UI.

### 8. Exposure & Authentication (`SPEC.md` §10.3)
- **Exposure:** Internet-accessible over HTTPS so the mobile/tablet PWA works anywhere without requiring a VPN.
- **Authentication:** Single-user Django session authentication with a strong password, `HttpOnly`/`Secure`/`SameSite` session cookies, CSRF protection, login rate limiting, and no public user registration.

### 9. Hosting, PostgreSQL & Backup/Restore (`SPEC.md` §10.4)
- **Development (M1–M4):** Local Docker Compose running PostgreSQL.
- **Production host (M5):** Final cloud host selection (e.g., Managed PaaS vs. self-hosted VPS) is deferred until Milestone 5.
- **Backup & export (V1):** Implement encrypted `pg_dump` backup + verified restore scripts and in-app CSV/JSON export regardless of the final host.

### 10. PWA Offline Support (`SPEC.md` §10.5)
- **V1 scope:** Installable PWA with cached app shell and read-only offline view only.
- Creating or editing transactions requires network connectivity so the backend remains 100% authoritative with zero client-side sync conflicts.

### 11. Golden Reconciliation Baseline
- Lock `fixtures/expected/` deterministically using exact unrounded account/transaction balances and the frozen workbook's pinned reference USD/COP rate (from Dashboard `J5`).

---

## Open Blockers & Deferred Items

1. ~~**BLOCKER (before M1 implementation):** Re-export `Transactions.csv` and `Accounts.csv` (and verify `Goals.csv`) from Google Sheets with 2-decimal precision on USD amounts (`$#,##0.00`) so USD cents are not display-rounded to whole dollars during CSV export.~~ **Resolved (2026-12-29):** Re-exported all four CSVs with 2-decimal USD formatting and verified exact reconciliation across all 10 accounts, 307 transactions, 7 goals, Net Worth, Available COP, and all 6 months of Net Worth Evolution against the pinned Dashboard reference rate.
2. **Pre-M1 gate:** Populate `fixtures/expected/` (gitignored) from the frozen unrounded workbook baseline as part of Milestone 1 setup before running golden reconciliation tests.
3. **Deferred to M5:** Choose final production cloud host and off-site encrypted backup destination.
