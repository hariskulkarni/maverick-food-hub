#!/usr/bin/env bash
# Tests scripts/deploy-remote.sh and deploy-fetch.sh in throwaway folders, with npm, npx, pm2,
# curl and flock replaced by stubs. Run: bash scripts/tests/deploy.test.sh
# shellcheck disable=SC2015,SC2016  # ok and bad never fail; the stubs expand their own variables
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)" || exit 1
T="$(mktemp -d)" || exit 1
trap 'rm -rf "$T"' EXIT
BIN="$T/bin"; mkdir -p "$BIN"
FAILS=0
ok()  { echo "  ok   $1"; }
bad() { echo "  FAIL $1"; FAILS=$((FAILS + 1)); }
is()  { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 (got '$2', want '$3')"; fi; }
has() { if grep -q -- "$2" "$OUT"; then ok "$1"; else bad "$1 (no '$2' in output)"; fi; }
noted() { if grep -q -- "$2" "$APP/.git/flavrly-deploy-notes.txt" 2>/dev/null; then ok "$1"; else bad "$1 (no '$2' in the notes)"; fi; }
hasnt() { if grep -rq -- "$2" "$3"; then bad "$1"; else ok "$1"; fi; }

# wait_gone <when>: in a dropped-connection test, wait until nobody reads the output any more.
export WAIT_GONE='wait_gone() { [ "$(cat "$S/drop" 2>/dev/null)" = "$1" ] || return 0; for _ in $(seq 200); do [ -e "$S/gone" ] && return; sleep 0.05; done; }'
stub() { printf '#!/usr/bin/env bash\n%s\n' "$2" > "$BIN/$1"; chmod +x "$BIN/$1"; }
# The "running process" is the file $S/running: the content of the live slot at the last restart.
stub npm 'echo "npm $*" >> "$S/calls"
case "$1" in
  -v) echo 10 ;;
  install) [ -e "$S/fail-install" ] && exit 1; mkdir -p node_modules; cp src.txt node_modules/v ;;
  run) n=$(cat "$S/build-fails" 2>/dev/null || echo 0)
       mkdir -p "$NEXT_DIST_DIR"
       if [ "$n" -gt 0 ]; then echo $((n-1)) > "$S/build-fails"; exit 1; fi
       [ -e "$S/kill-build" ] && kill -9 "$PPID"
       eval "$WAIT_GONE"; wait_gone build
       mkdir -p "$NEXT_DIST_DIR/static/$(cat src.txt)" "$NEXT_DIST_DIR/static/chunks"
       echo m > "$NEXT_DIST_DIR/static/$(cat src.txt)/_buildManifest.js"; cp src.txt "$NEXT_DIST_DIR/static/chunks/$(cat src.txt).js"; cp src.txt "$NEXT_DIST_DIR/static/chunks/same.js"
       cp src.txt "$NEXT_DIST_DIR/BUILD_ID"; echo changed >> tsconfig.json ;;
esac'
stub npx 'echo "npx $*" >> "$S/calls"
case "$*" in *"migrate diff"*) echo "cannot reach a.person@example.com" >&2; exit "$(cat "$S/diff" 2>/dev/null || echo 0)" ;; *"migrate deploy"*) [ ! -e "$S/fail-migrate" ] ;; esac'
stub pm2 'case "$1" in
  jlist) v=$(cat "$S/running"); st=online; grep -qx "$v" "$S/errored" 2>/dev/null && st=errored
         n=0; if grep -qx "$v" "$S/looping" 2>/dev/null; then n=$(( $(cat "$S/n" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$S/n"; fi
         printf "[{\"name\":\"rm-web\",\"pm2_env\":{\"status\":\"%s\",\"restart_time\":%s}}]\n" "$st" "$n" ;;
  restart) echo "pm2 $*" >> "$S/calls"; d=.next; [ -f .next-current ] && d=$(cat .next-current); [ -e "$S/stale-process" ] || cp "$d/BUILD_ID" "$S/running" ;;
  logs) echo "boom for +91 98765 43210 and a.person@example.com: NEXTAUTH_SECRET is not set, order ORD-AB12CD" ;;
esac'
stub curl 'eval "$WAIT_GONE"; wait_gone health
v=$(cat "$S/running"); url="${*: -1}"; code=200
grep -qx "$v" "$S/unhealthy" 2>/dev/null && code=503
case "$url" in
  */api/system/maintenance) if [ -e "$S/maintenance" ]; then echo "{\"on\":true}"; else echo "{\"on\":false}"; fi; exit 0 ;;
  */login) grep -qx "$v" "$S/login-broken" 2>/dev/null && code=500; [ -e "$S/maintenance" ] && code=503 ;;
  */_next/static/*) [[ "$url" == */static/$v/_buildManifest.js ]] || code=404 ;;
esac
printf "%s" "$code"'
stub flock 'exit 0'

commit() { ( cd "$ORIGIN" && echo "$1" > apps/web/src.txt && git add -A && git commit -qm "$1" && git rev-parse HEAD ); }
setup() {
  echo "== $1"
  local d="$T/$RANDOM$RANDOM"
  export S="$d/state"; mkdir -p "$S"; : > "$S/calls"
  ORIGIN="$d/remote/o/r.git"; APP="$d/app"; WEB="$APP/apps/web"; OUT="$S/out"
  mkdir -p "$ORIGIN/apps/web" "$ORIGIN/scripts" "$ORIGIN/deploy"
  ( cd "$ORIGIN" && git init -q -b main && git config user.email t@t && git config user.name t && git config commit.gpgsign false \
    && printf 'node_modules*\n.next*\n' > .gitignore && echo '{}' > apps/web/tsconfig.json && echo '// NEXT_DIST_DIR' > apps/web/next.config.mjs \
    && cp "$REPO_ROOT/scripts/deploy-remote.sh" scripts/ \
    && echo 'const fs=require("fs"),S=process.env.S;fs.appendFileSync(S+"/calls","vapid\n");process.exit(fs.existsSync(S+"/fail-vapid")?1:0)' > scripts/ensure-vapid.cjs \
    && echo '* * * * * job' > deploy/flavrly-jobs.cron \
    && printf 'echo "backup $*" >> "$S/calls"; [ ! -e "$S/fail-dump" ]\n' > deploy/backup.sh )
  V1="$(commit v1)"
  git clone -q "$ORIGIN" "$APP"
  # Old layout: the live build is .next, there is no pointer.
  mkdir -p "$WEB/.next/static/chunks" "$WEB/.next/static/v1" "$WEB/node_modules"; echo v1 > "$WEB/.next/BUILD_ID"; : > "$WEB/.next/static/v1/_buildManifest.js"
  echo v1 > "$WEB/.next/static/chunks/v1.js"; echo v1 > "$WEB/.next/static/chunks/same.js"
  echo v1 > "$WEB/node_modules/v"; echo v1 > "$S/running"
  V2="$(commit v2)"
}
deploy() {
  ( cd "$APP" && PATH="$BIN:$PATH" APP_DIR="$APP" CRON_FILE="$S/cron" HEALTH_PAUSE=0 HEALTH_TRIES=6 bash "$REPO_ROOT/scripts/deploy-remote.sh" "$@" ) > "$OUT" 2>&1
  RC=$?
}
dropped() {   # dropped <build|health> <last line read>: the reader of the output goes away there
  echo "$1" > "$S/drop"
  ( cd "$APP" && PATH="$BIN:$PATH" APP_DIR="$APP" CRON_FILE="$S/cron" HEALTH_PAUSE=0 HEALTH_TRIES=6 bash "$REPO_ROOT/scripts/deploy-remote.sh" 2>&1; echo $? > "$S/rc" ) \
    | { while IFS= read -r line; do case "$line" in *"$2"*) break ;; esac; done; exec 0<&-; touch "$S/gone"; }
  RC="$(cat "$S/rc")"
}
untouched() {   # everything is as it was at v1
  is "exit code is not 0" "$([ "$RC" != 0 ] && echo yes)" yes
  is "running build" "$(cat "$S/running")" v1
  is "code" "$(git -C "$APP" rev-parse HEAD)" "$V1"
  is "modules" "$(cat "$WEB/node_modules/v")" v1
  is "pointer" "$(cat "$WEB/.next-current" 2>/dev/null)" ""
  is "no leftovers" "$(ls -d "$WEB"/.next-rollback "$WEB"/node_modules.* 2>/dev/null)" ""
}

setup "first deploy on the old layout, then two more"
deploy
is "exit code" "$RC" 0
is "running build" "$(cat "$S/running")" v2
is "pointer" "$(cat "$WEB/.next-current")" .next-a
is "old build kept" "$(cat "$WEB/.next/BUILD_ID")" v1
has "warns about a missing cron file" "install-cron" "$OUT"
is "old static files handed on, own files kept" "$(cd "$WEB/.next-a/static" && cat chunks/v1.js chunks/same.js; ls)" "$(printf 'v1\nv2\nchunks\nv2')"
cp "$APP/deploy/flavrly-jobs.cron" "$S/cron"
noted "notes a missing SMS key on the server" "MSG91_AUTH_KEY is not set"; has "public warning" "::warning::1 setting(s)"; hasnt "no setting name in the public log" "MSG91" "$OUT"
is "tsconfig.json restored" "$(git -C "$APP" status --porcelain)" ""
is "no leftovers" "$(ls -d "$WEB"/.next-rollback "$WEB"/node_modules.* 2>/dev/null)" ""
grep -q -- '--max-memory-restart 1500M' "$S/calls" && ok "memory limit set" || bad "memory limit set"
commit v3 >/dev/null; deploy
is "second deploy uses the other slot" "$(cat "$WEB/.next-current") $(cat "$S/running")" ".next-b v3"
hasnt "installed cron file: no warning" "install-cron" "$OUT"
is "static files of one build back only" "$(cd "$WEB/.next-b/static/chunks" && echo *)" "same.js v2.js v3.js"
is "legacy .next removed now" "$(ls -d "$WEB/.next" 2>/dev/null)" ""
commit v4 >/dev/null; deploy
is "third deploy goes back to the first slot" "$(cat "$WEB/.next-current") $(cat "$S/running")" ".next-a v4"
echo v5 > "$S/unhealthy"; commit v5 >/dev/null; deploy
is "rollback between slots" "$RC $(cat "$WEB/.next-current") $(cat "$S/running")" "1 .next-a v4"

setup "sign-in setting warnings"
printf 'MSG91_AUTH_KEY="k-value"\nOTP_DEMO_MODE="true"\nOTP_DEBUG_LOG=false\nBREAKGLASS_EMAILS=who@example.test\n' > "$WEB/.env"; deploy
is "exit code" "$RC" 0
noted "demo codes" "OTP_DEMO_MODE is on"; noted "break-glass" "BREAKGLASS_EMAILS is set"; has "public warning" "::warning::2 setting(s)"
hasnt "no setting names in the public log" "OTP_\|BREAKGLASS" "$OUT"; N="$APP/.git/flavrly-deploy-notes.txt"; is "notes are private" "$(ls -l "$N" | cut -c1-10)" "-rw-------"
hasnt "no false alarm" "OTP_DEBUG_LOG is on" "$N"; hasnt "key present" "MSG91_AUTH_KEY is not set" "$N"; hasnt "no values" "k-value\|who@" "$OUT"; hasnt "no values in the notes" "k-value\|who@" "$N"
hasnt "no gateway keys, no payment warning" "ONLINE PAYMENT STOPS" "$N"
setup "platform gateway keys without their group"
echo 'RAZORPAY_KEY_ID="k-value"' > "$WEB/.env"; deploy; noted "notes it" "ONLINE PAYMENT STOPS"; hasnt "not in the public log" "k-value\|ONLINE PAYMENT" "$OUT"
echo 'PLATFORM_GATEWAY_GROUP_ID=g-value' >> "$WEB/.env"; commit v3 >/dev/null; deploy; hasnt "quiet once set" "ONLINE PAYMENT STOPS" "$APP/.git/flavrly-deploy-notes.txt"
setup "one failed build is retried";      echo 1 > "$S/build-fails"; deploy; is "exit and build" "$RC $(cat "$S/running")" "0 v2"
setup "build fails twice";                echo 2 > "$S/build-fails"; deploy; untouched
is "no restart" "$(grep -c 'pm2 restart' "$S/calls")" 0
setup "web push keys cannot be made";    touch "$S/fail-vapid"; deploy; untouched
setup "commit from before the two slots"; ( cd "$ORIGIN" && echo > apps/web/next.config.mjs ); commit old >/dev/null; deploy; untouched
hasnt "nothing was built" "npm run" "$S/calls"
setup "npm install fails";                touch "$S/fail-install"; deploy; untouched
setup "schema change without --migrate";  echo 2 > "$S/diff"; deploy; untouched; has "tells what to do" "migrate=true"
setup "schema cannot be compared";        echo 1 > "$S/diff"; deploy; untouched; has "shows why, masked" "cannot reach \[email\]"
setup "dump fails before a migration";    touch "$S/fail-dump"; deploy --migrate; untouched
hasnt "no migration ran" "migrate deploy" "$S/calls"
setup "migration fails";                  touch "$S/fail-migrate"; deploy --migrate; untouched
setup "migration succeeds";               deploy --migrate; is "exit code" "$RC" 0
is "dump comes first" "$(grep -E 'backup|migrate deploy' "$S/calls" | head -1)" "backup --predeploy"
setup "new build never answers";          echo v2 > "$S/unhealthy"; deploy; untouched; has "says so" "previous build is serving again"
hasnt "no phone number in the log" "98765" "$OUT"; hasnt "no e-mail in the log" "person@" "$OUT"; hasnt "no setting name or order code in the log" "NEXTAUTH\|AB12CD" "$OUT"; noted "full lines on the server" "NEXTAUTH_SECRET is not set"
setup "pm2 reports errored";              echo v2 > "$S/errored"; deploy; untouched; has "says so" "errored"
setup "a real page is broken";           echo v2 > "$S/login-broken"; deploy; untouched
setup "maintenance mode";                 touch "$S/maintenance"; deploy; is "exit and build" "$RC $(cat "$S/running")" "0 v2"
setup "new build keeps restarting";       echo v2 > "$S/looping"; deploy; untouched
setup "an old process answers";           touch "$S/stale-process"; deploy; untouched
setup "connection drops during the build"; dropped build "[4/7]"; untouched
is "no restart" "$(grep -c 'pm2 restart' "$S/calls")" 0
setup "connection drops after the switch, new build is good"; dropped health "[6/7]"
is "it finishes" "$(cat "$S/running") $(cat "$WEB/.next-current") $(ls -d "$WEB"/.next-rollback "$WEB"/node_modules.* 2>/dev/null)" "v2 .next-a "
setup "connection drops after the switch, new build is bad"; echo v2 > "$S/unhealthy"; dropped health "[6/7]"; untouched
is "switched and back" "$(grep -c 'pm2 restart' "$S/calls")" 2
setup "both builds are broken";           printf 'v1\nv2\n' > "$S/unhealthy"; deploy
is "exit code" "$RC" 1; has "says so" "NOT HEALTHY EITHER"
setup "killed in the middle, then run again"
touch "$S/kill-build"; deploy; is "killed" "$RC" 137
is "still running v1" "$(cat "$S/running")" v1
rm "$S/kill-build"; deploy
is "recovers and deploys" "$RC $(cat "$S/running") $(cat "$WEB/.next-current")" "0 v2 .next-a"; has "says so" "interrupted"

fetch() {
  ( cd / && printf '%s\n' "$1" | PATH="$BIN:$PATH" HOME="$S" CRON_FILE="$S/cron" HEALTH_PAUSE=0 GIT_BASE_URL="file://$(dirname "$(dirname "$ORIGIN")")" GIT_TRACE="$S/trace" \
    bash -c "$(cat "$REPO_ROOT/scripts/deploy-fetch.sh")" deploy-fetch "$APP" o/r "${@:2}" ) > "$OUT" 2>&1
  RC=$?
}
setup "fetch: deploys the named commit"
commit v3 >/dev/null; fetch tok-SECRET-1 "$V2"
is "exit and build" "$RC $(cat "$S/running")" "0 v2"
hasnt "token not in output" "tok-SECRET-1" "$OUT"
hasnt "token not in git's command trace" "tok-SECRET-1" "$S/trace"
hasnt "token not saved in the repository" "tok-SECRET-1" "$APP/.git"
fetch t "$V1"; is "older commit is skipped" "$RC $(cat "$S/running")" "0 v2"
setup "fetch: refuses a commit that is not on main"
( cd "$ORIGIN" && git checkout -q -b other ); X="$(commit x)"; git -C "$APP" fetch -q origin other; fetch t "$X"
is "exit and build" "$RC $(cat "$S/running")" "1 v1"
fetch t "main; rm -rf /"; is "refuses a bad commit id" "$RC" 1

echo; [ "$FAILS" = 0 ] && echo "all passed" || { echo "$FAILS failed"; exit 1; }
