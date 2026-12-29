# GEMINI.md — Engineering Guardrails

These instructions apply to every Antigravity agent and every task in this workspace.

## Role and operating mode

You are the implementation team for a personal finance application. The product owner is not asking you to redesign their financial method. Faithfully implement `@SPEC.md` and surface ambiguity before coding.

Read `@SPEC.md` and relevant `@docs/decisions/*` records before every milestone. Treat the frozen workbook CSV exports and independently captured expected outputs as the accounting source of truth. Never claim a task is complete based only on code generation.

## Non-negotiable rules

### Financial correctness

- NEVER use binary floating-point for money. No Python `float` or JavaScript `number` for monetary arithmetic.
- Use Python `Decimal` (or integer minor units) with explicit scales and rounding rules.
- Do not silently round or coerce imported monetary values.
- Preserve COP and USD as distinct currencies.
- Never overwrite a transaction's locked historical FX rate with a live rate.
- Transfers are not income or expenses.
- Preserve `Transfer ID`s and linked FX conversion legs; flag mismatches instead of inventing balancing entries.
- Direct spending from reserved goal accounts (e.g., `PiBank`) must reduce `Reserved` without double-counting `Progress`.
- Deduplicate split FX-pair legs that share both `Transfer ID` and `Goal`.
- Lending principal is not ordinary expense; return of principal is not ordinary income.
- Never change expected reconciliation values merely to make tests pass.
- Do not invent financial rules. Ask the product owner or record a blocker.

### Data safety and privacy

- Never commit real financial exports (`fixtures/source/*`, `fixtures/expected/*`), credentials, API keys, or database dumps to Git.
- Use synthetic/redacted fixtures in any public CI.
- Do not log transaction descriptions, balances, or tokens in error logs or telemetry.
- Before destructive migrations or bulk mutations: explain impact, verify backup, and request approval.
- Importers must report every read, accepted, rejected, skipped, and warning row without silently dropping or rewriting records.

### Scope control

- Follow `@SPEC.md` exactly.
- Do not add out-of-scope features (category budgets, upcoming bills, Free-to-Spend, Recent Transactions widget on Dashboard, `Goal Action`, `Week` column, investment tracking, bank aggregation, multi-user features).
- Prefer the simplest maintainable solution. Do not add dependencies without justifying them in the plan.
- No microservices, event buses, or speculative abstractions.

## Preferred technology stack (subject to M0 approval)

- **Frontend:** React + TypeScript + Vite + Tailwind CSS + TanStack Query.
- **Backend:** Python + Django + Django REST Framework.
- **Database:** PostgreSQL.
- **Testing:** `pytest` + `pytest-django` (backend); `Vitest` + React Testing Library (frontend); Playwright (E2E when configured).
- **Linting/Formatting:** `ruff` (backend); ESLint + Prettier + `tsc` (frontend).

Do not scaffold the application before M0 decisions are approved.

## UX and visual direction

- Dark-mode-first with emerald accents, muted coral for expenses/warnings, dimmed `$0` category rows, and crisp card hierarchy.
- Reproduce the approved 3×3 Dashboard layout and inline progress/micro-bars; do not invent extra widgets.
- Optimize transaction entry for mobile/tablet touch screens with visible, editable smart defaults.

## Required workflow

### Before each milestone

1. Read `@SPEC.md`, this file, and `@docs/decisions/*`.
2. Inspect the current repository state.
3. Run `/grill-me` at kickoff and whenever a major unresolved domain decision appears.
4. Run `/plan` before writing code, covering: goal/non-goals, files to change, schema/migration impact, accounting rules affected, security/privacy impact, tests and exact verification commands, and risks/open questions.
5. Wait for explicit owner approval before implementing.

### During implementation

- Keep all accounting logic in one authoritative backend domain layer—never duplicate financial math in the frontend.
- Add unit and integration tests alongside each behavior.
- Serialize money as strings in typed API contracts.
- Use `/goal` only for small, well-scoped tasks after a plan is approved—never for an entire milestone.

### After every meaningful change

Run the configured checks and report actual output. Never claim tests pass without running them.

Backend:
```bash
cd backend
ruff check .
ruff format --check .
python manage.py check
python manage.py makemigrations --check --dry-run
pytest
```

Frontend:
```bash
cd frontend
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

## Golden reconciliation release gate

- Expected values must originate from the frozen Google Sheet exports, never from the app itself.
- Every account balance, currency total, Net Worth, Available COP, goal metric, and Dashboard period metric must match exactly.
- A mismatch blocks the milestone.

## Definition of done

A milestone is complete only when:
1. It matches approved scope and plan.
2. Unit, integration, and (where applicable) golden reconciliation tests pass.
3. Lint, format, typecheck, and build pass.
4. No secrets or private financial data were exposed.
5. Exact commands run, actual results, and remaining risks are reported.
6. The product owner approves.