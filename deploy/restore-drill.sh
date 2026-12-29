#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  Restore drill (threat model T-22, OPERATIONS_RUNBOOK §5)
#
#  Usage:  deploy/restore-drill.sh <throwaway_db_name> [--keep]
#  On the server: Actions → "Server ops" → restore-drill.
#
#  Restores the newest backup written by deploy/backup.sh (daily/ or weekly/;
#  the plaintext .dump.gz, or .age / .gpg where only those exist) into a NEW
#  database named <throwaway_db_name>, prints row counts for key tables, checks
#  basic money invariants, reads the newest files archive (uploads, gateway
#  SQLite), and drops the database again unless --keep is given.
#
#  Safety:
#    - refuses a target name equal to the production DB_NAME
#    - refuses a target that already exists (createdb fails; nothing is dropped)
#    - only drops the database this run created
#    - refuses to start without room for the restored copy
#
#  Env (same names and defaults as backup.sh; DATABASE_URL in apps/web/.env is the base):
#    DB_NAME                   — production name to protect
#    DB_HOST DB_PORT DB_USER   — server to restore INTO
#    BACKUP_DIR                — where backup.sh writes
#    BACKUP_FILE               — restore this file instead of the newest one
#    BACKUP_AGE_IDENTITY       — age identity file for .age backups (age -d -i)
#    (.gpg backups use the caller's gpg keyring)
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

usage() { echo "usage: $0 <throwaway_db_name> [--keep]" >&2; exit 2; }

TARGET=""
KEEP=0
for arg in "$@"; do
    case "$arg" in
        --keep) KEEP=1 ;;
        -*) usage ;;
        *) [ -z "$TARGET" ] || usage; TARGET="$arg" ;;
    esac
done
[ -n "$TARGET" ] || usage

# shellcheck source=deploy/pg-env.sh
. "$(cd "$(dirname "$0")" && pwd)/pg-env.sh" || exit 1
load_pg_env || exit 1
DB_NAME="$PGDATABASE"
BACKUP_DIR="$(backup_dir)"
BACKUP_FILE="${BACKUP_FILE:-}"
BACKUP_AGE_IDENTITY="${BACKUP_AGE_IDENTITY:-}"
FILES_ARCHIVE=""

if ! [[ "$TARGET" =~ ^[a-z_][a-z0-9_]{0,62}$ ]]; then
    echo "ERROR: target name must match ^[a-z_][a-z0-9_]*\$ (got '$TARGET')" >&2; exit 2
fi
if [ "$TARGET" = "$DB_NAME" ]; then
    echo "ERROR: refusing to restore into '$TARGET': it equals the production DB_NAME" >&2; exit 2
fi

log() { echo "[$(date '+%F %T %Z')] $*"; }

# ── Pick the backup ─────────────────────────────────────────────────────────
if [ -n "$BACKUP_FILE" ]; then BACKUP_FILE_GIVEN=1; else
    # Newest name (= date) first. Plaintext before encrypted: the server has no private key.
    newest() { find "$BACKUP_DIR/daily" "$BACKUP_DIR/weekly" -type f -name "$1" 2>/dev/null \
        | awk -F/ '{print $NF "\t" $0}' | sort -r | awk -F'\t' 'NR==1 {print $2}'; }
    BACKUP_FILE="$(newest 'rm-*.dump.gz')"
    [ -n "$BACKUP_FILE" ] || BACKUP_FILE="$(newest 'rm-*.dump.gz.*[eg]')"
    FILES_ARCHIVE="$(newest 'files-*.tar.gz')"
fi
[ -n "$BACKUP_FILE" ] && [ -f "$BACKUP_FILE" ] || { echo "ERROR: no backup found under $BACKUP_DIR" >&2; exit 1; }
log "backup: $BACKUP_FILE"

decrypt_stream() {   # writes the gzip'd custom-format dump to stdout
    case "$BACKUP_FILE" in
        *.age)
            [ -n "$BACKUP_AGE_IDENTITY" ] || { echo "ERROR: .age backup needs BACKUP_AGE_IDENTITY" >&2; return 1; }
            age -d -i "$BACKUP_AGE_IDENTITY" "$BACKUP_FILE" ;;
        *.gpg) gpg --batch --quiet --decrypt "$BACKUP_FILE" ;;
        *)     cat "$BACKUP_FILE" ;;
    esac
}

# ── Restore ─────────────────────────────────────────────────────────────────
WORK="$(mktemp -d)" || exit 1
CREATED=0
# Creating databases needs a right the app user usually lacks; the server's postgres account
# has it. Same server only, so a remote DB_HOST never falls back to the local one.
admin() {
    if "$@" 2>"$WORK/err"; then return 0; fi
    case "$PGHOST" in 127.0.0.1|localhost|::1) ;; *) cat "$WORK/err" >&2; return 1 ;; esac
    if ! sudo -n -u postgres true 2>/dev/null; then cat "$WORK/err" >&2; return 1; fi
    # sudo drops PGHOST, PGUSER and PGPASSWORD, so this connects as postgres over the socket.
    sudo -n -u postgres "$1" --port="$PGPORT" "${@:2}"
}
cleanup() {
    local rc=$?
    set +e
    if [ "$CREATED" = "1" ] && [ "$KEEP" != "1" ]; then
        if admin dropdb "$TARGET"; then log "dropped $TARGET"; else log "WARNING: $TARGET is still there; drop it by hand" >&2; fi
    fi
    rm -rf "$WORK"
    exit "$rc"
}
trap cleanup EXIT

START=$(date +%s)
decrypt_stream | gunzip -c > "$WORK/restore.dump" || exit 1
# The app shares this disk: leave plenty of room next to a full copy of the database.
need_mb=$(( $(psql -X -A -t -c "SELECT pg_database_size(current_database())") / 1048576 + 2048 )) || exit 1
free_mb=$(( $(df -Pk "$WORK" | awk 'NR==2 {print $4}') / 1024 ))
[ "$free_mb" -ge "$need_mb" ] || { echo "ERROR: only ${free_mb} MB free, need ${need_mb} MB" >&2; exit 1; }
if [ -n "$(psql -X -A -t -c "SELECT 1 FROM pg_database WHERE datname = '$TARGET'")" ]; then
    echo "ERROR: database $TARGET already exists" >&2; exit 2
fi
admin createdb --owner="$PGUSER" "$TARGET" || { echo "ERROR: could not create $TARGET" >&2; exit 1; }
CREATED=1
log "created $TARGET"
pg_restore --no-owner --no-privileges --exit-on-error -d "$TARGET" "$WORK/restore.dump" || exit 1
log "restore finished in $(( $(date +%s) - START ))s"

# ── Sanity checks ───────────────────────────────────────────────────────────
q() { psql -d "$TARGET" -X -A -t -v ON_ERROR_STOP=1 -c "$1"; }
FAIL=0
for t in Order Payment PgPaymentAttempt PgAllocation PgFinancialEvent; do
    if [ "$(q "SELECT to_regclass('public.\"$t\"') IS NOT NULL")" = "t" ]; then
        log "count \"$t\" = $(q "SELECT count(*) FROM \"$t\"")"
    else
        log "FAIL: table \"$t\" is missing"; FAIL=1
    fi
done
if [ "$FAIL" = "0" ]; then
    log "Payment by status: $(q "SELECT coalesce(string_agg(status::text || '=' || n, ' '), '(none)') FROM (SELECT status, count(*) n FROM \"Payment\" GROUP BY status ORDER BY status) s")"
    DUP=$(q "SELECT count(*) FROM (SELECT \"bankTransactionId\" FROM \"PgAllocation\" GROUP BY 1 HAVING count(*) > 1) d")
    if [ "$DUP" != "0" ]; then log "FAIL: $DUP bankTransactionId values allocated more than once"; FAIL=1; fi
fi

# ── Files archive ───────────────────────────────────────────────────────────
if [ -n "$FILES_ARCHIVE" ]; then
    if tar -tzf "$FILES_ARCHIVE" > "$WORK/list"; then
        log "files archive $FILES_ARCHIVE: $(grep -vc '/$' "$WORK/list" || true) files"
    else
        log "FAIL: $FILES_ARCHIVE cannot be read"; FAIL=1
    fi
    if grep -qx './youpi_pg.sqlite' "$WORK/list"; then
        tar -xzf "$FILES_ARCHIVE" -C "$WORK" ./youpi_pg.sqlite || FAIL=1
        res="$(python3 -c 'import sqlite3, sys; print(sqlite3.connect(sys.argv[1]).execute("PRAGMA integrity_check").fetchone()[0])' "$WORK/youpi_pg.sqlite" 2>&1 || true)"
        log "gateway database integrity: $res"
        [ "$res" = ok ] || FAIL=1
    fi
elif [ -z "${BACKUP_FILE_GIVEN:-}" ]; then
    log "FAIL: no files archive next to the dumps"; FAIL=1
fi

if [ "$KEEP" = "1" ]; then log "kept $TARGET (--keep); drop it yourself when done"; fi
if [ "$FAIL" != "0" ]; then log "restore drill FAILED"; exit 1; fi
log "restore drill OK"
