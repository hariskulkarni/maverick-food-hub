#!/usr/bin/env bash
#
# Runs ON THE VPS (invoked by .github/workflows/configure-legal.yml). Writes who runs the platform
# (apps/web/src/lib/legal.ts) to apps/web/.env, restarts rm-web and health-checks. One bad value changes
# nothing; when the site is not healthy afterwards, the old .env comes back.
#
# Stdin:  one value per line, in the order of `names` below. An empty line keeps what .env has.
#         Never printed. They are built into the pages, so they show after the next deploy.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/restaurant-manager}"
WEB_DIR="$APP_DIR/apps/web"
PM2_APP="${PM2_APP:-rm-web}"
ENV="$WEB_DIR/.env"

names=(LEGAL_NAME LEGAL_FORM LEGAL_ADDRESS GRIEVANCE_NAME GRIEVANCE_DESIGNATION GRIEVANCE_EMAIL GRIEVANCE_PHONE SUPPORT_PHONE FSSAI_NUMBER GSTIN)
labels=("legal name" "legal form" "address" "grievance officer name" "designation" "grievance e-mail" "grievance phone" "customer care phone" "FSSAI number" "GSTIN")
email='^[A-Za-z0-9._-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$'
phone='^\+?[0-9][0-9 ]{8,16}[0-9]$'
fssai='^[12][0-9]{13}$'
gstin='^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'

keys="" lines=""
for i in "${!names[@]}"; do
  IFS= read -r v || true
  v="${v#"${v%%[![:space:]]*}"}"; v="${v%"${v##*[![:space:]]}"}"
  [ -n "$v" ] || continue
  ok=yes
  # These would end the value or start a variable in .env.
  case "$v" in *[\'\"\\\$\`\#[:cntrl:]]*) ok=no ;; esac
  [ "${#v}" -le 200 ] || ok=no
  case "${names[$i]}" in
    GRIEVANCE_EMAIL) [[ "$v" =~ $email ]] || ok=no ;;
    *_PHONE) [[ "$v" =~ $phone ]] || ok=no ;;
    FSSAI_NUMBER) [[ "$v" =~ $fssai ]] || ok=no ;;
    GSTIN) [[ "$v" =~ $gstin ]] || ok=no ;;
  esac
  [ "$ok" = yes ] || { echo "ERROR: the ${labels[$i]} is not valid (no quotes, \$, # or backslash). Nothing was changed."; exit 1; }
  keys="$keys${keys:+|}NEXT_PUBLIC_${names[$i]}" lines="${lines}NEXT_PUBLIC_${names[$i]}=\"$v\""$'\n'
done
# A line break inside a value would move the values after it.
if IFS= read -r v || [ -n "$v" ]; then echo "ERROR: a value has a line break. Nothing was changed."; exit 1; fi
[ -n "$keys" ] || { echo "ERROR: every field is empty. Nothing was changed."; exit 1; }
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

bak="$ENV.bak-$(date +%Y%m%d-%H%M%S)"
cp -p "$ENV" "$bak"
(umask 077; grep -vE "^($keys)=" "$ENV" > "$ENV.tmp" || true
 printf '\n%s' "$lines" >> "$ENV.tmp")
cat "$ENV.tmp" > "$ENV" && rm -f "$ENV.tmp"   # keeps the file's owner and permissions

restart_ok() { pm2 restart "$PM2_APP" >/dev/null && sleep 10 && curl -fsS --max-time 10 http://127.0.0.1:3000/api/health >/dev/null; }
if ! restart_ok; then
  cat "$bak" > "$ENV"
  if restart_ok; then echo "ERROR: the site was not healthy with the new settings. The old settings are back and it is healthy."
  else echo "ERROR: the site is not healthy, also not with its old settings. Check: pm2 logs $PM2_APP"; fi
  exit 4
fi
pm2 save >/dev/null
echo "The legal details are saved and the site is healthy. The pages show them only after a deploy: run \"Deploy to VPS\" now."
