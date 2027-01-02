#!/usr/bin/env bash
#
# Runs ON THE VPS (invoked by .github/workflows/configure-email.yml). Sends one test mail from the sender to
# itself, writes the account to apps/web/.env, restarts rm-web and health-checks. A login or mail the server
# refuses changes nothing; when the site is not healthy afterwards, the old .env comes back.
#
# Env:    SMTP_HOST; SMTP_FROM (empty = the SMTP user, which must then be an address)
#         NEXT_PUBLIC_SUPPORT_EMAIL, NEXT_PUBLIC_PRIVACY_EMAIL, NEXT_PUBLIC_CAREERS_EMAIL: the addresses the
#         pages show. Optional; empty keeps what .env has. They are built in, so they show after the next deploy.
# Stdin:  line 1 the SMTP user, line 2 the SMTP password. Never printed, never an argument.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/restaurant-manager}"
WEB_DIR="$APP_DIR/apps/web"
PM2_APP="${PM2_APP:-rm-web}"
ENV="$WEB_DIR/.env"

IFS= read -r SMTP_USER || true
IFS= read -r SMTP_PASS || true
: "${SMTP_HOST:?}"
[ -n "$SMTP_USER" ] && [ -n "$SMTP_PASS" ] || { echo "ERROR: SMTP user or password is empty"; exit 1; }
[[ "$SMTP_HOST" =~ ^[a-z0-9.-]+$ ]] || { echo "ERROR: bad mail server name"; exit 1; }
if [ -z "${SMTP_FROM:-}" ]; then
  # A Brevo login looks like an address but is no sender.
  [ "$SMTP_HOST" != smtp-relay.brevo.com ] || { echo "ERROR: Brevo needs a sender address; its login is not one"; exit 1; }
  SMTP_FROM="$SMTP_USER"
fi
address='^[A-Za-z0-9._-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$'
[[ "$SMTP_FROM" =~ $address ]] || { echo "ERROR: bad sender address"; exit 1; }
keys='NOTIFIER_EMAIL|EMAIL_PROVIDER|SMTP_(HOST|PORT|USER|PASS|FROM|SECURE)' public=""
for name in NEXT_PUBLIC_SUPPORT_EMAIL NEXT_PUBLIC_PRIVACY_EMAIL NEXT_PUBLIC_CAREERS_EMAIL; do
  [ -n "${!name:-}" ] || continue
  [[ "${!name}" =~ $address ]] || { echo "ERROR: bad public address"; exit 1; }
  keys="$keys|$name" public="$public$name=${!name}"$'\n'
done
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

export SMTP_HOST SMTP_USER SMTP_PASS SMTP_FROM
(cd "$WEB_DIR" && node -e '
  require("nodemailer").createTransport({ host: process.env.SMTP_HOST, port: 587, requireTLS: true,
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } })
    .sendMail({ from: process.env.SMTP_FROM, to: process.env.SMTP_FROM, subject: "Flavrly: e-mail test", text: "The website can send e-mail from this address." })
    // Codes only: the answer itself can name the account, and anyone can read this log.
    .then(() => process.exit(0), (e) => { console.error("The mail server said no:", e.code || "unknown", e.responseCode || "", e.code === "EAUTH" ? "(sign-in)" : "(test mail)"); process.exit(1); });
') || { echo "ERROR: the mail server did not accept the test mail. Nothing was changed."; exit 1; }
echo "The mail server accepted a test mail from the sender to itself."

bak="$ENV.bak-$(date +%Y%m%d-%H%M%S)"
cp -p "$ENV" "$bak"
(umask 077; grep -vE "^($keys)=" "$ENV" > "$ENV.tmp" || true
 printf '\nNOTIFIER_EMAIL=smtp\nSMTP_HOST=%s\nSMTP_PORT=587\nSMTP_SECURE=false\nSMTP_USER=%s\nSMTP_PASS=%s\nSMTP_FROM=%s\n%s' \
   "$SMTP_HOST" "$SMTP_USER" "$SMTP_PASS" "$SMTP_FROM" "$public" >> "$ENV.tmp")
cat "$ENV.tmp" > "$ENV" && rm -f "$ENV.tmp"   # keeps the file's owner and permissions
# not into the pm2 process
unset SMTP_USER SMTP_PASS SMTP_HOST SMTP_FROM NEXT_PUBLIC_SUPPORT_EMAIL NEXT_PUBLIC_PRIVACY_EMAIL NEXT_PUBLIC_CAREERS_EMAIL

restart_ok() { pm2 restart "$PM2_APP" >/dev/null && sleep 10 && curl -fsS --max-time 10 http://127.0.0.1:3000/api/health >/dev/null; }
if ! restart_ok; then
  cat "$bak" > "$ENV"
  if restart_ok; then echo "ERROR: the site was not healthy with the new settings. The old settings are back and it is healthy."
  else echo "ERROR: the site is not healthy, also not with its old settings. Check: pm2 logs $PM2_APP"; fi
  exit 4
fi
pm2 save >/dev/null
echo "E-mail is on and the site is healthy."
[ -z "$public" ] || echo "The public addresses are saved. The pages show them only after a deploy: run \"Deploy to VPS\" now."
