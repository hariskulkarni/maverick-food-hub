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
#   bash scripts/server-ops.sh code-errors       # read-only: why the SMS provider refused the last login codes (no numbers or ids)
#   bash scripts/server-ops.sh push-keys         # make the web push keys when .env has none (never replaces), restart
#   bash scripts/server-ops.sh novaryq-on        # NOVARYQ_INTEGRATION_ENABLED=true in .env, then restart rm-web
#   bash scripts/server-ops.sh novaryq-off       # NOVARYQ_INTEGRATION_ENABLED=false in .env, then restart rm-web
#   bash scripts/server-ops.sh signups-open      # ALLOW_CUSTOMER_SELF_SIGNUP=true (anyone can sign up), restart
#   bash scripts/server-ops.sh signups-closed    # ALLOW_CUSTOMER_SELF_SIGNUP=false (invite-only), restart
#   bash scripts/server-ops.sh node-22           # give rm-web and its deploys their own Node 22; goes back by itself when unhealthy
#   bash scripts/server-ops.sh old-passwords-reset  # lock accounts that still use a password from the public git history
#   bash scripts/server-ops.sh customers-remove N  # NO UNDO: backup, then remove all N customer accounts; stops when N is not the current number
#   bash scripts/server-ops.sh clean-start-preview [--keep-paid-records]  # changes nothing; the numbers are in the audit log (golive.clean.preview)
#   bash scripts/server-ops.sh clean-start-apply N [--keep-paid-records] [--include-recent-paid]  # NO UNDO: backup, then remove all orders, customers and riders
#   bash scripts/server-ops.sh tutorials-preview   # read-only: which lessons and help articles an update would change
#   bash scripts/server-ops.sh tutorials-update    # backup, then bring them up to date; keeps what was edited in the console
#   bash scripts/server-ops.sh cleanup-stale-orders-dryrun  # list stuck orders >7d (no change)
#   bash scripts/server-ops.sh cleanup-stale-orders-apply   # cancel stuck orders >7d
#   bash scripts/server-ops.sh maps-check        # read-only: free memory and disk, what is installed, is there room for the road engine
#   bash scripts/server-ops.sh maps-status       # read-only: does the road engine run and answer, does the site use it
#   ... server-ops.sh maps-install-roads SHA256 < flavrly-roads.tar   # install or refresh the road engine; the site uses it only once it answers
#   bash scripts/server-ops.sh maps-install-search  # install or refresh place search (620 MB download); the site uses it only once it answers
#   bash scripts/server-ops.sh maps-remove-search   # no more suggestions while typing, then place search is removed; the roads stay
#   bash scripts/server-ops.sh maps-remove       # the site goes back to estimates, then the road engine is removed
#   bash scripts/server-ops.sh web-server-preview  # read-only: what web-server-apply would change in the nginx settings
#   bash scripts/server-ops.sh web-server-apply    # the "being updated" page and HTTP/2 for both sites; goes back by itself when a check fails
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
  # Flavrly's own Node, installed by `server-ops.sh node-22`.
  if [ -x "$HOME/flavrly-node/bin/npm" ]; then export PATH="$HOME/flavrly-node/bin:$PATH"; return 0; fi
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
  echo "== node $(node -v 2>&1 | head -1), site runs on $(app_node)"; echo "== pm2";     pm2 jlist 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const p of JSON.parse(s||"[]"))console.log(p.name, p.pm2_env.status, "restarts="+p.pm2_env.restart_time)})' || pm2 ls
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
           NOTIFIER_WHATSAPP MSG91_WHATSAPP_NUMBER WHATSAPP_TEMPLATE_PHONE_ORDER_PAY \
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

healthy() {
  local ok=0
  for _ in $(seq 1 20); do
    sleep 3
    if curl -fsS --max-time 10 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then ok=$((ok + 1)); else ok=0; fi
    [ "$ok" -lt 3 ] || return 0
  done
  return 1
}
# The Node that really runs the site, not the one of this shell.
app_node() {
  local pid; pid="$(pm2 pid "$PM2_APP" 2>/dev/null | tail -1)"
  [ -n "$pid" ] && [ "$pid" != 0 ] && "$(readlink -f "/proc/$pid/exe")" -v 2>/dev/null || echo unknown
}
# Writes how pm2 runs the site to $1, and the same on Node $3/node to $2. Both files hold its settings:
# keep them private.
app_configs() {
  pm2 jlist 2>/dev/null | OLD="$1" NEW="$2" BIN="$3" APP="$PM2_APP" node -e '
    let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      const p = JSON.parse(s.slice(s.indexOf("[{"))).find((x) => x.name === process.env.APP).pm2_env;
      if (p.exec_mode !== "fork_mode") throw new Error("the site runs in " + p.exec_mode + ", which this does not handle");
      const same = { name: p.name, script: p.pm_exec_path, args: p.args, cwd: p.pm_cwd, node_args: p.node_args, exec_mode: "fork",
        out_file: p.pm_out_log_path, error_file: p.pm_err_log_path, merge_logs: true, log_date_format: p.log_date_format,
        max_memory_restart: p.max_memory_restart, restart_delay: p.restart_delay, kill_timeout: p.kill_timeout,
        wait_ready: p.wait_ready, listen_timeout: p.listen_timeout };
      const write = (f, app) => require("fs").writeFileSync(f, JSON.stringify({ apps: [app] }), { mode: 0o600 });
      write(process.env.OLD, { ...same, interpreter: p.exec_interpreter, env: p.env });
      write(process.env.NEW, { ...same, interpreter: process.env.BIN + "/node", env: { ...p.env, PATH: process.env.BIN + ":" + (p.env.PATH || process.env.PATH) } });
      console.log("pm2 starts it with: " + p.exec_interpreter);
    });'
}
# Registers the site again: a restart keeps the path to Node that pm2 stored at the first start.
# env -i: pm2 would also copy the settings of this shell into the site.
start_with() {
  local pm2; pm2="$(command -v pm2)"
  "$pm2" delete "$PM2_APP" >/dev/null 2>&1 || true
  env -i HOME="$HOME" PATH="$PATH" ${PM2_HOME:+PM2_HOME="$PM2_HOME"} "$pm2" start "$1" >/dev/null
}

# Gives the site and its deploys their own Node 22 in ~/flavrly-node, from nodejs.org. The Node of the
# server, pm2 itself and the other programs under pm2 are not touched. Run again for a newer 22.x.
node_22() {
  local base=https://nodejs.org/dist/latest-v22.x arch file tmp dir link="$HOME/flavrly-node" old_link
  echo "the site runs on $(app_node)"
  case "$(uname -m)" in x86_64) arch=x64 ;; aarch64) arch=arm64 ;; *) echo "ERROR: unknown processor"; exit 1 ;; esac
  tmp="$(mktemp -d)"
  # shellcheck disable=SC2064
  trap "rm -rf '$tmp'" EXIT
  curl -fsSL --max-time 60 "$base/SHASUMS256.txt" -o "$tmp/sums" || { echo "ERROR: could not reach nodejs.org. Nothing was changed."; exit 1; }
  file="$(grep -oE "node-v22[0-9.]+-linux-$arch\.tar\.gz$" "$tmp/sums" 2>/dev/null | head -1 || true)"
  [ -n "$file" ] || { echo "ERROR: no Node 22 found. Nothing was changed."; exit 1; }
  curl -fsSL --max-time 300 "$base/$file" -o "$tmp/$file" || { echo "ERROR: download failed. Nothing was changed."; exit 1; }
  (cd "$tmp" && grep " $file\$" sums | sha256sum -c --quiet -) || { echo "ERROR: the download does not match its checksum. Nothing was changed."; exit 1; }
  dir="$HOME/.flavrly-nodes/${file%.tar.gz}"
  mkdir -p "$dir" && tar -xzf "$tmp/$file" -C "$dir" --strip-components=1
  # The app's compiled packages must load on it before the site depends on it.
  (cd "$WEB_DIR" && PATH="$dir/bin:$PATH" node -e '
    const sharp = require("sharp"), argon2 = require("argon2"), { PrismaClient } = require("@prisma/client");
    new PrismaClient();
    Promise.all([argon2.hash("x"), sharp({ create: { width: 1, height: 1, channels: 3, background: "red" } }).png().toBuffer()])
      .then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });') \
    || { echo "ERROR: the app's packages do not load on Node 22. Nothing was changed."; exit 1; }
  app_configs "$tmp/old.json" "$tmp/new.json" "$link/bin" || { echo "ERROR: could not read how pm2 runs the site. Nothing was changed."; exit 1; }
  old_link="$(readlink "$link" || true)"
  ln -sfn "$dir" "$link"
  if start_with "$tmp/new.json" && healthy && [[ "$(app_node)" == v22.* ]]; then
    pm2 save >/dev/null
    echo "DONE: the site runs on $(app_node); the next deploys use it too."
    return 0
  fi
  echo "Not healthy on Node 22 (it runs on $(app_node)); going back."
  if [ -n "$old_link" ]; then ln -sfn "$old_link" "$link"; else rm -f "$link"; fi
  if start_with "$tmp/old.json" && healthy; then pm2 save >/dev/null; echo "Back on $(app_node), healthy."; else echo "ERROR: the site is not healthy. See: pm2 logs $PM2_APP"; fi
  exit 4
}

customers_remove() {
  [[ "$1" =~ ^[1-9][0-9]*$ ]] || { echo "ERROR: give the number from the preview. Nothing was changed."; exit 1; }
  bash "$APP_DIR/deploy/backup.sh" >/dev/null 2>&1 || { echo "ERROR: the backup failed. Nothing was changed."; exit 1; }
  echo "backup done"
  # Numbers of customers are not for the public log; the audit log has them (customers.removed).
  (cd "$WEB_DIR" && npx tsx scripts/remove-customers.ts --apply --expect "$1") 2>&1 | mask | hide | if [ "$PRIVATE" = 1 ]; then cat; else sed -uE 's/[0-9]+/[n]/g'; fi
}

# Before go-live. Numbers are not for the public log; the audit log has them (golive.clean.*).
clean_start() {
  local a dir keep
  for a in "${@:2}"; do case "$a" in --keep-paid-records|--include-recent-paid) ;; *) echo "ERROR: unknown option. Nothing was changed."; exit 1 ;; esac; done
  # shellcheck source=deploy/pg-env.sh
  . "$APP_DIR/deploy/pg-env.sh"
  dir="$(backup_dir)"
  mkdir -p "$dir"
  if [ "$1" = preview ]; then
    set -- "${@:2}"
  else
    [[ "$1" =~ ^[1-9][0-9]*$ ]] || { echo "ERROR: give the number from the preview. Nothing was changed."; exit 1; }
    bash "$APP_DIR/deploy/backup.sh" >/dev/null 2>&1 || { echo "ERROR: the backup failed. Nothing was changed."; exit 1; }
    keep="$dir/before-clean-start-$(date +%Y%m%d-%H%M%S)"
    # Second names for the same files: the nightly backup replaces and rotates the first ones.
    { (umask 077; mkdir -p "$keep") && ln "$dir/daily/"*"-$(date +%F)".* "$keep/"; } || { echo "ERROR: could not set the backup aside. Nothing was changed."; exit 1; }
    echo "backup done"
    export BACKUP_DIR="$dir"
    set -- --apply --expect "$@"
  fi
  (umask 077; cd "$WEB_DIR" && npx tsx scripts/clean-start.ts "$@" 2>&1 | tee "$dir/clean-start.log") \
    | if [ "$PRIVATE" = 1 ]; then cat; else sed -unE '/^clean-start: /{s/[0-9]+/[n]/g;p;}' | mask | hide; fi
}

tutorials() {
  cd "$WEB_DIR" && npx tsx prisma/seed-training-library.ts --update "$@" && npx tsx prisma/seed-help.ts --update "$@"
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

MAPS_ROADS="$APP_DIR/scripts/maps/roads-server.sh"
ROADS_URL=http://127.0.0.1:8002
MAPS_SEARCH="$APP_DIR/scripts/maps/search-server.sh"
SEARCH_URL=http://127.0.0.1:2322

# Writes one line of .env (removes it when $2 is empty) and restarts the site. The old .env comes back when the site is
# not healthy. Prints nothing before that is done: a lost connection would stop it halfway at the first line.
change_env() {
  local key="$1" val="$2" f="$WEB_DIR/.env" bak
  bak="$f.bak-$(date +%Y%m%d-%H%M%S)"
  cp -p "$f" "$bak" && cp -p "$f" "$f.new" || return 1
  { grep -vE "^$key=" "$bak" || true; [ -z "$val" ] || printf '%s=%s\n' "$key" "$val"; } > "$f.new" || return 1
  mv "$f.new" "$f"
  if pm2 restart "$PM2_APP" >/dev/null && healthy; then return 0; fi
  cp -p "$bak" "$f"
  pm2 restart "$PM2_APP" >/dev/null || true
  if healthy; then echo "ERROR: the site was not healthy with the new setting. The old settings are back and it is healthy."
  else echo "ERROR: the site is not healthy, also not with its old settings. See: pm2 logs $PM2_APP"; fi
  return 1
}

maps_status() {
  local rc=0
  bash "$MAPS_ROADS" status || rc=$?
  if [ -n "$(env_val_public VALHALLA_URL)" ]; then echo "the site asks the road engine"; else echo "the site uses estimates"; fi
  bash "$MAPS_SEARCH" status || rc=$?
  if [ -n "$(env_val_public PHOTON_URL)" ]; then echo "the site asks our place search"; else echo "the site uses the public place search, no suggestions while typing"; fi
  return "$rc"
}

maps_check() {
  echo "== memory (MB)"; free -m
  echo "== disk"; df -h /opt | tail -1
  echo "== installed"; maps_status || true
  echo "== room for the road engine"; bash "$MAPS_ROADS" check
}

need_sudo() { sudo -n true 2>/dev/null || { echo "ERROR: the deploy user has no passwordless sudo. Nothing was changed."; exit 3; }; }

maps_install_roads() {
  local dir rc=0
  [[ "$1" =~ ^[0-9a-f]{64}$ ]] || { echo "ERROR: give the checksum of the bundle. Nothing was changed."; exit 1; }
  need_sudo
  bash "$MAPS_ROADS" check || exit 1
  dir="$(mktemp -d -p /var/tmp flavrly-roads.XXXXXX)"
  # shellcheck disable=SC2064
  trap "rm -rf '$dir'" EXIT
  cat > "$dir/flavrly-roads.tar"
  echo "$1  flavrly-roads.tar" > "$dir/flavrly-roads.tar.sha256"
  # Into a file, so that a lost connection cannot stop it halfway.
  # shellcheck disable=SC2024  # the log is ours, not root's
  sudo -n bash "$MAPS_ROADS" install "$dir" > "$dir/log" 2>&1 </dev/null || rc=$?
  if [ "$rc" = 0 ] && [ "$(env_val_public VALHALLA_URL)" != "$ROADS_URL" ]; then
    change_env VALHALLA_URL "$ROADS_URL" || rc=1
  fi
  hide < "$dir/log"
  [ "$rc" = 0 ] || { echo "ERROR: not finished, see above."; exit "$rc"; }
  maps_status
}

maps_install_search() {
  local log rc=0
  need_sudo
  log="$(mktemp)"
  # shellcheck disable=SC2064
  trap "rm -f '$log'" EXIT
  # Into a file, so that a lost connection cannot stop it halfway. It checks memory and disk before it changes anything.
  # shellcheck disable=SC2024  # the log is ours, not root's
  sudo -n bash "$MAPS_SEARCH" install > "$log" 2>&1 </dev/null || rc=$?
  if [ "$rc" = 0 ] && [ "$(env_val_public PHOTON_URL)" != "$SEARCH_URL" ]; then
    change_env PHOTON_URL "$SEARCH_URL" || rc=1
  fi
  hide < "$log"
  [ "$rc" = 0 ] || { echo "ERROR: not finished, see above."; exit "$rc"; }
  maps_status
}

maps_remove_search() {
  need_sudo
  if [ -n "$(env_val_public PHOTON_URL)" ]; then change_env PHOTON_URL "" || exit 1; fi
  sudo -n bash "$MAPS_SEARCH" uninstall
  maps_status
}

maps_remove() {
  need_sudo
  # First the site, then the engine.
  if [ -n "$(env_val_public VALHALLA_URL)" ]; then change_env VALHALLA_URL "" || exit 1; fi
  sudo -n bash "$MAPS_ROADS" uninstall
  maps_status
}

WEB_BACKUPS="${WEB_BACKUPS:-/var/backups/flavrly-nginx}"
# As root where the deploy user may; else as itself, which is enough for most of the preview.
as_root() { if sudo -n true 2>/dev/null; then sudo -n "$@"; else "$@"; fi; }
# What a site answers through the nginx of this server, e.g. "200 2" (HTTP/2).
site_answer() {
  local path=/; [ "$1" != portal.flavrly.in ] || path=/login
  curl -sS -o /dev/null -w '%{http_code} %{http_version}' --http2 --max-time 15 --resolve "$1:443:127.0.0.1" "https://$1$path" 2>/dev/null || true
}
# Waits until both sites answer with one of the given answers: a reload takes a moment.
sites_answer() {
  local try site
  for try in 1 2 3 4 5; do
    [ "$try" = 1 ] || sleep 2
    for site in flavrly.in portal.flavrly.in; do [[ "$(site_answer "$site")" =~ ^($1)$ ]] || continue 2; done
    return 0
  done
  return 1
}
nginx_reload() {
  local out
  out="$(sudo -n nginx -t 2>&1)" || { grep -F '[emerg]' <<<"$out" || true; return 1; }
  sudo -n systemctl reload nginx
}

# $1 = preview | apply, $2 = an empty private folder. Every failing step ends it by hand: it runs without set -e.
web_server() {
  local tmp="$2" version user file site n=0 backup bad=0
  local -a changed=()
  PATH="$PATH:/usr/sbin:/sbin"
  version="$(nginx -v 2>&1 | sed -nE 's#^nginx version: [^/]*/([0-9]+\.[0-9]+\.[0-9]+).*#\1#p')"
  echo "nginx ${version:-not found}"
  grep -q with-http_v2_module <<<"$(nginx -V 2>&1)" || { echo "ERROR: this nginx has no HTTP/2. Nothing was changed."; return 1; }
  if sudo -n true 2>/dev/null; then echo "rights: yes"; else echo "rights: NO, the deploy user has no passwordless sudo, so web-server-apply cannot run"; fi

  if as_root nginx -T > "$tmp/all" 2>/dev/null; then
    sed -nE 's/^# configuration file (.*):$/\1/p' "$tmp/all" > "$tmp/names"
  elif [ "$1" = apply ]; then
    echo "ERROR: the settings do not pass the test of nginx as they are. Nothing was changed."; return 1
  else
    echo "could not ask nginx for its files, so this looks in the usual folders"
    ls -d /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf > "$tmp/names" 2>/dev/null || true
  fi
  while IFS= read -r file; do readlink -f "$file"; done < "$tmp/names" | sort -u > "$tmp/files"
  : > "$tmp/plan"
  while IFS= read -r file; do
    n=$((n + 1))
    as_root cat "$file" > "$tmp/$n.old" 2>/dev/null </dev/null || { echo "could not read $file"; bad=1; continue; }
    grep -qF flavrly.in "$tmp/$n.old" || continue
    node "$APP_DIR/scripts/nginx/edit-sites.cjs" "$version" "$APP_DIR/deploy" "$file" < "$tmp/$n.old" > "$tmp/$n.new" 2>> "$tmp/plan" || { bad=1; continue; }
    cmp -s "$tmp/$n.old" "$tmp/$n.new" || { changed+=("$n"); echo "$file" > "$tmp/$n.name"; }
  done < "$tmp/files"
  cat "$tmp/plan"
  for site in flavrly.in portal.flavrly.in; do
    grep -q "^  site $site:" "$tmp/plan" || { echo "ERROR: no https block found for $site"; bad=1; }
  done
  user="$(sed -nE 's/^[[:space:]]*user[[:space:]]+([a-z0-9_-]+).*;.*/\1/p' "$tmp/all" | head -1)"; user="${user:-www-data}"
  if ! sudo -n true 2>/dev/null; then echo "not checked: can $user read the page"
  elif sudo -n -u "$user" cat "$APP_DIR/deploy/updating.html" > /dev/null 2>&1; then echo "$user can read the page"
  else echo "ERROR: $user cannot read $APP_DIR/deploy/updating.html"; bad=1; fi
  for site in flavrly.in portal.flavrly.in; do echo "$site answers now (status, HTTP version): $(site_answer "$site")"; done
  [ "$bad" = 0 ] || { echo "ERROR: see above. Nothing was changed."; return 1; }
  if [ "$1" = preview ]; then
    [[ "$version" =~ ^1\.([0-9]|1[0-9]|2[0-4])\.|^1\.25\.0$ ]] && echo "note: in this nginx version HTTP/2 counts for every site on the same address and port"
    echo "files to change: ${#changed[@]}. Nothing was changed."; return 0
  fi

  if [ "${#changed[@]}" = 0 ]; then
    sites_answer '200 2' || { echo "ERROR: the settings are in place, but a site does not answer 200 over HTTP/2. Nothing was changed."; return 1; }
    echo "DONE: everything was in place already."; return 0
  fi
  sites_answer '200 .*' || { echo "ERROR: a site does not answer 200 as it is. Nothing was changed."; return 1; }
  backup="$WEB_BACKUPS/$(date +%Y%m%d-%H%M%S)"
  sudo -n mkdir -p "$backup" || { echo "ERROR: could not make $backup. Nothing was changed."; return 1; }
  for n in "${changed[@]}"; do
    file="$(cat "$tmp/$n.name")"
    { sudo -n cp -p "$file" "$backup/$n-${file##*/}" && sudo -n cmp -s "$tmp/$n.old" "$backup/$n-${file##*/}"; } || { echo "ERROR: could not save a copy of $file. Nothing was changed."; return 1; }
  done
  echo "copies saved in $backup"
  # cp onto the file: owner, rights and a link to it stay.
  for n in "${changed[@]}"; do sudo -n cp "$tmp/$n.new" "$(cat "$tmp/$n.name")" || bad=1; done
  if [ "$bad" = 0 ] && nginx_reload && sites_answer '200 2'; then
    echo "DONE: both sites answer 200 over HTTP/2, and the page is ready for the next update."; return 0
  fi
  echo "A check failed; going back."
  bad=0
  for n in "${changed[@]}"; do file="$(cat "$tmp/$n.name")"; sudo -n cp "$backup/$n-${file##*/}" "$file" || { echo "ERROR: could not put $file back. Its copy is in $backup"; bad=1; }; done
  if [ "$bad" = 0 ] && nginx_reload && sites_answer '200 .*'; then echo "ERROR: not done. The old settings are back and both sites answer 200."
  else echo "ERROR: the sites are not healthy. Look at it on the server now: sudo nginx -t"; fi
  return 4
}
# Into a file first, so that a lost connection cannot stop it halfway.
web_server_run() {
  local tmp rc=0
  tmp="$(mktemp -d)"
  # shellcheck disable=SC2064
  trap "rm -rf '$tmp'" EXIT
  web_server "$1" "$tmp" > "$tmp/log" 2>&1 || rc=$?
  hide < "$tmp/log"
  return "$rc"
}

load_node || true
case "${1:-}" in
  web-server-preview) web_server_run preview ;;
  web-server-apply) need_sudo; web_server_run apply ;;
  maps-check) maps_check 2>&1 | hide ;;
  maps-status) maps_status 2>&1 | hide ;;
  maps-install-roads) maps_install_roads "${2:-}" ;;
  maps-install-search) maps_install_search ;;
  maps-remove-search) maps_remove_search ;;
  maps-remove) maps_remove ;;
  status) load_node || true; status ;;
  install-cron) install_cron ;;
  backup-now) bash "$APP_DIR/deploy/backup.sh" 2>&1 | hide ;;
  backup-status) backup_status 2>&1 | hide ;;
  restore-drill) bash "$APP_DIR/deploy/restore-drill.sh" "flavrly_drill_$(date +%Y%m%d%H%M%S)" 2>&1 | hide ;;
  notify-check) notify_check ;;
  # Why MSG91 refused a code: our own one-line warnings, without numbers and ids.
  code-errors) load_node || true; pm2 logs "$PM2_APP" --nostream --lines 3000 2>&1 | grep -aoE '\[msg91[a-z-]*\].{0,200}' | tail -15 | sed -E 's/[0-9A-Za-z]{16,}/[id]/g; s/[0-9]{4,}/[number]/g; s/([0-9]{1,3}\.){3}[0-9]{1,3}/[address]/g' | mask | hide || echo "  (no refusal in the recent log)" ;;
  push-keys) node "$APP_DIR/scripts/ensure-vapid.cjs" 2>&1 | hide && pm2 restart "$PM2_APP" >/dev/null && sleep 8 && curl -fsS --max-time 10 http://127.0.0.1:3000/api/health && echo ;;
  novaryq-on) set_flag NOVARYQ_INTEGRATION_ENABLED true ;;
  novaryq-off) set_flag NOVARYQ_INTEGRATION_ENABLED false ;;
  signups-open) set_flag ALLOW_CUSTOMER_SELF_SIGNUP true ;;
  signups-closed) set_flag ALLOW_CUSTOMER_SELF_SIGNUP false ;;
  node-22) node_22 ;;
  old-passwords-reset) (cd "$WEB_DIR" && npx tsx scripts/reset-published-passwords.ts --apply) 2>&1 | mask | hide ;;
  customers-remove) customers_remove "${2:-}" ;;
  clean-start-preview) clean_start preview "${@:2}" ;;
  clean-start-apply) clean_start "${2:-}" "${@:3}" ;;
  tutorials-preview) (tutorials --dry-run) 2>&1 | mask | hide ;;
  tutorials-update)
    bash "$APP_DIR/deploy/backup.sh" >/dev/null 2>&1 || { echo "ERROR: the backup failed. Nothing was changed."; exit 1; }
    (tutorials) 2>&1 | mask | hide ;;
  cleanup-stale-orders-dryrun) load_node && (cd "$WEB_DIR" && npx tsx scripts/cleanup-stale-orders.ts --days 7) 2>&1 | mask | hide_codes ;;
  cleanup-stale-orders-apply)  load_node && (cd "$WEB_DIR" && npx tsx scripts/cleanup-stale-orders.ts --days 7 --apply) 2>&1 | mask | hide_codes ;;
  cleanup-stale-orders-apply-paid) load_node && (cd "$WEB_DIR" && npx tsx scripts/cleanup-stale-orders.ts --days 7 --apply --include-paid) 2>&1 | mask | hide_codes ;;
  # Called by .github/workflows/publish-app.yml only, with the APK on stdin.
  publish-app) load_node && (cd "$WEB_DIR" && npx tsx scripts/publish-app.ts "${@:2}") 2>&1 | mask | hide ;;
  *) sed -n '2,33p' "$0"; exit 1 ;;
esac
