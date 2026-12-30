#!/usr/bin/env bash
#
# Runs ON THE VPS (invoked by .github/workflows/configure-email.yml). Checks the mail account, writes it to
# apps/web/.env, restarts rm-web and health-checks. A login the mail server refuses changes nothing.
#
# Env:    SMTP_HOST, SMTP_FROM
# Stdin:  line 1 the SMTP user, line 2 the SMTP password. Never printed, never an argument.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/restaurant-manager}"
WEB_DIR="$APP_DIR/apps/web"
PM2_APP="${PM2_APP:-rm-web}"
ENV="$WEB_DIR/.env"

IFS= read -r SMTP_USER || true
IFS= read -r SMTP_PASS || true
: "${SMTP_HOST:?}" "${SMTP_FROM:?}"
[ -n "$SMTP_USER" ] && [ -n "$SMTP_PASS" ] || { echo "ERROR: SMTP user or password is empty"; exit 1; }
[[ "$SMTP_HOST" =~ ^[a-z0-9.-]+$ ]] || { echo "ERROR: bad mail server name"; exit 1; }
[[ "$SMTP_FROM" =~ ^[A-Za-z0-9._-]+@[a-z0-9.-]+$ ]] || { echo "ERROR: bad sender address"; exit 1; }
# These would end the value or start a variable in .env.
case "$SMTP_USER$SMTP_PASS" in *[\'\"\\\$\`\#[:space:]]*) echo "ERROR: the user or password holds a quote, space, \$, # or backslash; create another key"; exit 1 ;; esac
[ -f "$ENV" ] || { echo "ERROR: no .env found"; exit 2; }

load_node() {
  # Flavrly's own Node, installed by `server-ops.sh node-22`.
  if [ -x "$HOME/flavrly-node/bin/npm" ]; then export PATH="$HOME/flavrly-node/bin:$PATH"; return 0; fi
  command -v npm >/dev/null 2>&1 && return 0
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  # shellcheck disable=SC1091
  [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" && nvm use --silent default >/dev/null 2>&1 || true
  command -v npm >/dev/null 2>&1
}
load_node || { echo "ERROR: node not found"; exit 1; }

export SMTP_HOST SMTP_USER SMTP_PASS
(cd "$WEB_DIR" && node -e '
  require("nodemailer").createTransport({ host: process.env.SMTP_HOST, port: 587, requireTLS: true, connectionTimeout: 15000,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } })
    .verify().then(() => process.exit(0), (e) => { console.error("The mail server said no:", e.code || "unknown", e.responseCode || ""); process.exit(1); });
') || { echo "ERROR: could not sign in to the mail server. Nothing was changed."; exit 1; }

cp -p "$ENV" "$ENV.bak-$(date +%Y%m%d-%H%M%S)"
(umask 077; grep -vE '^(NOTIFIER_EMAIL|EMAIL_PROVIDER|SMTP_(HOST|PORT|USER|PASS|FROM|SECURE))=' "$ENV" > "$ENV.tmp" || true
 printf '\nNOTIFIER_EMAIL=smtp\nSMTP_HOST=%s\nSMTP_PORT=587\nSMTP_SECURE=false\nSMTP_USER=%s\nSMTP_PASS=%s\nSMTP_FROM=%s\n' \
   "$SMTP_HOST" "$SMTP_USER" "$SMTP_PASS" "$SMTP_FROM" >> "$ENV.tmp")
cat "$ENV.tmp" > "$ENV" && rm -f "$ENV.tmp"   # keeps the file's owner and permissions
unset SMTP_USER SMTP_PASS SMTP_HOST SMTP_FROM   # not into the pm2 process

pm2 restart "$PM2_APP" >/dev/null && pm2 save >/dev/null
sleep 10
curl -fsS --max-time 10 http://127.0.0.1:3000/api/health >/dev/null || { echo "ERROR: the site is not healthy after the restart. Check: pm2 logs $PM2_APP"; exit 4; }
echo "E-mail is on and the site is healthy."
