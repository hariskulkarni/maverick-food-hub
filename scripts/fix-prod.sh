#!/usr/bin/env bash
#
# Runs ON THE VPS. Checks the production env, then redeploys origin/main with migrations
# through scripts/deploy-remote.sh (which never touches the running build).
#
# Invoke from your Mac (pipes this script over SSH, like deploy.sh):
#   ssh deploy@148.230.66.124 'bash -s' < scripts/fix-prod.sh
#
# Override the app dir / branch / pm2 app via env if they differ:
#   ssh deploy@host "APP_DIR=/opt/restaurant-manager bash -s" < scripts/fix-prod.sh
set -uo pipefail   # NOTE: no -e — we want every diagnostic step to run even if one warns.

APP_DIR="${APP_DIR:-/opt/restaurant-manager}"
WEB_DIR="$APP_DIR/apps/web"

line() { printf '\n========== %s ==========\n' "$1"; }

# ── Make node/npm/pm2 available over non-interactive SSH (same as deploy-remote.sh) ──
load_node() {
  command -v npm >/dev/null 2>&1 && return 0
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  if [ -s "$NVM_DIR/nvm.sh" ]; then
    # shellcheck disable=SC1090
    . "$NVM_DIR/nvm.sh"
    nvm use --silent default >/dev/null 2>&1 || nvm use --silent node >/dev/null 2>&1 || true
  fi
  command -v npm >/dev/null 2>&1 && return 0
  if [ -d "$NVM_DIR/versions/node" ]; then
    latest="$(ls -1 "$NVM_DIR/versions/node" 2>/dev/null | sort -V | tail -1)"
    [ -n "${latest:-}" ] && export PATH="$NVM_DIR/versions/node/$latest/bin:$PATH"
  fi
  command -v npm >/dev/null 2>&1 && return 0
  command -v fnm >/dev/null 2>&1 && eval "$(fnm env 2>/dev/null)" || true
  export PATH="$PATH:/usr/local/bin:/usr/bin:$HOME/.local/bin:$HOME/.npm-global/bin"
  command -v npm >/dev/null 2>&1
}

line "0. locate node/npm"
if ! load_node; then echo "ERROR: npm not found on VPS"; exit 1; fi
echo "node $(node -v) · npm $(npm -v) · $(command -v npm)"

cd "$WEB_DIR" || exit 1

line "1. preflight: required production env"
# Fail FAST (before building) on env that would otherwise hard-crash the app at
# boot, with an actionable message instead of a cryptic runtime error.
PREFLIGHT_OK=1
envval() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2-; }

ENC_KEY="$(envval INTEGRATION_ENCRYPTION_KEY)"
if [ -z "$ENC_KEY" ]; then
  echo "  (!) INTEGRATION_ENCRYPTION_KEY is missing/empty in .env — REQUIRED in production."
  echo "      Generate + add it with:"
  echo "        echo \"INTEGRATION_ENCRYPTION_KEY=\$(openssl rand -base64 32)\" >> $WEB_DIR/.env"
  PREFLIGHT_OK=0
else
  echo "  OK — INTEGRATION_ENCRYPTION_KEY is set"
fi

SMS_PROVIDER="$(envval NOTIFIER_SMS)"
OTP_DEMO="$(envval OTP_DEMO_MODE)"
OTP_DEBUG="$(envval OTP_DEBUG_LOG)"
if [ -n "$SMS_PROVIDER" ] && [ "$SMS_PROVIDER" != "mock" ] && { [ "$OTP_DEMO" = "true" ] || [ "$OTP_DEBUG" = "true" ]; }; then
  echo "  (!) OTP demo mode is ON while a REAL SMS provider ($SMS_PROVIDER) is configured."
  echo "      This leaks real users' OTPs and the app refuses to boot. Set OTP_DEMO_MODE=false"
  echo "      and remove OTP_DEBUG_LOG in $WEB_DIR/.env."
  PREFLIGHT_OK=0
else
  echo "  OK — OTP mode is consistent with the SMS provider"
fi

if [ "$PREFLIGHT_OK" != "1" ]; then
  echo ""
  echo "Preflight failed — fix the env above and re-run. Not building (the current"
  echo "running build is left untouched so the site stays up)."
  exit 1
fi

line "2. dump, migrate, build beside the live site, switch, check, roll back if unhealthy"
bash "$APP_DIR/scripts/deploy-remote.sh" --migrate
