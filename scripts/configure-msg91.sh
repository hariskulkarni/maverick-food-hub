#!/usr/bin/env bash
#
# Runs ON THE VPS (invoked by .github/workflows/configure-sms.yml). Writes the
# MSG91 SMS configuration into apps/web/.env and switches the platform to real
# SMS delivery, then restarts rm-web and health-checks.
#
# Required env (passed by the workflow):
#   MSG91_AUTH_KEY           (secret; from GitHub Actions secret)
#                            Read from standard input when it is not in the environment.
#   MSG91_OTP_TEMPLATE_ID    MSG91 OTP template/flow id (for login & phone verify), and/or
#   MSG91_SERVER_WIDGET_ID   (secret; second line of standard input) MSG91 login box that sends the rider codes
# Optional:
#   SMS_TEMPLATES            "SMS_TEMPLATE_ORDER_PLACED=<id> SMS_TEMPLATE_…=<id> …", one id per text,
#                            as listed in docs/SMS-DLT-TEMPLATES.md
#
# It sets in .env: NOTIFIER_SMS=msg91, MSG91_AUTH_KEY, MSG91_TEMPLATE_ID, the given
# SMS_TEMPLATE_* ids, and OTP_DEMO_MODE=false (codes stop surfacing on screen the moment
# real SMS is on). A text without its own template id stays off: the app does not send it.
# Never prints the auth key.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/restaurant-manager}"
WEB_DIR="$APP_DIR/apps/web"
PM2_APP="${PM2_APP:-rm-web}"
ENV="$WEB_DIR/.env"

[ -n "${MSG91_AUTH_KEY:-}" ] || IFS= read -r MSG91_AUTH_KEY || true
[ -n "${MSG91_SERVER_WIDGET_ID:-}" ] || [ -t 0 ] || IFS= read -r MSG91_SERVER_WIDGET_ID || true
: "${MSG91_OTP_TEMPLATE_ID:=}"
[ -n "$MSG91_OTP_TEMPLATE_ID$MSG91_SERVER_WIDGET_ID" ] || { echo "ERROR: give an OTP template id, or set the widget id"; exit 1; }
[ -n "$MSG91_AUTH_KEY" ] || [ -z "$MSG91_OTP_TEMPLATE_ID" ] || { echo "ERROR: MSG91_AUTH_KEY not provided (add it as a GitHub Actions secret)"; exit 1; }
[[ "$MSG91_SERVER_WIDGET_ID" =~ ^[A-Za-z0-9]*$ ]] || { echo "ERROR: bad widget id"; exit 1; }
[[ "$MSG91_OTP_TEMPLATE_ID" =~ ^[A-Za-z0-9_-]*$ ]] || { echo "ERROR: bad OTP template id"; exit 1; }

# Check every template before anything is written: a known name, and never one id for two texts.
seen=" $MSG91_OTP_TEMPLATE_ID "
for pair in ${SMS_TEMPLATES:-}; do
  name="${pair%%=*}" id="${pair#*=}"
  [[ "$pair" =~ ^SMS_TEMPLATE_[A-Z_]+=[A-Za-z0-9_-]+$ ]] || { echo "ERROR: bad entry in the list of texts; each must be SMS_TEMPLATE_<NAME>=<id>"; exit 1; }
  grep -qE "^# $name=" "$APP_DIR/deploy/.env.production.example" || { echo "ERROR: unknown template name in the list of texts (see docs/SMS-DLT-TEMPLATES.md)"; exit 1; }
  case "$seen" in *" $id "*) echo "ERROR: one template id is given twice; every text needs its own"; exit 1 ;; esac
  seen="$seen$id "
done

load_node() {
  # Flavrly's own Node, installed by `server-ops.sh node-22`.
  if [ -x "$HOME/flavrly-node/bin/npm" ]; then export PATH="$HOME/flavrly-node/bin:$PATH"; return 0; fi
  command -v npm >/dev/null 2>&1 && return 0
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  # shellcheck disable=SC1090
  [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" && nvm use --silent default >/dev/null 2>&1 || true
  if ! command -v npm >/dev/null 2>&1 && [ -d "$NVM_DIR/versions/node" ]; then
    PATH="$NVM_DIR/versions/node/$(ls -1 "$NVM_DIR/versions/node" | sort -V | tail -1)/bin:$PATH"; export PATH
  fi
  command -v npm >/dev/null 2>&1
}

# upsert KEY=VALUE in .env (value passed literally; no shell expansion)
set_env() {
  local k="$1" v="$2"
  if grep -qE "^${k}=" "$ENV"; then
    # Use a temp file to avoid sed quoting issues with arbitrary values.
    (umask 077; grep -vE "^${k}=" "$ENV" > "$ENV.tmp")
    printf '%s=%s\n' "$k" "$v" >> "$ENV.tmp"
    cat "$ENV.tmp" > "$ENV" && rm -f "$ENV.tmp"   # keeps the file's owner and permissions
  else
    printf '%s=%s\n' "$k" "$v" >> "$ENV"
  fi
}

[ -f "$ENV" ] || { echo "ERROR: $ENV not found"; exit 2; }
cp -p "$ENV" "$ENV.bak-$(date +%Y%m%d-%H%M%S)"

# Rider codes alone need only the widget; the SMS provider for all other texts stays as it is.
if [ -n "$MSG91_SERVER_WIDGET_ID" ]; then set_env MSG91_SERVER_WIDGET_ID "$MSG91_SERVER_WIDGET_ID"; fi
if [ -n "$MSG91_OTP_TEMPLATE_ID" ]; then
  set_env NOTIFIER_SMS msg91
  set_env MSG91_TEMPLATE_ID "$MSG91_OTP_TEMPLATE_ID"
fi
if [ -n "$MSG91_AUTH_KEY" ]; then set_env MSG91_AUTH_KEY "$MSG91_AUTH_KEY"; fi
grep -qE '^MSG91_AUTH_?KEY=.' "$ENV" || { echo "ERROR: the server has no MSG91 key yet; add the GitHub Actions secret MSG91_AUTH_KEY"; exit 1; }
for pair in ${SMS_TEMPLATES:-}; do set_env "${pair%%=*}" "${pair#*=}"; done
set_env OTP_DEMO_MODE false

# Ask MSG91 from this machine about a request that does not exist. Sends no text; shows whether key, box and our address are accepted.
if [ -n "$MSG91_SERVER_WIDGET_ID" ]; then
  key="$(grep -E '^MSG91_AUTH_KEY=.' "$ENV" | tail -1 | cut -d= -f2- || true)"
  [ -n "$key" ] || key="$(grep -E '^MSG91_AUTHKEY=.' "$ENV" | tail -1 | cut -d= -f2-)"
  key="${key//[\"\']/}"
  answer="$(printf 'header = "authkey: %s"\ndata = "{\\"widgetId\\":\\"%s\\",\\"reqId\\":\\"000000000000000000000000\\",\\"otp\\":\\"0000\\"}"\n' "$key" "$MSG91_SERVER_WIDGET_ID" \
    | curl -sS --max-time 20 -K - -H 'Content-Type: application/json' https://control.msg91.com/api/v5/widget/verifyOtp || true)"
  said="$(printf '%s' "$answer" | sed -nE 's/.*"message":"([A-Za-z .]+)".*/\1/p' | cut -c1-60)"
  echo "MSG91 login box check (good answer: no request found): ${said:-no clear answer}"
fi

# Anyone can read this output on GitHub: no setting names, ids or key lengths.
echo "Applied the MSG91 config. Texts with a template now: $(grep -cE '^SMS_TEMPLATE_[A-Z_]+=.' "$ENV" || true) (the others stay off)."

load_node || true
# Plain restart: Next reads .env at boot. The boot guard in otp.ts hard-fails if
# a real provider is set while OTP_DEMO_MODE is on — which is why we set it false
# above; if rm-web does not come back healthy, that guard (or a bad value) is why.
pm2 restart "$PM2_APP" >/dev/null && pm2 save >/dev/null
sleep 10
if curl -fsS --max-time 10 http://127.0.0.1:3000/api/health >/dev/null; then
  echo "rm-web healthy after restart."
else
  echo "WARNING: health check did not pass after restart. Check 'pm2 logs rm-web' for a boot error (e.g. OTP demo-mode guard)."
  exit 4
fi
