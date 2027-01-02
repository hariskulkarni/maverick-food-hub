#!/usr/bin/env bash
# Off-server backups in Google Drive, from the owner's Mac to the nightly run and back. rclone, age, gh and
# Postgres are replaced by stubs; nothing leaves this computer. Run: bash scripts/tests/backup-drive.test.sh
# shellcheck disable=SC2010,SC2016,SC2034  # the stubs expand their own variables; the file names are known
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)" || exit 1
T="$(mktemp -d)" || exit 1
trap 'rm -rf "${T:?}"' EXIT
FAILS=0
is() { if [ "$2" = "$3" ]; then echo "  ok   $1"; else echo "  FAIL $1 (got '$2', want '$3')"; FAILS=$((FAILS + 1)); fi; }
stub() { printf '#!/usr/bin/env bash\n%s\n' "$2" > "$T/bin/$1"; chmod +x "$T/bin/$1"; }
# shellcheck disable=SC2012  # one known file
mode() { ls -ld "$1" | cut -c1-10; }
has() { grep -c -- "$1" "$2" 2>/dev/null; }

export T HOME="$T/home"
unset RCLONE_CONFIG RCLONE_REMOTE BACKUP_DIR BACKUP_AGE_RECIPIENT
DRIVE="$T/drive/Flavrly-backup/restaurant-manager"
APP="$T/app"; BACKUPS="$T/backups"
PUB="age1$(printf 'q%.0s' $(seq 58))"; export PUB
mkdir -p "$T/bin" "$T/drive" "$HOME/Downloads" "$APP/apps/web" "$APP/deploy"

# rclone: "flavrly-drive:x" is the folder $T/drive/x. Every call and its settings file are written down.
cat > "$T/bin/rclone" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
conf="${RCLONE_CONFIG:-}"; inc='*'; age=''; pos=()
echo "$* trash=${RCLONE_DRIVE_USE_TRASH:-}" >> "$T/args"
while [ $# -gt 0 ]; do case "$1" in
  --config) conf="$2"; shift ;; --include) inc="$2"; shift ;; --min-age) age="${2%d}"; shift ;; --*) ;; *) pos+=("$1") ;;
esac; shift; done
at() { case "$1" in flavrly-drive:*) echo "$T/drive/${1#*:}" ;; *) echo "$1" ;; esac; }
grep -qx '\[flavrly-drive\]' "$conf" || { echo "no such remote" >&2; exit 1; }
cmd="${pos[0]}"; [ ! -e "$T/fail-$cmd" ] || exit 1
case "$cmd" in
  config) [ -e "$T/no-refresh" ] && t='{"access_token":"at"}' || t='{"access_token":"at","refresh_token":"TOKEN-1"}'; echo "token = $t" >> "$conf" ;;
  about) printf '{\n\t"total": 100,\n\t"free": %s\n}\n' "$(cat "$T/free")" ;;
  mkdir) mkdir -p "$(at "${pos[1]}")" ;;
  copy) src="$(at "${pos[1]}")"; dst="$(at "${pos[2]}")"
    if [ -f "$src" ]; then cp -p "$src" "$dst/"; else find "$src" -maxdepth 1 -type f -name "$inc" -exec cp -p {} "$dst/" \;; fi
    [ ! -e "$T/cut-upload" ] || for f in "$dst"/*; do : > "$f"; done ;;
  check) src="$(at "${pos[1]}")"; for f in "$src"/$inc; do [ ! -e "$f" ] || cmp -s "$f" "$(at "${pos[2]}")/${f##*/}" || exit 1; done ;;
  lsf) cd "$(at "${pos[1]}")" && find . -maxdepth 1 -type f -name "$inc" | sed 's#^\./##' ;;
  delete) [ -d "$(at "${pos[1]}")" ] || exit 3; find "$(at "${pos[1]}")" -type f -mtime +"$((age - 1))" -exec rm -f {} + ;;
esac
SH
chmod +x "$T/bin/rclone"
echo 50000000000 > "$T/free"
# age: "encrypted" is a first line in front of the data; only the right key file takes it off.
stub age 'in="${!#}"; while [ $# -gt 0 ]; do case "$1" in -d) d=1 ;; -i) key="$2" ;; -o) out="$2" ;; -r) [ "$2" = "$PUB" ] || exit 1 ;; esac; shift; done
if [ -n "${d:-}" ]; then grep -q KEY-1 "$key" || exit 1; tail -n +2 "$in" > "$out"; else { echo sealed; cat "$in"; } > "$out"; fi'
stub age-keygen 'if [ "$1" = -o ]; then echo "AGE-SECRET KEY-1" > "$2"; echo "$2" >> "$T/keygen"; else echo "$PUB"; fi'
stub gh 'echo "gh $*" >> "$T/args"; if [ "$1" = auth ]; then [ ! -e "$T/no-login" ]; else cat > "$T/secret-$3"; fi'
stub psql 'case "$*" in *pg_database_size*) echo 1048576 ;; *) echo "$*" >> "$T/flag"; cat > /dev/null ;; esac'
stub pg_dump 'echo "the database"'
stub pg_restore 'exit 0'
stub sudo 'exit 1'
export PATH="$T/bin:$PATH"

echo "== the owner's Mac"
mac() { OUT="$(bash "$REPO_ROOT/scripts/backup-drive-mac.sh" "$@" 2>&1)"; RC=$?; }
K="$HOME/flavrly-backup-key"
touch "$T/no-login"; mac; is "without a GitHub login nothing starts" "$RC:$(has config "$T/args"):$([ -e "$K" ] && echo made)" 1:0:; rm "$T/no-login"
echo '{"web":{"client_id":"signin","client_secret":"S"}}' > "$HOME/Downloads/client_secret_web.json"
mac; is "the sign-in client is not taken" "$RC:$(grep -c 'no Desktop client' <<<"$OUT")" 1:1
echo '{"installed":{"client_id":"desk.apps","project_id":"p","client_secret":"CLIENT-1","redirect_uris":["http://localhost"]}}' > "$HOME/Downloads/client_secret_desk.json"
touch "$T/fail-config"; mac; is "no Allow: stops, nothing sent" "$RC:$(ls "$T" | grep -c '^secret-')" 1:0; rm "$T/fail-config"
touch "$T/no-refresh"; mac; is "no lasting access: stops, nothing sent" "$RC:$(ls "$T" | grep -c '^secret-')" 1:0; rm "$T/no-refresh"
mac; is "connects" "$RC" 0
is "one key pair, also after the failed tries" "$(has . "$T/keygen")" 1
is "private files" "$(mode "$K"):$(mode "$K/backup-key.txt"):$(mode "$K/rclone.conf")" "drwx------:-rw-------:-rw-------"
is "asks only for its own files" "$(grep '^scope' "$K/rclone.conf")" "scope = drive.file"
is "GitHub gets the login and the public key" "$(cmp "$T/secret-BACKUP_RCLONE_CONF" "$K/rclone.conf" && cat "$T/secret-BACKUP_AGE_RECIPIENT")" "$PUB"
is "the private key goes nowhere" "$(cat "$T"/secret-* | grep -c 'KEY-1')" 0
is "nothing secret on the screen or in arguments" "$(grep -cE 'TOKEN-1|CLIENT-1|KEY-1' <<<"$OUT"):$(grep -cE 'TOKEN-1|CLIENT-1|KEY-1' "$T/args")" 0:0

echo "== the server"
cp "$REPO_ROOT/deploy/backup.sh" "$REPO_ROOT/deploy/pg-env.sh" "$APP/deploy/"
printf 'DATABASE_URL=postgresql://u:p@127.0.0.1:5432/db\nBACKUP_DIR=%s\nYOUPI_DB=%s/none/data/x\nRCLONE_REMOTE=old:place\nOTHER=1' "$BACKUPS" "$T" > "$APP/apps/web/.env"
chmod 600 "$APP/apps/web/.env"; before="$(cat "$APP/apps/web/.env")"
CONF="$HOME/.config/rclone/flavrly-backup.conf"
server() { OUT="$(printf '%s\n%s\n' "${1-$PUB}" "${2-$(cat "$K/rclone.conf")}" | APP_DIR="$APP" bash "$REPO_ROOT/scripts/configure-backup.sh" 2>&1)"; RC=$?; }
same() { [ "$(cat "$APP/apps/web/.env")" = "$before" ] && echo yes || echo no; }
night() { : > "$T/flag"; APP_DIR="$APP" bash "$APP/deploy/backup.sh" > "$T/night.log" 2>&1; RC=$?; }
server 'age1$(id)'; is "a bad key changes nothing" "$RC:$(same)" 1:yes
server "$PUB" '[other]'; is "a bad login changes nothing" "$RC:$(same)" 1:yes
touch "$T/fail-about"; server; is "a refused login changes nothing" "$RC:$(same):$([ -e "$CONF" ] && echo saved)" 1:yes:; rm "$T/fail-about"
touch "$T/fail-copy"; server; is "a failed upload puts the old settings back and names the step" "$RC:$(same):$(grep -c 'step: off-server-copy' <<<"$OUT")" 1:yes:1; rm "$T/fail-copy"
server; is "connects, makes a backup, finds it in Drive" "$RC:$(ls "$DRIVE/daily" | grep -c "$(date +%F).*age$")" 0:2
is "only encrypted files in Drive" "$(find "$DRIVE" -type f ! -name '*.age' | grep -c '')" 0
is "settings written once, others stay, files private" "$(grep -c '^RCLONE_REMOTE=' "$APP/apps/web/.env"):$(grep -c '^OTHER=1$' "$APP/apps/web/.env"):$(mode "$APP/apps/web/.env"):$(mode "$CONF")" "1:1:-rw-------:-rw-------"
is "public log: no secret, setting, address or size" "$(grep -cE 'TOKEN-1|CLIENT-1|age1|[A-Z]+_[A-Z]+|/|[0-9]' <<<"$OUT")" 0

echo "== every night"
touch -t 202001010000 "$DRIVE/daily/rm-2020-01-01.dump.gz.age" "$DRIVE/weekly/rm-2020-01-01.dump.gz.age"
night; is "old copies go, today's stay" "$RC:$(find "$DRIVE" -name '*2020*' | grep -c ''):$(ls "$DRIVE/daily" | grep -c '')" 0:0:2
is "removed for good, not into the bin" "$(grep '^delete' "$T/args" | grep -vc 'trash=false')" 0
failed() { echo "$RC:$(grep -c "\"ok\":false,\"step\":\"$1\"" "$T/flag")"; }   # the row that raises the alert
echo 10 > "$T/free"; night; is "a full Drive raises the alert" "$(failed off-server-space)" 1:1; echo 50000000000 > "$T/free"
touch "$T/cut-upload"; night; is "a damaged copy raises the alert" "$(failed off-server-copy)" 1:1; rm "$T/cut-upload"
touch "$T/fail-copy"; : > "$T/args"; night; is "a failed copy raises the alert and removes nothing" "$(failed off-server-copy):$(has '^delete' "$T/args")" 1:1:0; rm "$T/fail-copy"
touch "$T/fail-delete"; night; is "old copies that stay raise the alert" "$(failed off-server-cleanup)" 1:1; rm "$T/fail-delete"
night; is "good again" "$RC:$(has '"offsite":true' "$T/flag")" 0:1

echo "== back to the Mac"
echo old > "$DRIVE/daily/rm-2020-01-01.dump.gz.age"
mac fetch; is "fetch opens the newest backup" "$RC:$(gzip -dc "$HOME"/flavrly-restore-*/rm-*.dump.gz 2>/dev/null)" "0:the database"
echo other > "$K/backup-key.txt"; sleep 1; mac fetch; is "a wrong key is reported" "$RC:$(grep -c 'does not open' <<<"$OUT")" 1:1

echo "== programs missing on the server"
mkdir "$T/new"; mv "$T/bin/rclone" "$T/new/rclone"
( cd "$T" && mkdir -p rclone-v1.75.1-linux-amd64 && cp new/rclone rclone-v1.75.1-linux-amd64/ && python3 -m zipfile -c rclone.zip rclone-v1.75.1-linux-amd64 )
SYS="$(printf '%s' "$T/bin:/usr/bin:/bin:/usr/sbin:/sbin")"
before="$(cat "$APP/apps/web/.env")"
stub uname 'echo x86_64'
stub curl 'cp "$T/rclone.zip" "${!#}"'
export LOGIN; LOGIN="$(cat "$K/rclone.conf")"
PATH="$SYS" server "$PUB" "$LOGIN"; is "no sudo: stops, nothing changed" "$RC:$(same)" 1:yes
stub sudo 'shift; [ "$1" != install ] || { cp "$4" "$T/bin/rclone"; chmod +x "$T/bin/rclone"; }'
PATH="$SYS" server "$PUB" "$LOGIN"; is "a wrong checksum is not installed" "$RC:$(grep -c checksum <<<"$OUT"):$([ -e "$T/bin/rclone" ] && echo installed)" 1:1:
stub sha256sum 'exit 0'
PATH="$SYS" server "$PUB" "$LOGIN"; is "rclone is installed and used" "$RC:$(grep -c DONE <<<"$OUT")" 0:1

echo; [ "$FAILS" = 0 ] && echo "all passed" || { echo "$FAILS failed"; exit 1; }
