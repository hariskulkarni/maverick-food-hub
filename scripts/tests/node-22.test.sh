#!/usr/bin/env bash
# Runs `server-ops.sh node-22` for real on Linux: real pm2, real download from nodejs.org, a small
# stand-in for the site. Run: bash scripts/tests/node-22.test.sh   (needs Node 20, npm and port 3000)
set -uo pipefail
OPS="$(cd "$(dirname "$0")/.." && pwd)/server-ops.sh"
T="$(mktemp -d)" || exit 1
export HOME="$T/home" APP_DIR="$T/app" PM2_HOME="$T/home/.pm2" PATH="$T/pm2/bin:$PATH"
trap 'pm2 kill >/dev/null 2>&1; rm -rf "$T"' EXIT
FAILS=0
is() { if [ "$2" = "$3" ]; then echo "  ok   $1"; else echo "  FAIL $1 (got '$2', want '$3')"; FAILS=$((FAILS + 1)); fi; }
site() { curl -s --max-time 5 http://127.0.0.1:3000/ | sed -E 's/^v([0-9]+)\.[0-9.]+/\1/'; }

mkdir -p "$HOME" "$APP_DIR/apps/web/node_modules/@prisma/client"
npm install -g --prefix "$T/pm2" --no-audit --no-fund pm2 >/dev/null || exit 1
git init -q "$APP_DIR" && git -C "$APP_DIR" -c user.name=t -c user.email=t@test.invalid commit -q --allow-empty -m test
cd "$APP_DIR/apps/web" || exit 1
npm init -y >/dev/null && npm install --no-audit --no-fund argon2 sharp >/dev/null || exit 1
mkdir -p node_modules/@prisma/client && echo 'exports.PrismaClient = class {}' > node_modules/@prisma/client/index.js
touch .env
cat > site.js <<'JS'
if (process.env.BREAKS_ON_22 && process.version.startsWith('v22')) process.exit(1);
require('http').createServer((q, r) => r.end(`${process.version} ${process.env.KEPT || ''} ${process.env.SHELL_SECRET || 'none'}`)).listen(3000);
JS
echo 'setInterval(() => {}, 1000)' > other.js
# Like the live site: pm2 stored the full path of the old Node, and a memory limit.
KEPT=kept pm2 start site.js --name rm-web --interpreter "$(command -v node)" --max-memory-restart 900M >/dev/null
pm2 start other.js --name other >/dev/null
sleep 2
old="$(node -p 'process.versions.node.split(".")[0]')"
other="$(pm2 pid other)"
is "starts on the server's Node" "$(site)" "$old kept none"

SHELL_SECRET=x bash "$OPS" node-22; is "node-22: exit code" "$?" 0
is "the site runs on 22, keeps its settings, gets nothing from the shell" "$(site)" "22 kept none"
is "the program beside it was not restarted" "$(pm2 pid other)" "$other"
is "the server's own Node is unchanged" "$(node -p 'process.versions.node.split(".")[0]')" "$old"
is "deploys use 22" "$(bash "$OPS" status 2>/dev/null | grep -oE '== node v[0-9]+')" "== node v22"
is "its memory limit stays" "$(pm2 jlist | grep -oE '"max_memory_restart":[0-9]+' | sort -u | tail -1)" '"max_memory_restart":943718400'
pm2 restart rm-web >/dev/null; sleep 2
is "still 22 after the restart of a deploy" "$(site)" "22 kept none"
pm2 kill >/dev/null; pm2 resurrect >/dev/null; sleep 3
is "still 22 after a reboot" "$(site)" "22 kept none"

pm2 delete rm-web >/dev/null; rm "$HOME/flavrly-node"
KEPT=kept BREAKS_ON_22=1 pm2 start site.js --name rm-web >/dev/null; sleep 2
bash "$OPS" node-22; is "a site that fails on 22: exit code" "$?" 4
is "it is back on the old Node" "$(site)" "$old kept none"
is "deploys stay on the old Node" "$([ -e "$HOME/flavrly-node" ] && echo yes || echo no)" no

echo; [ "$FAILS" = 0 ] && echo "all passed" || { echo "$FAILS failed"; exit 1; }
