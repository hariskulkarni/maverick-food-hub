#!/usr/bin/env bash
# Checks what may be read by others: the public log of server-ops.sh, and the process list during
# a cron job. Everything on the server is replaced by stubs. Run: bash scripts/tests/server-ops.test.sh
# shellcheck disable=SC2016  # the stubs expand their own variables
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)" || exit 1
T="$(mktemp -d)" || exit 1
trap 'rm -rf "$T"' EXIT
FAILS=0
is() { if [ "$2" = "$3" ]; then echo "  ok   $1"; else echo "  FAIL $1 (got '$2', want '$3')"; FAILS=$((FAILS + 1)); fi; }
stub() { printf '#!/usr/bin/env bash\n%s\n' "$2" > "$T/bin/$1"; chmod +x "$T/bin/$1"; }

APP="$T/app"; export T
mkdir -p "$T/bin" "$APP/apps/web" "$APP/deploy" "$APP/scripts"
git init -q "$APP"
( cd "$APP" && git -c user.email=t@t -c user.name=t -c commit.gpgsign=false commit -q --allow-empty -m first )
printf 'DATABASE_URL=postgresql://x\nINTERNAL_CRON_SECRET="cron-value-1"\nOTP_DEMO_MODE=true\n' > "$APP/apps/web/.env"
printf 'SMS_TEMPLATE_ORDER_PLACED=\n' > "$APP/deploy/.env.production.example"
cp "$REPO_ROOT/deploy/flavrly-jobs.cron" "$APP/deploy/"
echo 'echo "WARNING: no copy (RCLONE_REMOTE is not set)"; exit 3' > "$APP/deploy/backup.sh"
echo 'console.log("added VAPID_SUBJECT to .env")' > "$APP/scripts/ensure-vapid.cjs"
stub npm 'exit 0'
stub npx 'echo "  skip ORD-AB12CD (OUT_FOR_DELIVERY): x"'
stub pm2 'echo "[]"'
stub sleep 'exit 0'
stub curl 'echo "$*" >> "$T/args"; for a; do case "$a" in @*) cat "${a#@}" >> "$T/headers" ;; esac; done'
ops() { OUT="$(PATH="$T/bin:$PATH" APP_DIR="$APP" bash "$REPO_ROOT/scripts/server-ops.sh" "$@" 2>&1)"; RC=$?; }
names() { grep -cE '[A-Z]+_[A-Z]+' <<<"$OUT"; }

echo "== public log"
for a in status notify-check code-errors push-keys novaryq-on signups-closed; do ops "$a"; is "$a: exit code" "$RC" 0; is "$a: no setting names" "$(names)" 0; done
ops status; is "status gives totals" "$(grep -c 'settings checked, [0-9]* missing' <<<"$OUT")" 1
is "status hides order codes" "$(grep -c 'AB12CD' <<<"$OUT")" 0
ops backup-now; is "backup: its own exit code" "$RC" 3; is "backup: no setting names" "$(names)" 0
ops cleanup-stale-orders-dryrun; is "cleanup: code hidden, status kept" "$OUT" "  skip [order] (OUT_FOR_DELIVERY): x"

printf '%s\n' 'echo "count \"Order\" = 4821"; echo "count \"Payment\" = 0"; echo "Payment by status: CAPTURED=77"; exit 1' > "$APP/deploy/restore-drill.sh"
ops restore-drill; is "drill: its own exit code" "$RC" 1
is "drill: only empty tables show a number" "$OUT" $'count "Order" = [some]\ncount "Payment" = 0\nPayment by status: [hidden]'

stub npx 'echo "$*" >> "$T/npx"; echo "Finished. See the audit log for what changed."'
ops old-passwords-reset; is "old passwords: applies" "$(grep -c 'reset-published-passwords.ts --apply' "$T/npx")" 1; is "old passwords: nothing but done in the log" "$OUT" "Finished. See the audit log for what changed."

: > "$T/npx"; ops tutorials-update; is "tutorials: a failed backup stops it" "$RC:$(grep -c '' "$T/npx")" 1:0
ops tutorials-preview; is "tutorials: the preview changes nothing" "$RC:$(grep -c -- '--dry-run' "$T/npx"):$(grep -c '' "$T/npx")" 0:2:2
: > "$T/npx"; ops customers-remove 35; is "customers: a failed backup stops it" "$RC:$(grep -c '' "$T/npx")" 1:0
echo 'exit 0' > "$APP/deploy/backup.sh"
for n in '' 0 '3;5'; do ops customers-remove "$n"; is "customers: '$n' is refused" "$RC:$(grep -c '' "$T/npx")" 1:0; done
stub npx 'echo "$*" >> "$T/npx"; echo "will be removed: 35"; exit 1'
ops customers-remove 35; is "customers: passes the number, keeps the exit code" "$RC:$(cat "$T/npx")" "1:tsx scripts/remove-customers.ts --apply --expect 35"
is "customers: no numbers in the log" "$(grep -c '[0-9]' <<<"$OUT")" 0
cp "$REPO_ROOT/deploy/pg-env.sh" "$APP/deploy/"
export BACKUP_DIR="$T/backups"; mkdir -p "$BACKUP_DIR/daily"
: > "$T/npx"; ops clean-start-apply 35; is "clean start: no backup to set aside stops it" "$RC:$(grep -c '' "$T/npx")" 1:0
echo dump > "$BACKUP_DIR/daily/rm-$(date +%F).dump.gz"
for n in '' 0 '3;5'; do ops clean-start-apply "$n"; is "clean start: '$n' is refused" "$RC:$(grep -c '' "$T/npx")" 1:0; done
ops clean-start-apply 35 --other; is "clean start: an unknown option is refused" "$RC:$(grep -c '' "$T/npx")" 1:0
stub npx 'echo "$*" >> "$T/npx"; echo "clean-start: DONE: 35 orders"; echo "Failing row contains (Asha)"; echo "clean-start: bye"; exit 1'
ops clean-start-apply 35 --keep-paid-records; is "clean start: passes number and option, keeps the exit code" "$RC:$(cat "$T/npx")" "1:tsx scripts/clean-start.ts --apply --expect 35 --keep-paid-records"
is "clean start: only its own lines in the log, no numbers" "$OUT" $'backup done\nclean-start: DONE: [n] orders\nclean-start: bye'
is "clean start: the backup is set aside" "$(cat "$BACKUP_DIR"/before-clean-start-*/rm-*.dump.gz | sort -u)" dump
echo 'exit 3' > "$APP/deploy/backup.sh"; : > "$T/npx"
ops clean-start-apply 35; is "clean start: a failed backup stops it" "$RC:$(grep -c '' "$T/npx")" 1:0
ops clean-start-preview; is "clean start: the preview never applies" "$(cat "$T/npx")" "tsx scripts/clean-start.ts"
unset BACKUP_DIR
is "node-22: a failed download changes nothing" "$(HOME="$T/home" PATH="$T/bin:$PATH" APP_DIR="$APP" bash "$REPO_ROOT/scripts/server-ops.sh" node-22 2>&1 | grep -c 'Nothing was changed')" 1

echo "== maps"
mkdir -p "$APP/scripts/maps"
echo 'echo "roads $*" >> "$T/roads"; [ ! -f "$T/no-$1" ]' > "$APP/scripts/maps/roads-server.sh"
echo 'echo "search $*" >> "$T/search"; [ "$1" != install ] || echo "sets PHOTON_URL"; [ ! -f "$T/no-search-$1" ]' > "$APP/scripts/maps/search-server.sh"
stub sudo '[ ! -f "$T/no-sudo" ] || exit 1; shift; exec "$@"'
stub free 'echo Mem'
stub pm2 'echo "$*" >> "$T/pm2"'
roads() { : > "$T/roads"; : > "$T/pm2"; ops "$@" <<<data; }
uses() { grep -c '^VALHALLA_URL=http://127.0.0.1:8002$' "$APP/apps/web/.env"; }
sum="$(printf 'a%.0s' $(seq 64))"
chmod 600 "$APP/apps/web/.env"; before="$(cat "$APP/apps/web/.env")"
same() { [ "$(cat "$APP/apps/web/.env")" = "$before" ] && echo yes || echo no; }
roads maps-check; is "check: reads only, no setting names" "$RC:$(names):$(grep -cE 'install|uninstall' "$T/roads"):$(grep -c '' "$T/pm2"):$(same)" 0:0:0:0:yes
roads maps-install-roads 'x;y'; is "install: a bad checksum is refused" "$RC:$(grep -c '' "$T/roads")" 1:0
touch "$T/no-check"; roads maps-install-roads "$sum"; is "install: too little room changes nothing" "$RC:$(grep -c install "$T/roads"):$(same)" 1:0:yes; rm "$T/no-check"
touch "$T/no-sudo"; roads maps-install-roads "$sum"; is "install: no sudo changes nothing" "$RC:$(grep -c '' "$T/roads"):$(same)" 3:0:yes; rm "$T/no-sudo"
touch "$T/no-install"; roads maps-install-roads "$sum"; is "install: an engine that does not answer leaves the site alone" "$RC:$(grep -c '' "$T/pm2"):$(same)" 1:0:yes; rm "$T/no-install"
curl_ok="$(cat "$T/bin/curl")"; stub curl 'exit 1'
roads maps-install-roads "$sum"; is "install: an unhealthy site gets its old settings back" "$RC:$(grep -c restart "$T/pm2"):$(same)" 1:2:yes
printf '%s\n' "$curl_ok" > "$T/bin/curl"
roads maps-install-roads "$sum"; is "install: the site uses it, one restart" "$RC:$(uses):$(grep -c restart "$T/pm2"):$(names)" 0:1:1:0
# shellcheck disable=SC2012
is "install: .env stays private, other settings stay" "$(ls -l "$APP/apps/web/.env" | cut -c1-10):$(grep -c '^OTP_DEMO_MODE=' "$APP/apps/web/.env")" "-rw-------:1"
roads maps-install-roads "$sum"; is "refresh: no restart" "$RC:$(uses):$(grep -c '' "$T/pm2")" 0:1:0
stub curl 'exit 1'; roads maps-remove; is "remove: stops when the site is not healthy" "$RC:$(uses):$(grep -c uninstall "$T/roads")" 1:1:0
printf '%s\n' "$curl_ok" > "$T/bin/curl"
roads maps-remove; is "remove: setting and engine gone" "$RC:$(uses):$(grep -c uninstall "$T/roads"):$(same)" 0:0:1:yes
search() { : > "$T/search"; roads "$@"; }
finds() { grep -c '^PHOTON_URL=http://127.0.0.1:2322$' "$APP/apps/web/.env"; }
touch "$T/no-sudo"; search maps-install-search; is "search: no sudo changes nothing" "$RC:$(grep -c '' "$T/search"):$(same)" 3:0:yes; rm "$T/no-sudo"
touch "$T/no-search-install"; search maps-install-search; is "search: a failed install leaves the site alone" "$RC:$(grep -c '' "$T/pm2"):$(same)" 1:0:yes; rm "$T/no-search-install"
stub curl 'exit 1'; search maps-install-search; is "search: an unhealthy site gets its old settings back" "$RC:$(grep -c restart "$T/pm2"):$(same)" 1:2:yes
printf '%s\n' "$curl_ok" > "$T/bin/curl"
search maps-install-search; is "search: the site uses it, one restart, no setting names" "$RC:$(finds):$(grep -c restart "$T/pm2"):$(names)" 0:1:1:0
search maps-install-search; is "search: a refresh does not restart the site" "$RC:$(finds):$(grep -c '' "$T/pm2")" 0:1:0
search maps-remove; is "search: removing the roads leaves it alone" "$RC:$(finds):$(grep -c uninstall "$T/search")" 0:1:0
stub curl 'exit 1'; search maps-remove-search; is "search: remove stops when the site is not healthy" "$RC:$(finds):$(grep -c uninstall "$T/search")" 1:1:0
printf '%s\n' "$curl_ok" > "$T/bin/curl"
search maps-remove-search; is "search: setting and program gone, roads untouched" "$RC:$(finds):$(grep -c uninstall "$T/search"):$(grep -c uninstall "$T/roads"):$(same)" 0:0:1:0:yes
is "nothing left in /var/tmp" "$(find /var/tmp -maxdepth 1 -name 'flavrly-roads.*' 2>/dev/null | grep -c '')" 0

echo "== e-mail settings"
# A mail server that, like Hostinger, takes only the login mailbox as the sender.
mkdir -p "$APP/apps/web/node_modules/nodemailer"
cat > "$APP/apps/web/node_modules/nodemailer/index.js" <<'JS'
exports.createTransport = (o) => ({ sendMail: async (m) => {
  const no = (code, responseCode) => { throw Object.assign(new Error(`refused ${o.auth.user}`), { code, responseCode }); };
  if (!o.requireTLS || o.auth.pass !== 'right-key') no('EAUTH', 535);
  if (m.from !== o.auth.user) no('EENVELOPE', 553);
  require('fs').appendFileSync(process.env.T + '/mails', `${m.from}>${m.to}\n`);
} });
JS
mail() { printf 'login@flavrly.in\n%s\n' "$1" | PATH="$T/bin:$PATH" HOME="$T/home" APP_DIR="$APP" SMTP_HOST="${HOST:-smtp.hostinger.com}" SMTP_FROM="${2:-}" bash "$REPO_ROOT/scripts/configure-email.sh" 2>&1; }
before="$(cat "$APP/apps/web/.env")"
OUT="$(mail wrong-key)"; is "a refused login changes nothing" "$(cat "$APP/apps/web/.env")" "$before"
mail 'a"b' >/dev/null; mail 'a$b' >/dev/null; mail right-key 'x y@z' >/dev/null; is "odd values change nothing" "$(cat "$APP/apps/web/.env")" "$before"
OUT="$(mail right-key noreply@flavrly.in)"; is "a refused sender fails the run and changes nothing" "$?:$(grep -c 553 <<<"$OUT"):$(cat "$APP/apps/web/.env")" "1:1:$before"
is "the account is not in the log" "$(grep -c 'login@' <<<"$OUT")" 0
OUT="$(HOST=smtp-relay.brevo.com mail right-key)"; is "Brevo without a sender is refused" "$?" 1
for v in 'x y@z.in' $'a@b.in\nOTP_DEMO_MODE=true' 'a@b'; do OUT="$(NEXT_PUBLIC_CAREERS_EMAIL="$v" mail right-key)"; is "a bad public address changes nothing" "$?:$(cat "$APP/apps/web/.env")" "1:$before"; done
is "no test mail so far" "$(cat "$T/mails" 2>/dev/null)" ""
curl_ok="$(cat "$T/bin/curl")"; stub curl 'exit 1'
OUT="$(mail right-key)"; is "an unhealthy site gets its old settings back" "$?:$(cat "$APP/apps/web/.env")" "4:$before"
printf '%s\n' "$curl_ok" > "$T/bin/curl"; : > "$T/mails"
printf 'SMTP_PASS=old\n' >> "$APP/apps/web/.env"
OUT="$(mail right-key)"; is "written once" "$(grep -c '^SMTP_PASS=' "$APP/apps/web/.env"):$(grep -c '^SMTP_PASS=right-key$' "$APP/apps/web/.env")" 1:1
is "other settings stay" "$(grep -c '^OTP_DEMO_MODE=' "$APP/apps/web/.env")" 1
is "the key is not in the log" "$(grep -cE 'right-key|login' <<<"$OUT")" 0
is "one test mail, to itself; the login is the sender" "$(cat "$T/mails"):$(grep -c '^SMTP_FROM=login@flavrly.in$' "$APP/apps/web/.env")" "login@flavrly.in>login@flavrly.in:1"
is "no public address unless given" "$(grep -c '^NEXT_PUBLIC_' "$APP/apps/web/.env"):$(grep -c deploy <<<"$OUT")" 0:0
printf 'NEXT_PUBLIC_SUPPORT_EMAIL=old@flavrly.in\nNEXT_PUBLIC_CAREERS_EMAIL=jobs@flavrly.in\n' >> "$APP/apps/web/.env"
OUT="$(NEXT_PUBLIC_SUPPORT_EMAIL=support@flavrly.in NEXT_PUBLIC_PRIVACY_EMAIL=privacy@flavrly.in mail right-key)"
is "public addresses: given ones written once, the other kept" "$(grep '^NEXT_PUBLIC_' "$APP/apps/web/.env" | sort)" $'NEXT_PUBLIC_CAREERS_EMAIL=jobs@flavrly.in\nNEXT_PUBLIC_PRIVACY_EMAIL=privacy@flavrly.in\nNEXT_PUBLIC_SUPPORT_EMAIL=support@flavrly.in'
is "the run says a deploy is needed" "$(grep -c 'after a deploy' <<<"$OUT")" 1

echo "== legal details"
# Ten lines: name, form, address, officer, designation, e-mail, phone, care phone, FSSAI, GSTIN.
legal() { printf '%s\n' "$@" | PATH="$T/bin:$PATH" HOME="$T/home" APP_DIR="$APP" bash "$REPO_ROOT/scripts/configure-legal.sh" 2>&1; }
good=('Example Foods & Co' 'Partnership firm' '1 Test Road, Testpur 000000' 'Test Person' Manager officer@example.in '+91 00000 00000' '0000 000000' 10000000000000 00AAAAA0000A1Z0)
before="$(cat "$APP/apps/web/.env")"
same() { [ "$(cat "$APP/apps/web/.env")" = "$before" ] && echo yes || echo no; }
for bad in '0:a"b' '0:a$(id)' '2:a`id`' '2:a#b' $'2:a\nb' '5:not-an-address' '6:12' '8:123' '9:abc'; do
  v=("${good[@]}"); v[${bad%%:*}]="${bad#*:}"
  OUT="$(legal "${v[@]}")"; is "legal: a bad value changes nothing (field ${bad%%:*})" "$?:$(same)" 1:yes
done
OUT="$(legal '' '' '' '' '' '' '' '' '' '')"; is "legal: all empty is refused" "$?:$(same)" 1:yes
curl_ok="$(cat "$T/bin/curl")"; stub curl 'exit 1'
OUT="$(legal "${good[@]}")"; is "legal: an unhealthy site gets its old settings back" "$?:$(same)" 4:yes
printf '%s\n' "$curl_ok" > "$T/bin/curl"
OUT="$(legal "${good[@]}")"; is "legal: saved, no value or setting name in the log" "$?:$(grep -cE 'Example|Person|0000|officer@|AAAAA' <<<"$OUT"):$(names)" 0:0:0
is "legal: read back as entered" "$(set -a; . "$APP/apps/web/.env"; echo "$NEXT_PUBLIC_LEGAL_NAME|$NEXT_PUBLIC_LEGAL_ADDRESS|$NEXT_PUBLIC_GSTIN")" 'Example Foods & Co|1 Test Road, Testpur 000000|00AAAAA0000A1Z0'
OUT="$(legal 'New Name' '' '' '' '' '' '' '' '' '')"; is "legal: an empty field keeps its value, a given one is written once" "$(grep -c '^NEXT_PUBLIC_LEGAL_NAME=' "$APP/apps/web/.env"):$(grep -c 'New Name' "$APP/apps/web/.env"):$(grep -c '^NEXT_PUBLIC_GRIEVANCE_NAME="Test Person"$' "$APP/apps/web/.env")" 1:1:1

echo "== cron jobs"
: > "$T/args"; : > "$T/headers"
jobs="$(grep -E '^[^#[:space:]].* curl ' "$REPO_ROOT/deploy/flavrly-jobs.cron")"
while IFS= read -r line; do
  cmd="${line#* deploy }"; cmd="${cmd//\/opt\/restaurant-manager/$APP}"; cmd="${cmd%% >> *}"
  PATH="$T/bin:$PATH" bash -c "$cmd" || is "runs: $cmd" failed ok
done <<<"$jobs"
is "every job calls curl" "$(grep -c 'https://' "$T/args")" "$(grep -c '' <<<"$jobs")"
is "every job sends the secret" "$(grep -cx 'x-internal-secret: cron-value-1' "$T/headers")" "$(grep -c '' <<<"$jobs")"
is "the secret is in no argument" "$(grep -c 'cron-value-1' "$T/args")" 0
is "no % in a job (cron reads it as a new line)" "$(grep -c '%' <<<"$jobs")" 0

echo; [ "$FAILS" = 0 ] && echo "all passed" || { echo "$FAILS failed"; exit 1; }
