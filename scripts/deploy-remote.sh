#!/usr/bin/env bash
#
# Runs ON THE VPS. Builds a commit next to the running build, switches to it, and
# switches back by itself when the new build is not healthy.
#
#   bash scripts/deploy-remote.sh [--commit <sha>] [--migrate]
#
# GitHub Actions starts it through scripts/deploy-fetch.sh. Run by hand it deploys origin/main
# (once the repo is private a plain `git fetch` here needs credentials; use the workflow).
#
#   --migrate   dump the database, then `prisma migrate deploy`. Without it a pending schema
#               change stops the deploy.
#
# Layout (all in apps/web):
#   .next-a / .next-b   the two build slots; the build always goes to the idle one
#   .next-current       names the live slot; next.config.mjs reads it. Missing = the old
#                       layout, where the live build is .next. That build stays untouched
#                       until the deploy after the first successful switch.
#   .next-rollback      exists only while a deploy runs: the commit and slot to go back to
#   node_modules.prev   exists only while a deploy runs: the modules to go back to
#
# Migrations are not undone by a rollback; they are additive, so the old code runs on them.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/restaurant-manager}"
WEB_DIR="$APP_DIR/apps/web"
BRANCH="${BRANCH:-main}"
PM2_APP="${PM2_APP:-rm-web}"
APP_URL="${APP_URL:-http://127.0.0.1:3000}"
CRON_FILE="${CRON_FILE:-/etc/cron.d/flavrly-jobs}"
HEALTH_TRIES="${HEALTH_TRIES:-40}"
HEALTH_PAUSE="${HEALTH_PAUSE:-3}"
MEMORY_LIMIT=1500M

PREV_COMMIT=""
LIVE=""
SWITCHED=0
ARMED=0

# Over non-interactive SSH ~/.bashrc is not loaded, so an nvm/fnm Node is not on PATH.
load_node() {
  # Flavrly's own Node, installed by `server-ops.sh node-22`.
  if [ -x "$HOME/flavrly-node/bin/npm" ]; then export PATH="$HOME/flavrly-node/bin:$PATH"; return 0; fi
  command -v npm >/dev/null 2>&1 && return 0
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  if [ -s "$NVM_DIR/nvm.sh" ]; then
    # shellcheck disable=SC1091
    . "$NVM_DIR/nvm.sh"
    nvm use --silent default >/dev/null 2>&1 || nvm use --silent node >/dev/null 2>&1 || true
  fi
  command -v npm >/dev/null 2>&1 && return 0
  if [ -d "$NVM_DIR/versions/node" ]; then
    local latest
    latest="$(find "$NVM_DIR/versions/node" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)"
    [ -n "$latest" ] && export PATH="$latest/bin:$PATH"
  fi
  command -v npm >/dev/null 2>&1 && return 0
  if command -v fnm >/dev/null 2>&1; then eval "$(fnm env 2>/dev/null)" || true; fi
  export PATH="$PATH:/usr/local/bin:/usr/bin:$HOME/.local/bin:$HOME/.npm-global/bin"
  command -v npm >/dev/null 2>&1
}

# For everything printed while the site is switched: works, and changes nothing, when the reader is
# gone. In a subshell, because bash would keep unsent text and leak it into the next $(...).
say() { ( echo "$*" ) 2>/dev/null || true; }

fail() { say "ERROR: $*" >&2; exit 1; }

# Anyone can read the deploy log on GitHub while the repo is public: no phone numbers, e-mail
# addresses, setting names or order codes in it. What the owner needs to know goes to $NOTES.
NOTES="$APP_DIR/.git/flavrly-deploy-notes.txt"
note() { ( umask 077; echo "$*" >> "$NOTES" ) || true; }
hide() { sed -E 's/[A-Z][A-Z0-9]*(_[A-Z0-9]+)+/[setting]/g; s/ORD-[A-Za-z0-9-]+/[order]/g'; }
mask() { hide | sed -E 's/\+?[0-9][0-9 -]{8,}[0-9]/[number]/g; s/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/[email]/g'; }

live_slot() {
  local s=""
  [ -f .next-current ] && s="$(tr -d '[:space:]' < .next-current)"
  case "$s" in .next-a|.next-b) echo "$s" ;; *) echo .next ;; esac
}

point_to() {
  if [ "$1" = .next ]; then rm -f .next-current; return; fi
  printf '%s\n' "$1" > .next-current.tmp && mv .next-current.tmp .next-current
}

# Without 9>&- a pm2 daemon started from here would hold the deploy lock for ever.
pm2() { command pm2 "$@" 9>&-; }

# "<status> <restart count>"
pm2_status() {
  pm2 jlist 2>/dev/null | node -e '
    let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      const line = s.split("\n").reverse().find((l) => /^\[(\{|\])/.test(l.trim())) || "[]";
      const p = JSON.parse(line).find((x) => x.name === process.argv[1]);
      console.log(p ? `${p.pm2_env.status} ${p.pm2_env.restart_time}` : "missing");
    });' "$PM2_APP" || echo unknown
}

http_code() { curl -sS -o /dev/null -w '%{http_code}' --max-time 8 "$APP_URL$1" 2>/dev/null || true; }

# The health route, the live slot's own manifest (an older process still on the port does not have
# it) and one real page.
answers() {
  local page
  [ "$(http_code /api/system/health)" = 200 ] || return 1
  [ "$(http_code "/_next/static/$(cat "$(live_slot)/BUILD_ID")/_buildManifest.js")" = 200 ] || return 1
  page="$(http_code /login)"
  [ "$page" = 200 ] && return 0
  # In maintenance mode every page answers 503 on purpose.
  [ "$page" = 503 ] && [[ "$(curl -fsS --max-time 8 "$APP_URL/api/system/maintenance" 2>/dev/null || true)" == *'"on":true'* ]]
}

# Healthy = three good checks in a row, with pm2 online and no restart between them.
wait_healthy() {
  local try=0 good=0 st state restarts=""
  while [ "$try" -lt "$HEALTH_TRIES" ]; do
    try=$((try + 1))
    sleep "$HEALTH_PAUSE"
    state="$(pm2_status)"
    st="${state%% *}"
    [ "$state" = "$restarts" ] || { good=0; restarts="$state"; }
    case "$st" in errored|stopped|missing) say "    pm2 reports $PM2_APP: $st"; return 1 ;; esac
    if [ "$st" = online ] && answers; then
      good=$((good + 1))
      [ "$good" -ge 3 ] && { say "    healthy after $try checks"; return 0; }
    else
      good=0
    fi
  done
  say "    not healthy after $try checks (pm2: $st)"
  return 1
}

# Put code, modules and build pointer back. Restarts only if the live process may have changed.
rollback() {
  local bad=0
  say "==> ROLLBACK to $(git -C "$APP_DIR" rev-parse --short "$PREV_COMMIT") ($LIVE)"
  git -C "$APP_DIR" reset -q --hard "$PREV_COMMIT" || bad=1
  if [ -d node_modules.prev ]; then
    rm -rf node_modules.failed
    if [ -d node_modules ]; then mv node_modules node_modules.failed || bad=1; fi
    if mv node_modules.prev node_modules; then rm -rf node_modules.failed; else bad=1; fi
  fi
  point_to "$LIVE" || bad=1
  if [ "$SWITCHED" = 1 ]; then
    pm2 restart "$PM2_APP" >/dev/null || bad=1
    if wait_healthy; then
      say "==> the previous build is serving again"
    else
      say "ERROR: THE PREVIOUS BUILD IS NOT HEALTHY EITHER. The site needs attention now." >&2
      bad=1
    fi
  else
    say "==> the running build was never touched"
  fi
  [ "$bad" = 0 ] && rm -f .next-rollback
  return "$bad"
}

on_exit() {
  # A dropped SSH connection sends HUP, and PIPE on every echo. Nothing may stop the rollback.
  trap '' PIPE HUP INT TERM
  trap - EXIT
  set +e
  local rc=$1
  if [ "$ARMED" = 1 ]; then
    [ "$rc" = 0 ] && rc=1
    rollback
    say "==> Deploy FAILED (exit $rc)." >&2
  fi
  exit "$rc"
}

main() {
  local migrate=false commit="" need_mb free_mb target diff_status diff_err avail_mb heap_mb
  while [ $# -gt 0 ]; do
    case "$1" in
      --migrate) migrate=true ;;
      --commit) shift; commit="${1:-}"; [ -n "$commit" ] || fail "--commit needs a value" ;;
      *) fail "unknown argument: $1" ;;
    esac
    shift
  done

  trap 'on_exit $?' EXIT
  trap 'exit 129' HUP
  trap 'exit 130' INT
  trap 'exit 141' PIPE
  trap 'exit 143' TERM

  [ -d "$WEB_DIR" ] || fail "$WEB_DIR not found"
  cd "$WEB_DIR" || exit 1
  # One deploy at a time, also after a dropped SSH connection left one running.
  exec 9> "$APP_DIR/.git/flavrly-deploy.lock" || exit 1
  flock -w 900 9 || fail "another deploy is still running"

  rm -f "$NOTES"
  echo "==> [0/7] locating node/npm/pm2"
  load_node || fail "npm not found on the VPS"
  type -P pm2 >/dev/null || fail "pm2 not found on the VPS"
  echo "    node $(node -v) · npm $(npm -v)"
  [[ "$(pm2_status)" != missing* ]] || fail "pm2 has no process named $PM2_APP"

  if [ -f .next-rollback ]; then
    say "==> a previous deploy was interrupted; undoing it first"
    read -r PREV_COMMIT LIVE < .next-rollback || fail ".next-rollback is unreadable"
    git cat-file -e "$PREV_COMMIT^{commit}" || fail ".next-rollback names an unknown commit"
    [ "$(live_slot)" = "$LIVE" ] || SWITCHED=1
    ARMED=1   # if this one is interrupted too, on_exit finishes it
    rollback || fail "could not undo the interrupted deploy"
    ARMED=0
    SWITCHED=0
  fi
  # Without a .next-rollback these are leftovers of a run that had not changed anything yet.
  rm -rf node_modules.prev node_modules.prev.tmp node_modules.failed

  PREV_COMMIT="$(git rev-parse HEAD)" || exit 1
  LIVE="$(live_slot)"
  if [ "$LIVE" = .next-a ]; then target=.next-b; else target=.next-a; fi
  [ "$target" != "$LIVE" ] || fail "build slot equals live slot"

  echo "==> [1/7] code"
  if [ -z "$commit" ]; then
    git fetch origin "$BRANCH" || fail "git fetch failed"
    commit="origin/$BRANCH"
  fi
  commit="$(git rev-parse --verify "$commit^{commit}")" || fail "unknown commit"
  echo "    live $(git rev-parse --short HEAD) in $LIVE → new $(git rev-parse --short "$commit") in $target"

  need_mb=$(( $(du -sk node_modules 2>/dev/null | cut -f1 || echo 0) / 1024 + 2048 ))
  free_mb=$(( $(df -Pk . | awk 'NR==2 {print $4}') / 1024 ))
  [ "$free_mb" -ge "$need_mb" ] || fail "only ${free_mb} MB free, need ${need_mb} MB"
  if [ -d node_modules ]; then
    cp -a node_modules node_modules.prev.tmp || fail "could not copy node_modules"
    mv node_modules.prev.tmp node_modules.prev || exit 1
  fi

  printf '%s %s\n' "$PREV_COMMIT" "$LIVE" > .next-rollback || exit 1
  ARMED=1
  git reset -q --hard "$commit" || exit 1
  # An older commit would ignore the slot and build over the live site.
  grep -q NEXT_DIST_DIR next.config.mjs || fail "that commit is older than the two-slot layout; it cannot be deployed with this script"

  echo "==> [2/7] npm install (never use --omit=optional on this repo)"
  npm install --no-audit --no-fund || exit 1

  if [ "$migrate" = true ]; then
    echo "==> [3/7] database dump, then prisma migrate deploy"
    bash "$APP_DIR/deploy/backup.sh" --predeploy 2>&1 | hide || fail "database dump failed; nothing was migrated"
    # Versioned migrations only: `db push` skips the raw-SQL money invariants in prisma/migrations.
    npx prisma migrate deploy || exit 1
  else
    echo "==> [3/7] checking for pending schema changes"
    diff_status=0
    diff_err="$(npx prisma migrate diff --from-schema-datasource prisma/schema.prisma \
      --to-schema-datamodel prisma/schema.prisma --exit-code 2>&1 >/dev/null)" || diff_status=$?
    case "$diff_status" in
      0) echo "    none" ;;
      2) fail "the Prisma schema differs from the live database. Run the Deploy workflow by hand with migrate=true." ;;
      *) printf '%s\n' "$diff_err" | mask
         fail "could not compare the schema with the live database (exit $diff_status)" ;;
    esac
  fi

  echo "==> [4/7] build into $target (the site keeps running on $LIVE)"
  # Node's default heap (~2 GB) runs out in the type check. Use 3/4 of free memory, 4 GB at most.
  if [[ "${NODE_OPTIONS:-}" != *max-old-space-size* ]]; then
    avail_mb=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 0)
    heap_mb=$(( ${avail_mb:-0} * 3 / 4 ))
    [ "$heap_mb" -gt 4096 ] && heap_mb=4096
    if [ "$heap_mb" -ge 1024 ]; then
      export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--max-old-space-size=$heap_mb"
    fi
    echo "    build heap: ${heap_mb} MB (available ${avail_mb:-0} MB)"
  fi
  # Generated route types of another slot would be type-checked against the new source.
  rm -rf .next/types .next-a/types .next-b/types
  build_once() { rm -rf "$target" && NEXT_DIST_DIR="$target" npm run build && [ -s "$target/BUILD_ID" ]; }
  # One retry: next/font's download and Next's final page copy fail now and then.
  build_once || { echo "    build failed, trying once more"; sleep 2; build_once; } || fail "build failed twice"
  # `next build` adds the slot's types folder to tsconfig.json.
  git checkout -q -- tsconfig.json || exit 1

  # Browsers that opened a page before the switch still ask for its files. Hand on only what the live
  # build made itself, so the copies do not pile up. Not its manifest folder: answers() relies on that.
  ( cd "$target/static" && find . -type f ) > "$target/own-static" || fail "could not list the new static files"
  local list="$LIVE/own-static" f
  if [ -d "$LIVE/static" ]; then
    [ -f "$list" ] || { list="$target/live-static"; ( cd "$LIVE/static" && find . -type f ) > "$list" || exit 1; }
    while IFS= read -r f; do
      case "$f" in "./$(cat "$LIVE/BUILD_ID")/"*) continue ;; esac
      [ -e "$target/static/$f" ] && continue
      mkdir -p "$target/static/${f%/*}" && cp -p "$LIVE/static/$f" "$target/static/$f" || fail "could not copy the old static files"
    done < "$list"
  fi

  # Before the restart, because the app reads .env when it starts.
  node "$APP_DIR/scripts/ensure-vapid.cjs" 2>&1 | hide || fail "web push keys"

  # Settings that break sign-in or weaken it. Names only, in $NOTES; the GitHub run gets one "::warning::".
  has_setting() { grep -qE "^$1=[\"']?[^\"'[:space:]]" .env 2>/dev/null; }
  if ! has_setting 'MSG91_AUTH_?KEY'; then
    note "MSG91_AUTH_KEY is not set: riders and customers on restaurant pages cannot sign in by phone code"
  fi
  local name
  for name in OTP_DEMO_MODE OTP_DEBUG_LOG; do
    if grep -qE "^$name=[\"']?true" .env 2>/dev/null; then note "$name is on; turn it off in production"; fi
  done
  if has_setting BREAKGLASS_EMAILS; then
    note "BREAKGLASS_EMAILS is set: those accounts skip two-factor sign-in; empty it after the emergency"
  fi
  if { has_setting RAZORPAY_KEY_ID || has_setting PHONEPE_CLIENT_ID; } && ! has_setting PLATFORM_GATEWAY_GROUP_ID; then
    note "ONLINE PAYMENT STOPS for restaurants without their own gateway keys: platform-wide Razorpay or PhonePe keys are set, but PLATFORM_GATEWAY_GROUP_ID is not"
  fi
  if [ -s "$NOTES" ]; then
    echo "::warning::$(grep -c '' "$NOTES") setting(s) on the server need attention. To read which: cat $NOTES (on the server)"
  fi

  echo "==> [5/7] switch to $target and restart $PM2_APP"
  SWITCHED=1
  point_to "$target" || exit 1
  # The flag updates only the memory limit; the process keeps the rest of its pm2 settings.
  pm2 restart "$PM2_APP" --max-memory-restart "$MEMORY_LIMIT" >/dev/null || fail "pm2 restart failed"

  say "==> [6/7] health"
  if ! wait_healthy; then
    note "$(pm2 logs "$PM2_APP" --err --lines 30 --nostream 2>&1 || true)"
    { mask < "$NOTES"; } 2>/dev/null || true
    say "    the same lines, unmasked, on the server: $NOTES"
    fail "the new build is not healthy"
  fi

  trap '' PIPE HUP   # the new build is good; finish even when nobody is listening any more
  say "==> [7/7] finish"
  rm -f .next-rollback || exit 1
  ARMED=0
  rm -rf node_modules.prev || say "    WARNING: could not remove node_modules.prev"
  # The previous slot stays; only a legacy .next that is two deploys old goes.
  if [ "$LIVE" != .next ]; then rm -rf .next; fi
  pm2 save >/dev/null || say "    WARNING: pm2 save failed; a reboot may restore old settings"
  if ! cmp -s "$APP_DIR/deploy/flavrly-jobs.cron" "$CRON_FILE"; then
    say "::warning::$CRON_FILE is missing or differs from deploy/flavrly-jobs.cron: scheduled jobs and backups may not run. Run Server ops, install-cron."
  fi
  say "==> Deploy complete: $(git rev-parse --short HEAD) from $target"
}

main "$@"
