# Finance Tracker

Personal COP/USD finance tracker web application (PWA) replacing a Google Sheets workbook while preserving exact decimal accounting, locked transaction FX rates, multi-leg FX transfers, savings goals, and a 3×3 Dashboard.

## Architecture

- **Backend:** Python 3.13, Django 5, Django REST Framework, PostgreSQL 16. All accounting math lives in one authoritative backend domain layer (`backend/finance/services/`) using Python `Decimal`—never floats.
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, TanStack Query, `vite-plugin-pwa` (installable PWA with read-only offline cache; mutations require connectivity).
- **Production Serving:** Single-origin multi-stage `Dockerfile` serving the built Vite PWA + static assets via WhiteNoise alongside Django/Gunicorn on one HTTPS origin, keeping session cookies (`HttpOnly`, `Secure`, `SameSite=Lax`), CSRF, and Service Worker scope (`/`) clean.

---

## Local Development

### Prerequisites
- Docker & Docker Compose (for PostgreSQL 16)
- Python 3.13 (`backend/.venv`)
- Node.js 22+ & `pnpm`

### 1. Environment & Database
```bash
cp .env.example .env
docker compose up -d db
```

### 2. Backend Setup
```bash
cd backend
python3.13 -m venv .venv
.venv/bin/pip install -e ".[dev]"
.venv/bin/python manage.py migrate
.venv/bin/python manage.py createsuperuser
```

Optional historical workbook import (dry-run first, then commit):
```bash
.venv/bin/python manage.py import_workbook ../fixtures/source --dry-run
.venv/bin/python manage.py import_workbook ../fixtures/source
```

Run the backend dev server:
```bash
.venv/bin/python manage.py runserver 127.0.0.1:8000
```

### 3. Frontend Setup
```bash
cd frontend
pnpm install
pnpm dev
```
Open `http://127.0.0.1:5173` (Vite proxies `/api/*` to `http://127.0.0.1:8000`).

---

## Production Deployment (Portable Docker Stack)

The root `Dockerfile` is self-contained and respects `$PORT`, so it deploys cleanly to **Railway**, **Fly.io**, or a **VPS with Caddy** (`docker-compose.prod.yml` + `deploy/Caddyfile`).

### Required Production Environment Variables
Create `.env.prod` (gitignored, `chmod 600`) based on `.env.example`:

| Variable | Example / Notes |
| --- | --- |
| `DJANGO_SECRET_KEY` | 50+ char random secret (`python3 -c 'import secrets; print(secrets.token_urlsafe(64))'`) |
| `DJANGO_DEBUG` | `False` |
| `DJANGO_ALLOWED_HOSTS` | `finance.yourdomain.com` |
| `DJANGO_CSRF_TRUSTED_ORIGINS` | `https://finance.yourdomain.com` |
| `POSTGRES_DB` / `POSTGRES_USER` / `POSTGRES_PASSWORD` | Strong database credentials |
| `DATABASE_URL` | `postgres://<user>:<pass>@<host>:<port>/<db>` |
| `APP_DOMAIN` | `finance.yourdomain.com` (for Caddy automatic HTTPS) |

When `DJANGO_DEBUG=False`, Django automatically enables:
- `SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")`
- `SECURE_SSL_REDIRECT = True` (exempting `/healthz/` for internal healthchecks)
- `SECURE_HSTS_SECONDS = 31536000` (set `DJANGO_SECURE_HSTS_SECONDS=3600` for the first 24h on a brand-new domain if you want a shorter ramp-up)
- `SESSION_COOKIE_SECURE = True`, `CSRF_COOKIE_SECURE = True`
- `DJANGO_CACHE_BACKEND = database` (PostgreSQL `DatabaseCache` so login rate limiting is shared across Gunicorn workers)
- `DJANGO_NUM_PROXIES = 1` (accurate client IP throttling behind reverse proxy)

### Option A: VPS with Docker Compose + Caddy (Automatic HTTPS)
```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```
Create the owner account on first boot:
```bash
docker compose -f docker-compose.prod.yml exec app python manage.py createsuperuser
```
Verify health:
```bash
curl -fsS https://finance.yourdomain.com/healthz/
```

### Option B: Railway / Fly.io
Point the service at the root `Dockerfile`, attach a managed PostgreSQL database (`DATABASE_URL`), set the production environment variables above, and configure the HTTP healthcheck path to `/healthz/`. Container startup (`backend/entrypoint.sh`) runs `migrate --noinput`, `createcachetable`, and `exec gunicorn` automatically.

---

## Backup, Restore & Data Portability Runbook

### Encrypted PostgreSQL Backups (`gpg` AES-256)
Store a strong passphrase in a `chmod 600` file outside the repository (and back up the passphrase in your password manager):
```bash
# Docker Compose mode (recommended — avoids host vs. PG 16 client version mismatches)
BACKUP_PASSPHRASE_FILE=/secure/path/backup.pass \
  ./scripts/backup_db.sh --compose docker-compose.prod.yml --out backups/

# Direct DATABASE_URL mode (e.g., Railway / Fly.io managed Postgres)
BACKUP_PASSPHRASE_FILE=/secure/path/backup.pass \
  DATABASE_URL="postgres://..." \
  ./scripts/backup_db.sh --database-url "$DATABASE_URL" --out backups/
```
Backups are written as `backups/finance_tracker_<UTC_TIMESTAMP>.dump.gpg` alongside a `.sha256` checksum. Copy encrypted `.dump.gpg` + `.sha256` files to an off-site destination (e.g., encrypted cloud storage or external drive). Never commit `backups/` to Git.

### Verified Scratch-DB Restore Test (Safe, Non-Destructive)
Test that a backup decrypts cleanly, restores into a fresh PostgreSQL database, and passes all 10 accounting integrity checks:
```bash
BACKUP_PASSPHRASE_FILE=/secure/path/backup.pass \
  ./scripts/restore_db.sh --verify-scratch --compose docker-compose.prod.yml \
  backups/finance_tracker_<TIMESTAMP>.dump.gpg
```

### Full Database Restore (Destructive — Requires Explicit Flag)
```bash
BACKUP_PASSPHRASE_FILE=/secure/path/backup.pass \
  ./scripts/restore_db.sh --confirm-overwrite --compose docker-compose.prod.yml \
  backups/finance_tracker_<TIMESTAMP>.dump.gpg
```

### In-App Data Export (Zero Lock-In)
Click **Export** in the top navigation bar (while online) to download:
- **Export JSON** (`GET /api/export/?format=json`) — complete lossless snapshot of Accounts, Goals, Transactions, FX Rates, and Settings with exact decimal strings.
- **Export CSV (.zip)** (`GET /api/export/?format=csv`) — portable ZIP containing `accounts.csv`, `goals.csv`, `transactions.csv`, `fx_rates.csv`, and `metadata.json`.

---

## Verification & Quality Gates

### Backend
```bash
cd backend
.venv/bin/ruff check .
.venv/bin/ruff format --check .
.venv/bin/python manage.py check
.venv/bin/python manage.py makemigrations --check --dry-run
.venv/bin/pytest
```

### Deployment Security Audit
```bash
cd backend
DJANGO_DEBUG=False \
DJANGO_SECRET_KEY="$(python3 -c 'import secrets; print(secrets.token_urlsafe(64))')" \
DJANGO_ALLOWED_HOSTS=finance.example.com \
DJANGO_CSRF_TRUSTED_ORIGINS=https://finance.example.com \
.venv/bin/python manage.py check --deploy
```

### Frontend
```bash
cd frontend
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

---

## Parallel Run Before Retiring Google Sheets

Follow [docs/reconciliation/parallel-run-checklist.md](docs/reconciliation/parallel-run-checklist.md) for the 1–2 week parallel-run verification protocol before making Finance Tracker your sole system of record.
