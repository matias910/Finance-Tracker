# Finance Tracker — Product & Engineering Specification

**Status:** V1 complete and deployed (M0–M5 + post-V1 UX polish). Active development: **V2 — Milestone 7.5b (Tactile Motion, Signature Save Effects, Goal Bezel Sweeps & Haptics)**.
**Product owner:** Matías
**Primary source of truth:** The latest reviewed Google Sheets workbook (`Dashboard`, `Transactions`, `Accounts`, `Goals`), frozen as the migration baseline via CSV exports.

## 1. Product goal

Replace the user's established personal finance Google Sheets tracker with a dependable, responsive web application (PWA). Preserve the spreadsheet's real accounting behavior and historical data while making daily logging fast on phone and tablet.

This is a personal finance tool, not a generic budgeting product. Do not redesign the user's financial method without explicit approval.

## 2. Product principles

1. Financial correctness takes priority over visual polish and feature breadth.
2. Preserve source data; never silently discard, reinterpret, or normalize ambiguous transactions.
3. All monetary calculations must be exact decimal/integer calculations—never binary floating point.
4. Distinguish transaction-time FX (locked per transaction) from current valuation FX (live USD/COP rate for Net Worth).
5. Transfers are not income or expenses.
6. Every derived figure must be traceable to source transactions and documented rules.
7. The spreadsheet is the migration and reconciliation oracle until the app is proven in parallel operation.
8. Prefer a small, auditable modular monolith over premature distributed architecture.

## 3. Scope

### In scope for V1

- Personal, single-owner finance tracker.
- COP and USD accounts with `Available?` liquidity classification.
- Income, expenses, transfers, FX conversions, lending (`Lend`) and returns (`Return`).
- Optional per-transaction FX rate and calculated COP equivalent.
- Linked multi-leg FX conversions using a shared `Transfer ID`.
- Savings goals with `Reserved`, `Spent`, `Progress`, `Remaining`, `%`, and `Req. Monthly` calculations.
- 3×3 Dashboard matching the approved spreadsheet layout with selectable reporting periods and a compact `Health` status indicator.
- CSV-based historical data import with dry-run validation and an import report.
- Responsive desktop, tablet, and mobile interface with fast mobile transaction entry.
- PWA installation support.
- Backup/export capability and clear recovery procedure.

### Explicitly out of scope unless separately approved

- Full zero-based budgeting or mandatory category envelope systems (note: optional, soft monthly COP category guardrails on chosen expense categories are approved in V2 Milestone 7.2).
- Complex bill-forecasting calendars or projected future balances (note: lightweight recurring rules & scheduled transactions with zero future-balance impact are approved in V2 Milestone 7.1, and a calm current-month Uncommitted Cash reality check breakdown inside `Current Position` is approved in V2 Milestone 7.2).
- Free-to-Spend estimates as a separate widget or speculative daily allowance (explicitly removed from the workbook).
- Recent Transactions widget on the Dashboard (explicitly removed from the workbook).
- `Goal Action` (`Allocate`/`Deallocate`) column or `Week` helper column (explicitly removed from the workbook).
- Account reconciliation snapshots (`Actual Balance` / `Last Reconciled` columns).
- Investment brokerage, portfolio performance, or tax advice.
- Bank account aggregation / automatic bank ingestion.
- Multi-user household collaboration.
- Cryptocurrency or currencies beyond COP and USD.
- Automatic deletion, deduplication, or rewriting of historical records.

## 4. Existing workbook domain

The workbook has four tabs:

- `Transactions`
- `Accounts`
- `Goals`
- `Dashboard`

**Do not hardcode transaction counts.** Always derive counts and balances from the frozen CSV exports in `fixtures/source/`.

Active and historical accounts include `Nu Main`, `Cash`, `PiBank`, `Arq USD`, `Money Lent`, `Nu Savings`, `Nu CDT`, `USD cash`, `Credit Card`, and `Money Borrowed`. Import all accounts present in `Accounts.csv`, preserving zero-balance historical accounts so past transactions remain intact.

## 5. Core data model — proposed

Review and finalize these entities in `/plan` before writing migrations.

### Account

- Stable ID and name.
- Currency (`COP` or `USD`).
- Account type / classification and `Available?` boolean (`Yes`/`No`).
- Opening balance (imported exactly from `Accounts.csv`).
- Active/archived or display-order state (zero-balance historical accounts must remain queryable).

### Transaction

- Stable application ID.
- Transaction date.
- Transaction type (`Expense`, `Income`, `Transfer`, `Lend`, `Return`, plus any other types present in the CSV).
- Category and description.
- Amount stored as exact `Decimal` (or integer minor units).
- Currency (`COP` or `USD`).
- Account and optional destination account (for transfers).
- Optional Goal reference.
- Optional locked `Transaction FX Rate` (COP per 1 USD).
- Calculated `COP Equivalent`.
- Optional `Transfer ID` linking related FX conversion legs.
- Source-row identifier and import-batch identifier for auditability.

### Goal

- Stable ID and name.
- Target amount and native currency (`COP` or `USD`).
- Deadline date.
- Derived metrics: `Reserved`, `Spent`, `Progress`, `Remaining`, completion `%`, and `Req. Monthly`.
- Active filter: Dashboard displays only active goals (`Remaining > 0`) sorted by nearest deadline; completed goals remain on the `Goals` view.

### FX rate

- Currency pair (`USD/COP`).
- Exact `Decimal` rate, observed timestamp, and source.
- Distinguish transaction-locked rates from the live/reference rate used for current Net Worth valuation.
- Never overwrite a locked transaction rate with a newer live rate.

### Import batch / source mapping

Preserve source filename, import timestamp, row number, raw source values, and import status so rejected or ambiguous rows can be audited.

## 6. Accounting rules

Confirm exact formulas against the exported CSVs during M1 reconciliation.

### 6.1 Exact money

- Never use Python `float` or JavaScript `number` for monetary arithmetic.
- Use Python `Decimal` with explicit precision and rounding rules.
- Serialize monetary values as decimal strings in API responses.
- Never silently round imported values.

### 6.2 Account balances & transfers

- Account balances reconcile from opening balance plus ledger movements.
- Transfers between accounts adjust balances only and are excluded from cash-flow Income, Expenses, Period Savings, and Savings Rate.
- Linked FX conversion legs share a `Transfer ID` (e.g., `FX-001` at `3,445`, `FX-002` at `3,350`). Validate coherence across legs and flag mismatches without inventing balancing entries.

### 6.3 COP/USD and FX

- If a USD transaction has a `Transaction FX Rate`, use that locked rate for its `COP Equivalent`.
- If a historical USD transaction has a blank FX rate (currently 4 older rows from Oct–Dec 2026), do not invent or backfill rates silently; follow the explicit fallback policy confirmed during `/grill-me`.
- Current Net Worth values USD holdings at the current live/reference USD/COP rate.

### 6.4 Goals

- Goal funding (`Transfer` or `Income` tagged with a Goal) increases `Reserved`.
- Goal spending (`Expense` tagged with a Goal) increases `Spent`.
- **Direct spend from reserved accounts:** Paying a goal-tagged `Expense` directly from an account holding reserved funds for that goal (e.g., `PiBank`) reduces `Reserved` by up to the reserved amount in that account while increasing `Spent`, so `Progress = Reserved + Spent` never double-counts.
- **FX-pair deduplication:** If both legs of a split FX conversion share the same `Transfer ID` and `Goal`, count the contribution only once.
- Cross-currency goal transactions convert using the row's locked `Transaction FX Rate` when present, falling back to the reference rate only when blank.

### 6.5 Liquidity, Net Worth, and Lending

- **Net Worth:** COP holdings + USD holdings converted at the current USD/COP rate (accounting for liabilities per the workbook).
- **Available COP:** Sum of COP accounts where `Available? = Yes` (excludes `PiBank`, `Arq USD`, `Money Lent`, etc.).
- **Net Worth Floor:** Configurable target (currently `COP 10,000,000`), with `Buffer = Net Worth - Floor` and `SAFE` / warning status.
- **Lending (`Lend` / `Return`):** Principal lent is not ordinary consumption expense; principal returned is not ordinary income. Preserve exact workbook behavior and flag any ambiguous historical rows rather than rewriting them silently.

### 6.6 Dashboard (3×3 Layout)

Reproduce the approved 3×3 Dashboard layout without adding extra widgets:

- **Top bar:** `View` period selector (`This Month`, `All Time`, `Custom`, etc.), Start/End dates, live `USD/COP Rate`, and compact `Health` badge (`OK` / `WARNING`).
- **Row 1:** `Current Position` (Net Worth, COP/USD split + micro-bar, Available COP, Net Worth Floor, Buffer, Status) | `Spending by Category` | `Income by Category`.
- **Row 2:** `Net Worth Evolution` chart | `Spending Breakdown` chart | `Income Breakdown` chart.
- **Row 3:** `Monthly Overview` (period selector + bar chart) | `Period Cash Flow` (Income, Expenses, Period Savings, Savings Rate, Transactions + Saved vs. Spent micro-bar) | `Goals` (active goals only, with inline progress bars).

## 7. Migration and reconciliation — release gate

1. Export all four tabs (`Transactions`, `Accounts`, `Goals`, `Dashboard`) to `fixtures/source/` (gitignored).
2. Capture expected balances, goal totals, and period metrics independently in `fixtures/expected/` (gitignored).
3. Importer must support dry-run mode, idempotency, and a full row-level report (read, accepted, rejected, skipped, warnings).
4. Golden reconciliation tests must assert exact parity against `fixtures/expected/` for every account balance, currency total, Net Worth, Available COP, every goal metric, and Dashboard period totals.
5. Any mismatch blocks Milestone 1. Never weaken assertions to make tests pass.

## 8. Security, privacy, and reliability

- Single-user by default; confirm authentication mechanism during `/grill-me`.
- Never commit real financial CSVs, database dumps, `.env` files, or API keys to Git.
- Use synthetic/redacted fixtures for any public CI.
- Provide encrypted backup/export and verify restore before production use.
- Never leak transaction descriptions or balances in operational logs.

## 9. Milestones

- **M0 — Discovery & Spec Lock:** Run `/grill-me`, resolve open decisions below, freeze CSV baseline. No application code yet.
- **M1 — Accounting Engine, Importer & Golden Reconciliation:** Schema, domain services, CSV importer, and passing golden reconciliation tests.
- **M2 — API, FX & Reporting:** REST API, FX rate fetching/locking, period-filtered Dashboard aggregations, and API tests.
- **M3 — 3×3 Dashboard & Visual QA:** Dark-mode 3×3 Dashboard matching the approved layout, semantic colors, inline progress bars, and responsive desktop/tablet QA.
- **M4 — Fast Mobile Logging & PWA:** Low-friction 2-tap transaction entry with visible smart defaults, transfer/goal tagging, and PWA installability.
- **M5 — Hardening, Parallel Run & Deployment:** Security check, backup/restore test, private deployment, and 1–2 week parallel run alongside Sheets before retiring the spreadsheet. *(V1 Complete)*

### V2 Milestones

- **M7.1 — Recurring Rules & Scheduled Transactions:**
  - **Zero extra infrastructure ($0/mo on Railway Free):** No Celery, Redis, or external cron workers; deterministic, idempotent, lock-safe lazy materialization inside Django using Colombia local date (`America/Bogota`).
  - **Zero balance corruption:** Future scheduled rules and `pending` confirmation occurrences never affect live account balances, Net Worth, Available COP, Goals, or golden reconciliation tests. Only posted `Transaction` rows affect accounting.
  - **Exact `Decimal` math & webhook parity:** Matches `Transaction` precision (`Decimal(18, 2)` amount, `Decimal(18, 6)` FX rate). Every auto-posted or user-confirmed transaction triggers `notify_sheets_new_transactions([tx])` via `transaction.on_commit(...)` and bumps `sync_version`.
  - **Data model:** `ScheduledTransaction` (one-off, weekly, biweekly, semimonthly/*quincenal*, monthly, yearly; `auto` vs `confirm` posting modes; pause/resume) and `ScheduledOccurrence` (idempotency & review ledger with unique `(rule, scheduled_date)` constraint).
  - **UI:** Segmented `Ledger | Scheduled` toggle on `/transactions` (with `?tab=scheduled` deep-link support) and a quiet clickable header pill on the Dashboard when confirmations are due (3×3 grid unchanged).
- **M7.2 — Smart Cash Reality Check (Uncommitted Cash) & Optional Soft Category Guardrails:**
  - **Strictly lean & calm ($0/mo, zero new dependencies):** No new sidebar navigation tabs, no zero-based budgeting module, and zero changes to the 3×3 Dashboard card grid.
  - **100% Backend `Decimal` Math & Zero Regression:** Existing Net Worth, Available COP, Goal metrics, Golden Reconciliation tests, and Google Sheets webhook behavior remain 100% untouched.
  - **Uncommitted Cash (`cash_reality` in `GET /api/dashboard/`):** Computes `uncommitted_cop = available_cop - active_goals_reserved_cop - upcoming_scheduled_expenses_cop` (honestly allowing negative values), where `active_goals_reserved_cop` sums only active-goal (`remaining > 0`) reserved balances held inside `currency == COP` and `is_available == True` accounts (clamped `>= 0` and capped at each goal's overall `reserved`, preventing double-counting of `PiBank`/`Arq USD` reserves), and `upcoming_scheduled_expenses_cop` sums currently `pending` Expense occurrences plus projected active Expense runs in `(today .. end_of_current_month]` (strictly excluding `Income` and `Transfer`). Also surfaces `active_goals_monthly_pace_cop` as an informational footnote (never subtracted from `uncommitted_cop`).
  - **Optional Soft Category Caps (`CategoryCap`):** Minimal additive model (`category` case-insensitive unique, `monthly_limit_cop > 0`) with `sync_version` signals, authenticated CRUD/upsert API (`/api/category-caps/`), and JSON/CSV ZIP export/import support (backward-compatible with older backups). Enriches `spending_by_category` rows with `cap_limit_cop`, `cap_pct`, `cap_remaining_cop`, and `cap_status` (`ok` < 80%, `warning` 80–99.9%, `exceeded` >= 100%) strictly on single full-calendar-month Dashboard periods (`null` on multi-month / `All Time` / `YTD` / partial-month periods).
  - **UI:** Calm expandable `Uncommitted` breakdown inside `Current Position` (with Discreet Mode masking and muted terracotta styling when negative) and whisper-thin 3px tonal cap gauges + quiet `Caps` modal inside `Spending by Category`.
- **M7.3 — Quiet-Luxury Transactions Statement Feed, Multi-Currency Daily Net Balances & Private-Banking Receipt Inspector:**
  - **Zero migrations & zero new dependencies ($0/mo):** Strictly additive API enrichment and frontend UX polish with 100% backend `Decimal` math.
  - **Backend `daily_summaries` (`GET /api/transactions/`):** Additive `daily_summaries` map keyed by `YYYY-MM-DD` for all distinct dates on the current page, computed across the full filtered queryset (so dates spanning pagination pages remain exact). Aggregates `Income` (`+amount`) and `Expense` (`-amount`) in native `COP` and `USD` (`cop_net`, `usd_net`), strictly excluding `Transfer`, `Lend`, and `Return`.
  - **UI:** Default `Statement` view (with persisted `Statement | Table` toggle) featuring a 60/40 desktop split (`lg+`) with date-grouped feed, right-aligned multi-currency daily net balances, flipped human-first row hierarchy, keyboard arrow navigation, and a sticky Private-Banking Receipt Inspector (`TransactionReceiptCard`) that becomes a bottom-sheet `ModalPortal` on `<lg` viewports.
- **M7.4 — Apple-Inspired Smoked-Glass Atmosphere & Visual Materiality Overhaul:**
  - **100% frontend CSS/UI polish ($0/mo):** Zero backend changes, zero DB migrations, zero new npm dependencies, and zero changes to accounting calculations, layouts, Discreet Mode, offline banner, keyboard shortcuts, or EN/ES i18n parity.
  - **Swappable Atmosphere Preference:** Persisted in `localStorage` (`ft:atmosphere`) and synced synchronously on `<html data-atmosphere="...">` at boot to prevent FOUC (`midnight` default with dark pine-teal silk washes, `twilight` with midnight-indigo and muted warm-plum washes, and `obsidian` pure matte carbon with neutral overhead sheen; plus refined frosted-pearl Light Mode counterparts), selectable live from `Settings`.
  - **Smoked-Glass Materiality & Accessibility:** Static multi-stop CSS radial gradient backdrop with an ultra-subtle procedural inline SVG film-grain overlay (zero animated full-screen blurs, zero external wallpaper assets), translucent smoked-glass surfaces (`.glass-surface`, `.glass-chrome`, `.glass-modal`) with specular top catchlights, neutral-frosted top sheen replacing localized green card glows, and graceful solid-surface fallback under `@media (prefers-reduced-transparency: reduce)`. Preserves bespoke physical card finishes (`AccountWalletCard`) and the calibrated Watch-Bezel SVG dial (`GoalSpotlightDial`).
  - **Apple Chrome Restraint:** De-greens the global chrome—warm-ivory/alabaster desktop `+ Quick Log N` pill (deep obsidian in Light Mode), frosted neutral active sidebar pills, and smoked-glass segmented tracks/filter chips—reserving emerald for the brand mark, positive money, goal progress indicators, and intentional page-level CTAs.
- **M7.5a — Mobile 60fps Engine Tune & Accounts Wallet Stack Performance Overhaul:**
  - **100% frontend CSS/UI performance work ($0/mo):** Zero backend changes, zero DB migrations, zero new npm dependencies, and zero changes to accounting calculations, layouts, Discreet Mode, offline safety, or EN/ES i18n parity.
  - **Desktop Smoked-Glass Preserved:** Desktop (`>= 769px` fine pointer) retains the exact M7.4 Smoked-Glass Atmosphere (`Midnight`, `Twilight`, `Obsidian`, Light Mode, SVG film grain, and `24px`–`28px` frosted glass blurs) untouched.
  - **Mobile / Touch GPU Tier (`@media (max-width: 768px), (hover: none) and (pointer: coarse)`):** Promotes `.app-atmosphere` onto a static GPU layer (`transform: translateZ(0)`), disables the full-screen tiled SVG `feTurbulence` grain layer (`.app-atmosphere::after { display: none; }`), dials `.glass-surface` down to `blur(8px)` and `.glass-chrome`/`.glass-modal` to `blur(10px)`–`blur(12px)` with bumped translucent opacity, removes live blur on `.glass-segment-track` on mobile and whenever nested inside `.glass-surface`/`.glass-modal`, and preserves `@media (prefers-reduced-transparency: reduce)` solid fallbacks.
  - **Compositor-Only Wallet Stack & Cross-Page Scroll Hygiene:** Eliminates `transition-all` and dynamic `shadow-2xl` repaints on `WalletStackCard`, moves wallet card shadows into cascade-safe CSS tokens (`--wallet-card-shadow`) with a single tight static elevation shadow on mobile, isolates layout/style via `contain: layout style`, removes nested `backdrop-blur-md` inside Dashboard chart tooltips, and narrows broad `transition`/`transition-all` on scrolling lists and scheduled modals to explicit compositor-safe properties.
- **M7.5b — Tactile Motion, Signature Save Effects, Goal Bezel Sweeps & Haptics:**
  - **100% frontend motion & craft polish ($0/mo):** Zero backend changes, zero DB migrations, zero new npm dependencies, zero JS monetary math, and strict adherence to M7.5a's 60fps mobile GPU budget (compositor-only `transform`, `opacity`, and SVG `stroke-dashoffset`; zero `transition-all`, zero animated `box-shadow`/`backdrop-filter`/`width`/`height`/`margin`; full `prefers-reduced-motion` bypass).
  - **Tactile Haptics (`haptics.ts`):** Safe `navigator.vibrate` wrapper (`tap`, `success`, `transfer`, `milestone`) with graceful no-op on unsupported platforms and under reduced motion.
  - **Signature Transaction Feedback Pill & Landing Sheen (`TransactionFeedback.tsx`):** Non-blocking floating smoked-glass confirmation pill anchored cleanly below the top bar across Quick-Log, Transaction Form, FX Transfer, and Scheduled Confirmations—featuring Income emerald sweep + rising sparks, category-aware Expense icon micro-animations, Transfer/FX route glide + currency flip badge, Goal-linked `scaleX` progress bar, and a single-pass specular landing sheen on newly created Statement Mode rows.
  - **Watchmaker Goal Animations (`GoalSpotlightDial.tsx`, `GoalsPage.tsx`, `CelebrationBurst.tsx`):** Smooth 700ms bezel arc sweep with center-pinned rotating comet-tip flare, session-seeded milestone metallic sheen on crossing 25%/50%/75%, and a zero-dependency `<canvas>` champagne-gold & emerald micro-particle burst when a goal newly reaches 100%.
  - **Gliding Glass Segmented Controls & Hero Rolling Numerals (`SegmentedControl.tsx`, `MoneyDisplay.tsx`):** Reusable `translate3d` gliding glass thumb adopted across Transactions (`Ledger | Scheduled`, `Statement | Table`), Accounts (`Wallet | List`), and Goals (`Spotlight | List`); opt-in `animate` digit rolling on hero figures only (Net Worth, Available/Uncommitted Cash, Goal Spotlight, Receipt Inspector) cleanly bypassed in Discreet Mode and reduced motion; plus subtle tactile CTA compression and single-pass cap-bar warning/exceeded shimmer.

## 10. Open decisions — resolve during `/grill-me`

1. Historical fallback policy for the 4 older USD rows with blank `Transaction FX Rate`.
2. Live USD/COP FX API provider, caching TTL, failure behavior, and manual override.
3. Authentication method and whether the app will be local-only or internet-accessible.
4. Hosting, PostgreSQL setup, and backup/restore strategy.
5. Whether offline transaction creation is needed in V1 (or read-only offline cache only).