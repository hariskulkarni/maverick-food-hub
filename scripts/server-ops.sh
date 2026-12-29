#!/usr/bin/env bash
#
# Runs ON THE VPS. A small, fixed set of owner-triggered maintenance actions,
# invoked by .github/workflows/server-ops.yml (Actions → "Server ops" → Run workflow).
#
#   bash scripts/server-ops.sh status            # read-only: commit, pm2, cron, env NAMES, firing alerts
#   bash scripts/server-ops.sh install-cron      # install deploy/flavrly-jobs.cron into /etc/cron.d (needs sudo -n)
#   bash scripts/server-ops.sh backup-now        # run deploy/backup.sh now
#   bash scripts/server-ops.sh backup-status     # read-only: newest backups and their age; fails when older than 30 h
#   bash scripts/server-ops.sh restore-drill     # restore the newest backup into a throwaway database, check, drop it
#   bash scripts/server-ops.sh notify-check      # read-only: which push, e-mail and SMS settings exist (never values)
#   bash scripts/server-ops.sh push-keys         # make the web push keys when .env has none (never replaces), restart
#   bash scripts/server-ops.sh novaryq-on        # NOVARYQ_INTEGRATION_ENABLED=true in .env, then restart rm-web
#   bash scripts/server-ops.sh novaryq-off       # NOVARYQ_INTEGRATION_ENABLED=false in .env, then restart rm-web
#   bash scripts/server-ops.sh signups-open      # ALLOW_CUSTOMER_SELF_SIGNUP=true (anyone can sign up), restart
#   bash scripts/server-ops.sh signups-closed    # ALLOW_CUSTOMER_SELF_SIGNUP=false (invite-only), restart
#   bash scripts/server-ops.sh cleanup-stale-orders-dryrun  # list stuck orders >7d (no change)
#   bash scripts/server-ops.sh cleanup-stale-orders-apply   # cancel stuck orders >7d
#
# Never prints secret values: env checks report only whether a name is set, and the names themselves
# only when run at a terminal on the server (not in the GitHub log).
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/restaurant-manager}"
WEB_DIR="$APP_DIR/apps/web"
PM2_APP="${PM2_APP:-rm-web}"
CRON_SRC="$APP_DIR/deploy/flavrly-jobs.cron"
CRON_DST=/etc/cron.d/flavrly-jobs

load_node() {
  command -v npm >/dev/null 2>&1 && return 0
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  # shellcheck disable=SC1090
  [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" && nvm use --silent default >/dev/null 2>&1 || true
  if ! command -v npm >/dev/null 2>&1 && [ -d "$NVM_DIR/versions/node" ]; then
    latest="$(ls -1 "$NVM_DIR/versions/node" | sort -V | tail -1)"
    export PATH="$NVM_DIR/versions/node/$latest/bin:$PATH"
  fi
  command -v npm >/dev/null 2>&1
}

# GitHub keeps this output: no phone numbers or e-mail addresses in it.
# Setting names (which one is missing, or on) and order codes only for someone at a terminal ON THE
# SERVER: over GitHub there is none, and anyone can read a public repository's logs.
PRIVATE=0; [ -t 1 ] && PRIVATE=1
hide_codes() { if [ "$PRIVATE" = 1 ]; then cat; else sed -uE 's/ORD-[A-Za-z0-9-]+/[order]/g'; fi; }
hide() { if [ "$PRIVATE" = 1 ]; then cat; else sed -uE -e 's/[A-Z][A-Z0-9]*(_[A-Z0-9]+)+/[setting]/g' -e 's/(count "[A-Za-z]+" =) [1-9][0-9]*/\1 [some]/' -e 's/(Payment by status:).*/\1 [hidden]/' | hide_codes; fi; }
# For lists of settings. Their order is public, so without a terminal only the totals.
settings() {
  if [ "$PRIVATE" = 1 ]; then cat; else
    awk '/ set$/ {n++} / MISSING$/ {n++; m++} END {printf "  %d settings checked, %d missing. To see which: run this script on the server.\n", n, m}'
  fi
}
mask() { sed -E 's/\+[0-9][0-9 -]{8,}[0-9]|[0-9]{10,}/[number]/g; s/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/[email]/g'; }

env_set() { if [ -n "$(env_val_public "$1")" ]; then echo set; else echo MISSING; fi; }
env_val_public() { grep -E "^$1=" "$WEB_DIR/.env" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '"'"'" || true; }

status() {
  echo "== commit";  git -C "$APP_DIR" log --oneline -1
  echo "== node $(node -v 2>&1 | head -1)"; echo "== pm2";     pm2 jlist 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const p of JSON.parse(s||"[]"))console.log(p.name, p.pm2_env.status, "restarts="+p.pm2_env.restart_time)})' || pm2 ls
  echo "== cron"
  if [ -f "$CRON_DST" ]; then
    if cmp -s "$CRON_SRC" "$CRON_DST"; then echo "installed, matches repo"; else echo "installed, DIFFERS from repo (run install-cron)"; fi
  else echo "NOT installed"; fi
  echo "== env (names only)"
  {
  for k in DATABASE_URL NEXTAUTH_URL NEXTAUTH_SECRET INTERNAL_CRON_SECRET NOTIFIER_SMS NOTIFIER_EMAIL NOTIFIER_WHATSAPP \
           GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET NEXT_PUBLIC_SUPPORT_PHONE; do
    printf '  %-28s %s\n' "$k" "$(env_set "$k")"
  done
  for k in VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY RCLONE_REMOTE BACKUP_AGE_RECIPIENT; do printf '  %-28s %s\n' "$k" "$(env_set "$k")"; done
  # Non-secret flags: show their values.
  for k in NOVARYQ_INTEGRATION_ENABLED FLAVRLY_PG_NEW_PAYMENTS_ENABLED ALLOW_CUSTOMER_SELF_SIGNUP NOTIFIER_SMS NOTIFIER_EMAIL; do
    printf '  %-28s = %s\n' "$k" "$(env_val_public "$k")"
  done
  } | settings
  echo "== firing alerts"
  load_node >/dev/null && (cd "$WEB_DIR" && npx tsx scripts/obs-firing.ts 2>&1 | mask | hide) || echo "  (could not query alerts)"
  echo "== disk"; df -h / | tail -1
}

notify_check() {
  {
  echo "== web push";  for k in VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY VAPID_SUBJECT; do printf '  %-42s %s\n' "$k" "$(env_set "$k")"; done
  echo "== e-mail";    for k in NOTIFIER_EMAIL SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS SMTP_FROM; do printf '  %-42s %s\n' "$k" "$(env_set "$k")"; done
  echo "== SMS (MSG91)"
  for k in NOTIFIER_SMS MSG91_AUTH_KEY MSG91_TEMPLATE_ID NEXT_PUBLIC_MSG91_WIDGET_ID NEXT_PUBLIC_MSG91_WIDGET_TOKEN \
           $(grep -oE 'SMS_TEMPLATE_[A-Z_]+' "$APP_DIR/deploy/.env.production.example" | sort -u); do
    printf '  %-42s %s\n' "$k" "$(env_set "$k")"
  done
  } | settings
}

install_cron() {
  [ -f "$CRON_SRC" ] || { echo "missing $CRON_SRC"; exit 2; }
  if ! sudo -n true 2>/dev/null; then
    echo "ERROR: the deploy user has no passwordless sudo, so /etc/cron.d cannot be written from here."
    echo "Run once as root:  install -m 0644 $CRON_SRC $CRON_DST"
    exit 3
  fi
  sudo -n install -m 0644 "$CRON_SRC" "$CRON_DST"
  echo "installed $CRON_DST ($(grep -cE '^[^#[:space:]].* curl ' "$CRON_DST") jobs, $(grep -cE '^[^#].*/deploy/backup\.sh' "$CRON_DST") nightly backup)"
}

backup_status() {
  # shellcheck source=deploy/pg-env.sh
  . "$APP_DIR/deploy/pg-env.sh" || exit 1
  load_pg_env || exit 1
  local dir age
  dir="$(backup_dir)"
  echo "== backups in $dir"
  find "$dir" -type f -name '*.gz*' -exec ls -lh {} + 2>/dev/null | awk '{print "  " $5 "  " $6 " " $7 " " $8 "  " $9}' | sort -k5 || true
  echo "== status recorded by the last run"
  psql -X -A -t -c "SELECT '  ' || value::text FROM \"PlatformFlag\" WHERE key = 'last-backup'" || exit 1
  age="$(psql -X -A -t -c "SELECT floor(extract(epoch FROM now() - (value->>'at')::timestamptz) / 3600) FROM \"PlatformFlag\" WHERE key = 'last-backup'")" || exit 1
  [ -n "$age" ] || { echo "ERROR: no backup has ever finished"; exit 1; }
  echo "last good backup: ${age} h ago"
  [ "$age" -lt 30 ] || { echo "ERROR: that is too old"; exit 1; }
}

set_flag() {
  local key="$1" val="$2" f="$WEB_DIR/.env"
  cp "$f" "$f.bak-$(date +%Y%m%d-%H%M%S)"
  if grep -qE "^$key=" "$f"; then
    sed -i -E "s|^$key=.*|$key=$val|" "$f"
  else
    printf '\n%s=%s\n' "$key" "$val" >> "$f"
  fi
  echo "$key=$(env_val_public "$key")" | hide
  # Plain restart: Next reads .env at boot. (--update-env would copy this
  # non-interactive shell's environment into pm2 and could clobber values.)
  pm2 restart "$PM2_APP" >/dev/null && pm2 save >/dev/null
  sleep 8
  curl -fsS --max-time 10 http://127.0.0.1:3000/api/health && echo
}

load_node || true
case "${1:-}" in
  status) status ;;
  install-cron) install_cron ;;
  backup-now) bash "$APP_DIR/deploy/backup.sh" 2>&1 | hide ;;
  backup-status) backup_status 2>&1 | hide ;;
  restore-drill) bash "$APP_DIR/deploy/restore-drill.sh" "flavrly_drill_$(date +%Y%m%d%H%M%S)" 2>&1 | hide ;;
  notify-check) notify_check ;;
  push-keys) node "$APP_DIR/scripts/ensure-vapid.cjs" 2>&1 | hide && pm2 restart "$PM2_APP" >/dev/null && sleep 8 && curl -fsS --max-time 10 http://127.0.0.1:3000/api/health && echo ;;
  novaryq-on) set_flag NOVARYQ_INTEGRATION_ENABLED true ;;
  novaryq-off) set_flag NOVARYQ_INTEGRATION_ENABLED false ;;
  signups-open) set_flag ALLOW_CUSTOMER_SELF_SIGNUP true ;;
  signups-closed) set_flag ALLOW_CUSTOMER_SELF_SIGNUP false ;;
  cleanup-stale-orders-dryrun) load_node && (cd "$WEB_DIR" && npx tsx scripts/cleanup-stale-orders.ts --days 7) 2>&1 | mask | hide_codes ;;
  cleanup-stale-orders-apply)  load_node && (cd "$WEB_DIR" && npx tsx scripts/cleanup-stale-orders.ts --days 7 --apply) 2>&1 | mask | hide_codes ;;
  cleanup-stale-orders-apply-paid) load_node && (cd "$WEB_DIR" && npx tsx scripts/cleanup-stale-orders.ts --days 7 --apply --include-paid) 2>&1 | mask | hide_codes ;;
  *) sed -n '2,20p' "$0"; exit 1 ;;
esac
