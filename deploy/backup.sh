#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  Flavrly backup: Postgres, uploads, private uploads (KYC) and the youpi-pg SQLite file.
#
#    deploy/backup.sh              nightly run (deploy/flavrly-jobs.cron), as the app user
#    deploy/backup.sh --predeploy  database only, before a migration (deploy-remote.sh)
#
#  $BACKUP_DIR (default: see pg-env.sh)
#    daily/     rm-<date>.dump.gz     newest 7     files-<date>.tar.gz   newest 3
#    weekly/    the Sunday dumps      newest 4     the Sunday archives   newest 2
#    predeploy/ rm-<date-time>.dump.gz             newest 5
#  With a recipient set, an unencrypted file goes as soon as its encrypted copy exists. Only the
#  newest pair stays, because the restore drill and a quick restore here need it: the private key
#  is not on this server.
#
#  Settings (environment, else apps/web/.env): BACKUP_DIR, YOUPI_DB, PRIVATE_UPLOADS_DIR and,
#  for the off-server copy, RCLONE_REMOTE (e.g. "b2:bucket"), RCLONE_CONFIG (the rclone settings file,
#  when it is not the default one) plus a recipient. Google Drive: scripts/configure-backup.sh sets them.
#    BACKUP_AGE_RECIPIENT=age1...      or BACKUP_GPG_RECIPIENT=<key id>   (age wins)
#  Only ENCRYPTED copies leave the server (threat model T-22) unless
#  BACKUP_ALLOW_PLAINTEXT_OFFHOST=1. The owner keeps the private key offline.
#
#  Any problem ends with a non-zero exit AND a failed status in the PlatformFlag row
#  "last-backup". The app shows that row, or one that is too old, as degraded health and an alert.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail
umask 077

# shellcheck source=deploy/pg-env.sh
. "$(cd "$(dirname "$0")" && pwd)/pg-env.sh" || exit 1

MODE=full
case "${1:-}" in "") ;; --predeploy) MODE=predeploy ;; *) echo "usage: $0 [--predeploy]" >&2; exit 2 ;; esac

load_pg_env || exit 1
BACKUP_DIR="$(backup_dir)"
KEEP_DAILY="$(setting KEEP_DAILY 7)"
KEEP_WEEKLY="$(setting KEEP_WEEKLY 4)"
KEEP_FILES_DAILY="$(setting KEEP_FILES_DAILY 3)"
KEEP_FILES_WEEKLY="$(setting KEEP_FILES_WEEKLY 2)"
RCLONE_REMOTE="$(setting RCLONE_REMOTE)"
RCLONE_PATH="$(setting RCLONE_PATH restaurant-manager)"
RCLONE_CONFIG="$(setting RCLONE_CONFIG)"
if [ -n "$RCLONE_CONFIG" ]; then export RCLONE_CONFIG; else unset RCLONE_CONFIG; fi
BACKUP_AGE_RECIPIENT="$(setting BACKUP_AGE_RECIPIENT)"
BACKUP_GPG_RECIPIENT="$(setting BACKUP_GPG_RECIPIENT)"
BACKUP_ALLOW_PLAINTEXT_OFFHOST="$(setting BACKUP_ALLOW_PLAINTEXT_OFFHOST 0)"
LAST_BACKUP_MARKER="$(setting LAST_BACKUP_MARKER)"
YOUPI_DB="$(setting YOUPI_DB /opt/youpi-pg/data/youpi_pg.sqlite)"
WEB_DIR="$APP_DIR/apps/web"
PRIVATE_UPLOADS_DIR="$(setting PRIVATE_UPLOADS_DIR "$WEB_DIR/private-uploads")"
NGINX_UPLOADS_DIR=/var/www/restaurant-manager/uploads

log() { echo "[$(date '+%F %T %Z')] $*"; }

# ── Status row + clean-up on every exit ─────────────────────────────────────
STEP=start
WORK=""
record() {   # record <json object>, merged into the row, so "at" survives a failure
    psql -X -q -v ON_ERROR_STOP=1 -v v="$1" >/dev/null <<'SQL'
INSERT INTO "PlatformFlag" (key, value, "updatedBy", "updatedAt")
VALUES ('last-backup', :'v'::jsonb, 'backup.sh', now() AT TIME ZONE 'UTC')
ON CONFLICT (key) DO UPDATE
SET value = "PlatformFlag".value || excluded.value, "updatedBy" = 'backup.sh', "updatedAt" = excluded."updatedAt";
SQL
}
on_exit() {
    local rc=$?
    trap - EXIT
    set +e
    [ -n "$WORK" ] && rm -rf "$WORK"
    if [ "$rc" != 0 ]; then
        log "BACKUP FAILED at step: $STEP (exit $rc)" >&2
        if [ "$MODE" = full ]; then
            record "{\"ok\":false,\"step\":\"$STEP\",\"failedAt\":\"$(date -u +%FT%TZ)\"}" || log "could not record the failure" >&2
        fi
    fi
    exit "$rc"
}
trap on_exit EXIT
trap 'exit 143' TERM HUP INT

# ── Helpers ─────────────────────────────────────────────────────────────────
dump_db() {   # dump_db <file>: written as .tmp, checked, then renamed
    pg_dump --no-owner --no-privileges --format=custom | gzip -c > "$1.tmp" || return 1
    gunzip -c "$1.tmp" > "$WORK/check.dump" || return 1
    pg_restore --list "$WORK/check.dump" >/dev/null || return 1
    rm -f "$WORK/check.dump"
    mv "$1.tmp" "$1" || return 1
    log "database: $(du -h "$1" | cut -f1) $1"
}

older_than() {   # older_than <dir> <pattern> <keep>; names sort by date, so a reverse sort is newest first
    find "$1" -maxdepth 1 -type f -name "$2" | sort -r | awk -v keep="$3" 'NR>keep'
}
rotate() {   # rotate <dir> <dumps to keep> <file archives to keep> <unencrypted twins to keep>
    local ext f pattern
    for ext in "" .age .gpg; do
        { older_than "$1" "rm-*.dump.gz$ext" "$2"; older_than "$1" "files-*.tar.gz$ext" "$3"; } \
            | while IFS= read -r f; do rm -f -- "$f"; done
    done
    for pattern in 'rm-*.dump.gz' 'files-*.tar.gz'; do
        older_than "$1" "$pattern" "$4" | while IFS= read -r f; do
            if [ -s "$f.age" ] || [ -s "$f.gpg" ]; then rm -f -- "$f"; fi
        done
    done
    find "$1" -maxdepth 1 -type f -name '*.tmp' -mtime +1 -delete
}

encrypt() {   # encrypt <file>: writes <file>.age or <file>.gpg
    if [ "$ENC_EXT" = .age ]; then
        age -r "$BACKUP_AGE_RECIPIENT" -o "$1$ENC_EXT.tmp" "$1" || return 1
    else
        gpg --batch --yes --trust-model always --encrypt --recipient "$BACKUP_GPG_RECIPIENT" \
            --output "$1$ENC_EXT.tmp" "$1" || return 1
    fi
    mv "$1$ENC_EXT.tmp" "$1$ENC_EXT"
}

size_kb() { if [ -e "$1" ]; then du -skL "$1" | cut -f1; else echo 0; fi; }
require_space() {   # require_space <KB of data to be written>
    local need free
    need=$(( $1 / 1024 + 2048 ))
    free=$(( $(df -Pk "$BACKUP_DIR" | awk 'NR==2 {print $4}') / 1024 ))
    [ "$free" -ge "$need" ] || { log "ERROR: only $free MB free, need $need MB; nothing was written" >&2; return 1; }
}

STEP=setup
mkdir -p "$BACKUP_DIR/daily" "$BACKUP_DIR/weekly" "$BACKUP_DIR/predeploy" || exit 1
# On the backup disk, so the free-space check covers it. A killed run leaves its folder behind.
find "$BACKUP_DIR" -maxdepth 1 -type d -name '.work.*' -mtime +1 -exec rm -rf {} +
WORK="$(mktemp -d "$BACKUP_DIR/.work.XXXXXX")" || exit 1
db_kb=$(( $(psql -X -A -t -c 'SELECT pg_database_size(current_database())') / 1024 )) || exit 1

if [ "$MODE" = predeploy ]; then
    STEP=disk-space
    require_space "$db_kb" || exit 1
    STEP=database
    dump_db "$BACKUP_DIR/predeploy/rm-$(date +%Y%m%d-%H%M%S).dump.gz" || exit 1
    rotate "$BACKUP_DIR/predeploy" 5 0 5 || exit 1
    exit 0
fi

ENC_EXT=""
if [ -n "$BACKUP_AGE_RECIPIENT" ]; then ENC_EXT=.age
elif [ -n "$BACKUP_GPG_RECIPIENT" ]; then ENC_EXT=.gpg; fi

rotate_all() {
    rotate "$BACKUP_DIR/daily" "$KEEP_DAILY" "$KEEP_FILES_DAILY" 1 \
        && rotate "$BACKUP_DIR/weekly" "$KEEP_WEEKLY" "$KEEP_FILES_WEEKLY" 0
}
STEP=disk-space
rotate_all || exit 1   # first, or a disk filled by old copies could never recover
UPLOADS_DIR="$(cd "$WEB_DIR/public/uploads" 2>/dev/null && pwd -P || true)"
NGINX_REAL="$(cd "$NGINX_UPLOADS_DIR" 2>/dev/null && pwd -P || true)"
[ "$NGINX_REAL" != "$UPLOADS_DIR" ] || NGINX_REAL=""
need_kb=$(( db_kb + $(size_kb "$UPLOADS_DIR") + $(size_kb "$PRIVATE_UPLOADS_DIR") + $(size_kb "$NGINX_REAL") + 2 * $(size_kb "$YOUPI_DB") )) || exit 1
[ -z "$ENC_EXT" ] || need_kb=$(( need_kb * 2 ))   # both forms exist side by side for a moment
require_space "$need_kb" || exit 1

DATE="$(date +%F)"
DB_FILE="$BACKUP_DIR/daily/rm-$DATE.dump.gz"
FILES_FILE="$BACKUP_DIR/daily/files-$DATE.tar.gz"

# ── Database ────────────────────────────────────────────────────────────────
STEP=database
dump_db "$DB_FILE" || exit 1

# ── Files ───────────────────────────────────────────────────────────────────
STEP=gateway-database
mkdir "$WORK/files" || exit 1
if [ -f "$YOUPI_DB" ]; then
    # A plain copy of a live SQLite file can be torn; both ways below take a consistent one.
    if command -v sqlite3 >/dev/null 2>&1; then
        sqlite3 "$YOUPI_DB" "VACUUM INTO '$WORK/files/youpi_pg.sqlite'" || exit 1
    else
        python3 -c 'import sqlite3, sys
a = sqlite3.connect(sys.argv[1]); b = sqlite3.connect(sys.argv[2]); a.backup(b); b.close()' \
            "$YOUPI_DB" "$WORK/files/youpi_pg.sqlite" || exit 1
    fi
elif [ -d "$(dirname "$(dirname "$YOUPI_DB")")" ]; then
    log "ERROR: the payment gateway is installed but $YOUPI_DB is missing (set YOUPI_DB)" >&2
    exit 1
else
    log "no payment gateway on this server; skipping its database"
fi

STEP=files
# Links, because uploads may live elsewhere; `tar -h` stores what they point to.
if [ -n "$UPLOADS_DIR" ]; then ln -s "$UPLOADS_DIR" "$WORK/files/uploads" || exit 1; fi
if [ -d "$PRIVATE_UPLOADS_DIR" ]; then ln -s "$PRIVATE_UPLOADS_DIR" "$WORK/files/private-uploads" || exit 1; fi
if [ -n "$NGINX_REAL" ]; then ln -s "$NGINX_REAL" "$WORK/files/nginx-uploads" || exit 1; fi
tar_rc=0
tar -C "$WORK/files" -chzf "$FILES_FILE.tmp" . || tar_rc=$?
# GNU tar exits 1 when a file changed while it was read (someone uploading); that is fine.
[ "$tar_rc" -le 1 ] || exit 1
tar -tzf "$FILES_FILE.tmp" >/dev/null || exit 1
mv "$FILES_FILE.tmp" "$FILES_FILE" || exit 1
log "files: $(du -h "$FILES_FILE" | cut -f1) $FILES_FILE"

# ── Encrypt, weekly copy, rotate ────────────────────────────────────────────
if [ -n "$ENC_EXT" ]; then
    STEP=encryption
    encrypt "$DB_FILE" || exit 1
    encrypt "$FILES_FILE" || exit 1
fi
STEP=rotation
if [ "$(date +%u)" = 7 ]; then
    # Hard links: the same bytes under a second name take no extra space.
    ln -f "$DB_FILE$ENC_EXT" "$FILES_FILE$ENC_EXT" "$BACKUP_DIR/weekly/" || exit 1
fi
rotate_all || exit 1

STEP=status
record "{\"ok\":true,\"at\":\"$(date -u +%FT%TZ)\",\"step\":null,\"offsite\":false}" || exit 1
if [ -n "$LAST_BACKUP_MARKER" ]; then
    date -u +%FT%TZ > "$LAST_BACKUP_MARKER" || log "WARNING: cannot write $LAST_BACKUP_MARKER"
fi

# ── Off-server copy ─────────────────────────────────────────────────────────
if [ -n "$RCLONE_REMOTE" ]; then
    STEP=off-server-copy
    if [ -z "$ENC_EXT" ] && [ "$BACKUP_ALLOW_PLAINTEXT_OFFHOST" != 1 ]; then
        log "ERROR: RCLONE_REMOTE is set without BACKUP_AGE_RECIPIENT or BACKUP_GPG_RECIPIENT; refusing an unencrypted copy" >&2
        exit 3
    fi
    command -v rclone >/dev/null 2>&1 || { log "ERROR: RCLONE_REMOTE is set but rclone is not installed" >&2; exit 1; }
    STEP=off-server-space
    # Empty when the login fails or this kind of storage does not tell; then the copy itself is the test.
    free="$(rclone about "${RCLONE_REMOTE%%:*}:" --json 2>/dev/null | sed -n 's/.*"free": *\([0-9][0-9]*\).*/\1/p')" || free=""
    need=$(( 2 * $(cat "$DB_FILE$ENC_EXT" "$FILES_FILE$ENC_EXT" | wc -c) )) || exit 1
    if [ -n "$free" ] && [ "$free" -lt "$need" ]; then
        log "ERROR: the off-server storage is almost full: $((free / 1048576)) MB free, need $((need / 1048576)) MB" >&2
        exit 1
    fi
    STEP=off-server-copy
    for d in daily weekly; do
        dest="$RCLONE_REMOTE/$RCLONE_PATH/$d"
        rclone mkdir "$dest" || exit 1   # weekly/ has no file before the first Sunday
        rclone copy "$BACKUP_DIR/$d" "$dest" --include "*.gz$ENC_EXT" --transfers=2 --checkers=2 --retries=3 || exit 1
        rclone check "$BACKUP_DIR/$d" "$dest" --one-way --include "*.gz$ENC_EXT" || exit 1   # size and hash
    done
    record '{"offsite":true}' || exit 1
    # Only after a good copy, so an outage never empties the storage. A failure here fails the run:
    # old copies that stay would fill the storage unseen.
    STEP=off-server-cleanup
    export RCLONE_DRIVE_USE_TRASH=false   # files in Google Drive's bin still count against the storage
    rclone delete "$RCLONE_REMOTE/$RCLONE_PATH/daily" --min-age "${KEEP_DAILY}d" || exit 1
    rclone delete "$RCLONE_REMOTE/$RCLONE_PATH/weekly" --min-age "$((KEEP_WEEKLY * 7))d" || exit 1
    log "off-server copy done"
else
    log "WARNING: no off-server copy (RCLONE_REMOTE is not set): losing this server loses these backups"
fi
log "backup OK"
