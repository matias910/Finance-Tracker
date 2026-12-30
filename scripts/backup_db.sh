#!/usr/bin/env bash
set -euo pipefail
umask 077

# Encrypted PostgreSQL backup script for Finance Tracker.
# Supports both Docker Compose (`--compose [file]`) and direct `DATABASE_URL` mode.
# Reads GPG passphrase from BACKUP_PASSPHRASE_FILE or BACKUP_PASSPHRASE env var (never CLI args).

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${REPO_ROOT}/backups"
KEEP_COUNT=14
MODE="auto"
COMPOSE_FILE="${REPO_ROOT}/docker-compose.yml"
COMPOSE_SERVICE="db"
DB_URL="${DATABASE_URL:-}"

usage() {
  cat <<'EOF'
Usage: scripts/backup_db.sh [OPTIONS]

Options:
  --out DIR             Output directory for encrypted dumps (default: ./backups)
  --keep N              Number of most recent backups to retain (default: 14, 0 = keep all)
  --compose [FILE]      Use `docker compose exec -T db pg_dump` (default file: docker-compose.yml)
  --database-url URL    Use direct `pg_dump` against URL (overrides DATABASE_URL env var)
  -h, --help            Show this help message

Required environment variable (one of):
  BACKUP_PASSPHRASE_FILE  Path to chmod-600 file containing the GPG symmetric passphrase
  BACKUP_PASSPHRASE       Symmetric passphrase string (passed via FD, never CLI args)
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --out)
      OUT_DIR="$2"
      shift 2
      ;;
    --keep)
      KEEP_COUNT="$2"
      shift 2
      ;;
    --compose)
      MODE="compose"
      if [[ $# -ge 2 && "$2" != --* ]]; then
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
    *)
      echo "Error: Unknown argument: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if ! command -v gpg >/dev/null 2>&1; then
  echo "Error: gpg is required for encrypted backups." >&2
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

if [[ "$MODE" == "auto" ]]; then
  if [[ -n "$DB_URL" ]] && command -v pg_dump >/dev/null 2>&1; then
    MODE="direct"
  else
    MODE="compose"
  fi
fi

mkdir -p "$OUT_DIR"
TIMESTAMP="$(date -u +%Y%m%d_%H%M%SZ)"
BACKUP_FILE="${OUT_DIR}/finance_tracker_${TIMESTAMP}.dump.gpg"
CHECKSUM_FILE="${BACKUP_FILE}.sha256"

run_pg_dump() {
  if [[ "$MODE" == "compose" ]]; then
    local pg_user="${POSTGRES_USER:-finance_tracker}"
    local pg_db="${POSTGRES_DB:-finance_tracker}"
    docker compose -f "$COMPOSE_FILE" exec -T "$COMPOSE_SERVICE" \
      pg_dump --format=custom --no-owner --no-privileges -U "$pg_user" -d "$pg_db"
  else
    if [[ -z "$DB_URL" ]]; then
      echo "Error: DATABASE_URL is required in direct mode." >&2
      exit 1
    fi
    pg_dump --format=custom --no-owner --no-privileges --dbname="$DB_URL"
  fi
}

encrypt_stream() {
  if [[ -n "${BACKUP_PASSPHRASE_FILE:-}" ]]; then
    gpg --batch --yes --pinentry-mode loopback \
      --passphrase-file "$BACKUP_PASSPHRASE_FILE" \
      --symmetric --cipher-algo AES256 \
      --output "$BACKUP_FILE"
  else
    gpg --batch --yes --pinentry-mode loopback \
      --passphrase-fd 3 \
      --symmetric --cipher-algo AES256 \
      --output "$BACKUP_FILE" \
      3< <(printf '%s' "$BACKUP_PASSPHRASE")
  fi
}

run_pg_dump | encrypt_stream

(
  cd "$(dirname "$BACKUP_FILE")"
  sha256sum "$(basename "$BACKUP_FILE")" > "$(basename "$CHECKSUM_FILE")"
)

if [[ "$KEEP_COUNT" =~ ^[0-9]+$ ]] && (( KEEP_COUNT > 0 )); then
  mapfile -t old_files < <(
    ls -1t "${OUT_DIR}"/finance_tracker_*.dump.gpg 2>/dev/null | tail -n +$((KEEP_COUNT + 1)) || true
  )
  for old in "${old_files[@]}"; do
    rm -f "$old" "${old}.sha256"
  done
fi

echo "Backup created: ${BACKUP_FILE}"
echo "Checksum saved: ${CHECKSUM_FILE}"
