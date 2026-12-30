#!/usr/bin/env bash
set -euo pipefail

# Verified PostgreSQL restore script for Finance Tracker.
# Supports both Docker Compose (`--compose [file]`) and direct `DATABASE_URL` mode.
# Refuses to overwrite a live database without `--confirm-overwrite`.
# Use `--verify-scratch` to test full decryption + restore + accounting integrity in a temporary DB.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="auto"
COMPOSE_FILE="${REPO_ROOT}/docker-compose.yml"
COMPOSE_SERVICE="db"
DB_URL="${DATABASE_URL:-}"
VERIFY_SCRATCH=false
CONFIRM_OVERWRITE=false
BACKUP_FILE=""

usage() {
  cat <<'EOF'
Usage: scripts/restore_db.sh [OPTIONS] <backup.dump.gpg>

Options:
  --verify-scratch      Restore into a temporary scratch DB, run Django integrity checks, then drop it
  --confirm-overwrite   Required to restore directly into the target database
  --compose [FILE]      Use `docker compose exec -T db` (default file: docker-compose.yml)
  --database-url URL    Use direct `pg_restore` / `psql` against URL
  -h, --help            Show this help message

Required environment variable (one of):
  BACKUP_PASSPHRASE_FILE  Path to chmod-600 file containing the GPG symmetric passphrase
  BACKUP_PASSPHRASE       Symmetric passphrase string (passed via FD, never CLI args)
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --verify-scratch)
      VERIFY_SCRATCH=true
      shift 1
      ;;
    --confirm-overwrite)
      CONFIRM_OVERWRITE=true
      shift 1
      ;;
    --compose)
      MODE="compose"
      if [[ $# -ge 2 && "$2" != --* && ! -f "$2" || ( $# -ge 2 && "$2" == *.yml ) ]]; then
        COMPOSE_FILE="$2"
        shift 2
      else
        shift 1
      fi
      ;;
    --database-url)
      MODE="direct"
      DB_URL="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    --*)
      echo "Error: Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
    *)
      BACKUP_FILE="$1"
      shift 1
      ;;
  esac
done

if [[ -z "$BACKUP_FILE" || ! -f "$BACKUP_FILE" ]]; then
  echo "Error: Backup file not found: ${BACKUP_FILE:-<none>}" >&2
  usage >&2
  exit 1
fi

if [[ "$VERIFY_SCRATCH" == "false" && "$CONFIRM_OVERWRITE" == "false" ]]; then
  echo "Error: Specify --verify-scratch for a safe scratch-DB test or --confirm-overwrite to restore into the target DB." >&2
  exit 1
fi

if ! command -v gpg >/dev/null 2>&1; then
  echo "Error: gpg is required to decrypt backups." >&2
  exit 1
fi

if [[ -n "${BACKUP_PASSPHRASE_FILE:-}" ]]; then
  if [[ ! -f "$BACKUP_PASSPHRASE_FILE" ]]; then
    echo "Error: BACKUP_PASSPHRASE_FILE does not exist: $BACKUP_PASSPHRASE_FILE" >&2
    exit 1
  fi
elif [[ -z "${BACKUP_PASSPHRASE:-}" ]]; then
  echo "Error: Set BACKUP_PASSPHRASE_FILE or BACKUP_PASSPHRASE in the environment." >&2
  exit 1
fi

# Verify SHA-256 checksum if sidecar exists
CHECKSUM_FILE="${BACKUP_FILE}.sha256"
if [[ -f "$CHECKSUM_FILE" ]]; then
  (
    cd "$(dirname "$BACKUP_FILE")"
    sha256sum -c "$(basename "$CHECKSUM_FILE")"
  )
else
  echo "Warning: No checksum file found at ${CHECKSUM_FILE}; continuing without checksum check." >&2
fi

if [[ "$MODE" == "auto" ]]; then
  if [[ -n "$DB_URL" ]] && command -v pg_restore >/dev/null 2>&1 && command -v psql >/dev/null 2>&1; then
    MODE="direct"
  else
    MODE="compose"
  fi
fi

decrypt_backup() {
  if [[ -n "${BACKUP_PASSPHRASE_FILE:-}" ]]; then
    gpg --batch --yes --pinentry-mode loopback \
      --passphrase-file "$BACKUP_PASSPHRASE_FILE" \
      --decrypt "$BACKUP_FILE"
  else
    gpg --batch --yes --pinentry-mode loopback \
      --passphrase-fd 3 \
      --decrypt "$BACKUP_FILE" \
      3< <(printf '%s' "$BACKUP_PASSPHRASE")
  fi
}

PYTHON_BIN="${REPO_ROOT}/backend/.venv/bin/python"
if [[ ! -x "$PYTHON_BIN" ]]; then
  PYTHON_BIN="python3"
fi

if [[ "$VERIFY_SCRATCH" == "true" ]]; then
  SCRATCH_DB="finance_tracker_restore_verify_$$"
  PG_USER="${POSTGRES_USER:-finance_tracker}"
  PG_PASS="${POSTGRES_PASSWORD:-finance_tracker_dev}"
  PG_HOST="${POSTGRES_HOST:-127.0.0.1}"
  PG_PORT="${POSTGRES_PORT:-5433}"

  cleanup_scratch() {
    if [[ "$MODE" == "compose" ]]; then
      docker compose -f "$COMPOSE_FILE" exec -T "$COMPOSE_SERVICE" \
        psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
        -c "DROP DATABASE IF EXISTS \"${SCRATCH_DB}\" WITH (FORCE);" >/dev/null 2>&1 || true
    else
      local admin_url
      admin_url="$(echo "$DB_URL" | sed -E 's#/[^/?]+(\?.*)?$#/postgres\1#')"
      psql "$admin_url" -v ON_ERROR_STOP=1 \
        -c "DROP DATABASE IF EXISTS \"${SCRATCH_DB}\" WITH (FORCE);" >/dev/null 2>&1 || true
    fi
  }
  trap cleanup_scratch EXIT

  echo "Creating scratch database: ${SCRATCH_DB}"
  if [[ "$MODE" == "compose" ]]; then
    docker compose -f "$COMPOSE_FILE" exec -T "$COMPOSE_SERVICE" \
      psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
      -c "CREATE DATABASE \"${SCRATCH_DB}\";" >/dev/null

    decrypt_backup | docker compose -f "$COMPOSE_FILE" exec -T "$COMPOSE_SERVICE" \
      pg_restore --no-owner --no-privileges --exit-on-error -U "$PG_USER" -d "$SCRATCH_DB"

    SCRATCH_URL="postgres://${PG_USER}:${PG_PASS}@${PG_HOST}:${PG_PORT}/${SCRATCH_DB}"
  else
    ADMIN_URL="$(echo "$DB_URL" | sed -E 's#/[^/?]+(\?.*)?$#/postgres\1#')"
    SCRATCH_URL="$(echo "$DB_URL" | sed -E "s#/[^/?]+(\?.*)?\$#/${SCRATCH_DB}\1#")"
    psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"${SCRATCH_DB}\";" >/dev/null
    decrypt_backup | pg_restore --no-owner --no-privileges --exit-on-error --dbname="$SCRATCH_URL"
  fi

  echo "Running Django accounting integrity verification on scratch database..."
  VERIFY_OUT="$(
    cd "${REPO_ROOT}/backend"
    DATABASE_URL="$SCRATCH_URL" DJANGO_CACHE_BACKEND=locmem \
      "$PYTHON_BIN" manage.py verify_integrity
  )"
  echo "Verification passed: ${VERIFY_OUT}"
  exit 0
fi

# Direct overwrite restore
echo "Restoring encrypted backup into target database..."
if [[ "$MODE" == "compose" ]]; then
  PG_USER="${POSTGRES_USER:-finance_tracker}"
  PG_DB="${POSTGRES_DB:-finance_tracker}"
  decrypt_backup | docker compose -f "$COMPOSE_FILE" exec -T "$COMPOSE_SERVICE" \
    pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error \
    -U "$PG_USER" -d "$PG_DB"
else
  if [[ -z "$DB_URL" ]]; then
    echo "Error: DATABASE_URL is required in direct mode." >&2
    exit 1
  fi
  decrypt_backup | pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error \
    --dbname="$DB_URL"
fi

echo "Restore complete."
