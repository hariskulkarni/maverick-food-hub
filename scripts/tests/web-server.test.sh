#!/usr/bin/env bash
# Checks `server-ops.sh web-server-preview` and `web-server-apply` on sample nginx settings as certbot leaves
# them, with stubs for the server; then the changed settings with a real nginx, when this computer has one.
# Run: bash scripts/tests/web-server.test.sh
# shellcheck disable=SC2016  # the stubs expand their own variables
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)" || exit 1
T="$(cd "$(mktemp -d)" && pwd -P)" || exit 1
trap '[ ! -f "$T/nginx.pid" ] || kill "$(cat "$T/nginx.pid")"; rm -rf "$T"' EXIT
FAILS=0
is() { if [ "$2" = "$3" ]; then echo "  ok   $1"; else echo "  FAIL $1 (got '$2', want '$3')"; FAILS=$((FAILS + 1)); fi; }
stub() { printf '#!/usr/bin/env bash\n%s\n' "$2" > "$T/bin/$1"; chmod +x "$T/bin/$1"; }
REAL_NGINX="$(PATH="$PATH:/usr/sbin" command -v nginx || true)"

APP="$T/app"; export T WEB_BACKUPS="$T/backups"
E="$T/etc"; MAIN="$E/sites-available/restaurant-manager"; PORTAL="$E/sites-available/portal.flavrly.in"; OTHER="$E/sites-enabled/other"
mkdir -p "$T/bin" "$APP/deploy" "$APP/scripts/nginx" "$E/sites-available" "$E/sites-enabled"
cp "$REPO_ROOT/deploy/updating.html" "$APP/deploy/"; cp "$REPO_ROOT/scripts/nginx/edit-sites.cjs" "$APP/scripts/nginx/"
echo "user www-data;" > "$E/nginx.conf"
ln -s "$MAIN" "$E/sites-enabled/restaurant-manager"; ln -s "$PORTAL" "$E/sites-enabled/portal.flavrly.in"

samples() {
  cat > "$MAIN" <<'C'
upstream restaurant_manager { server 127.0.0.1:3000; keepalive 32; }
# server { server_name flavrly.in; listen 443 ssl; }
server {
    server_name flavrly.in www.flavrly.in; # both
    # a } in a comment, and a quote: don't
    location ~ "^/x/[a-z]{2};$" { return 404; }
    location = /quote { add_header X-Test "a } b \" c" always; return 204; }
    location /api/ { proxy_pass http://restaurant_manager; proxy_set_header Host ${host}; }
    location / { proxy_pass http://restaurant_manager; }

    listen [::]:443 ssl ipv6only=on; # managed by Certbot
    listen 443 ssl; # managed by Certbot
    ssl_certificate /etc/letsencrypt/live/flavrly.in/fullchain.pem; # managed by Certbot
    ssl_certificate_key /etc/letsencrypt/live/flavrly.in/privkey.pem; # managed by Certbot
}
server {
    if ($host = flavrly.in) {
        return 301 https://$host$request_uri;
    } # managed by Certbot
    listen 80 default_server;
    server_name flavrly.in www.flavrly.in;
    return 404; # managed by Certbot
}
C
  # Odd spacing, all on few lines, no end of line at the end.
  printf 'server{listen   443   ssl ;server_name\n\tportal.flavrly.in;location /{proxy_pass http://127.0.0.1:3000;}\n\tssl_certificate /etc/letsencrypt/live/flavrly.in/fullchain.pem;ssl_certificate_key /etc/letsencrypt/live/flavrly.in/privkey.pem;}' > "$PORTAL"
  printf 'server {\n    listen 443 ssl;\n    server_name pay.flavrly.in;\n    ssl_certificate /etc/letsencrypt/live/flavrly.in/fullchain.pem;\n    ssl_certificate_key /etc/letsencrypt/live/flavrly.in/privkey.pem;\n}\n' > "$OTHER"
  rm -rf "$T/backups" "$T"/no-*; cp "$OTHER" "$T/other"; cp "$MAIN" "$T/main"; cp "$PORTAL" "$T/portal"; echo 1.24.0 > "$T/version"; : > "$T/calls"; load
}
load() { cat "$MAIN" "$PORTAL" > "$T/loaded"; }; export MAIN PORTAL
unchanged() { cmp -s "$MAIN" "$T/main" && cmp -s "$PORTAL" "$T/portal" && cmp -s "$OTHER" "$T/other" && echo yes || echo no; }
ops() { OUT="$(PATH="$T/bin:$PATH" APP_DIR="$APP" bash "$REPO_ROOT/scripts/server-ops.sh" "web-server-$1" 2>&1)"; RC=$?; }
count() { grep -c -- "$1" "$2"; }

stub npm 'exit 0'
stub sleep 'exit 0'
stub sudo '[ ! -f "$T/no-sudo" ] || exit 1; shift; if [ "$1" = -u ]; then shift 2; [ ! -f "$T/no-page" ] || exit 1; fi; exec "$@"'
stub nginx 'case "$1" in
  -v) echo "nginx version: nginx/$(cat "$T/version") (Ubuntu)" >&2 ;;
  -V) echo "configure arguments: --with-http_ssl_module --with-http_v2_module" >&2 ;;
  -T) [ ! -f "$T/no-files" ] || exit 1; echo "# configuration file $T/etc/nginx.conf:"; echo "user www-data;"; for f in "$T"/etc/sites-enabled/*; do echo "# configuration file $f:"; cat "$f"; echo; done ;;
  -t) if [ -f "$T/no-test" ] && grep -q updating.html "$MAIN"; then echo "nginx: [emerg] broken" >&2; exit 1; fi ;;
esac'
stub systemctl 'echo "$*" >> "$T/calls"; cat "$MAIN" "$PORTAL" > "$T/loaded"'
stub curl 'v=1.1; if grep -q "http2" "$T/loaded"; then v=2; [ ! -f "$T/no-site" ] || { echo "502 2"; exit 0; }; fi; printf "200 $v"'

echo "== preview"
samples; ops preview
is "changes nothing" "$RC:$(unchanged):$(count '' "$T/calls")" 0:yes:0
is "names both files and the version" "$(grep -c "^$E/sites-available/" <<<"$OUT"):$(grep -c '^nginx 1.24.0$' <<<"$OUT"):$(grep -c '^files to change: 2' <<<"$OUT")" 2:1:1
is "shows nothing of the other site or the keys" "$(grep -cE 'pay\.|privkey|ssl_cert' <<<"$OUT")" 0
touch "$T/no-sudo"; ops preview; is "says when there are no rights" "$(grep -c '^rights: NO' <<<"$OUT")" 1
ops apply; is "apply without rights changes nothing" "$RC:$(unchanged)" 3:yes

echo "== apply"
samples; ops apply
is "done, one reload, no restart" "$RC:$(cat "$T/calls")" "0:reload nginx"
is "every line that was there is still there" "$(diff "$T/main" "$MAIN" | grep '^<' | grep -vc 'listen .*443 ssl')" 0
is "both listeners, certbot's words stay" "$(count '443 ssl http2 ipv6only=on; # managed by Certbot' "$MAIN"):$(count 'listen 443 ssl http2; # managed by Certbot' "$MAIN"):$(count '443   ssl http2 ;' "$PORTAL")" 1:1:1
is "the page once in each https block, not in the http block" "$(count 'error_page 502 503 /updating.html;' "$MAIN"):$(count 'location = /updating.html {' "$MAIN"):$(count 'location = /updating.html {' "$PORTAL")" 1:1:1
is "the other site and the links stay" "$(cmp "$OTHER" "$T/other" && [ -L "$E/sites-enabled/restaurant-manager" ] && echo yes)" yes
is "the copies are the old files" "$(cat "$T"/backups/*/*-restaurant-manager | cmp - "$T/main" && cat "$T"/backups/*/*-portal.flavrly.in | cmp - "$T/portal" && echo yes)" yes
cp "$MAIN" "$T/main"; cp "$PORTAL" "$T/portal"; : > "$T/calls"; ops apply
is "a second time changes nothing" "$RC:$(unchanged):$(count '' "$T/calls"):$(grep -c 'in place already' <<<"$OUT")" 0:yes:0:1

samples; echo 1.28.0 > "$T/version"; ops apply
is "a new nginx gets its own form" "$RC:$(count '^    http2 on;$' "$MAIN"):$(grep -c 'ssl http2' "$MAIN")" 0:1:0
samples; sed -i.bak 's|^    location / {|    error_page 502 503 /updating.html;\n&|' "$MAIN" && rm "$MAIN.bak"; ops apply
is "half done by hand before: only the rest" "$RC:$(count 'error_page' "$MAIN"):$(count 'location = /updating.html' "$MAIN")" 0:1:1

UPLOAD='    location = /api/platform/app-releases/upload { proxy_request_buffering off; proxy_pass http://127.0.0.1:3000; }'
samples; ops apply; sed -i.bak "s|^    location / {|$UPLOAD\\n&|" "$MAIN" && rm "$MAIN.bak"; cp "$MAIN" "$T/main"; ops apply
is "the rider app file is taken in first, and only that changes" "$RC:$(diff "$T/main" "$MAIN" | grep -c '^[<>]'):$(count 'proxy_request_buffering on; proxy_pass' "$MAIN")" 0:2:1
cp "$MAIN" "$T/main"; cp "$PORTAL" "$T/portal"; ops apply; is "and a second time nothing changes" "$RC:$(unchanged)" 0:yes

echo "== goes back"
for bad in test site; do
  samples; touch "$T/no-$bad"; ops apply
  is "no-$bad: the old files are back" "$RC:$(unchanged):$(grep -c 'The old settings are back' <<<"$OUT")" 4:yes:1
done
is "after a site failed the old settings are loaded again" "$(cat "$T/calls")" $'reload nginx\nreload nginx'
echo "== stops before any change"
samples; touch "$T/no-page"; ops apply; is "the page cannot be read" "$RC:$(unchanged):$(count '' "$T/calls")" 1:yes:0
samples; touch "$T/no-files"; ops apply; is "the settings are broken already" "$RC:$(unchanged)" 1:yes
samples; echo 'server { listen 443 ssl; server_name other.in;' > "$PORTAL"; cp "$PORTAL" "$T/portal"; ops apply; is "no block for the portal" "$RC:$(unchanged)" 1:yes
samples; sed -i.bak 's|^    location / {|    error_page 500 502 /50x.html;\n&|' "$MAIN" && rm "$MAIN.bak"; cp "$MAIN" "$T/main"; ops apply; is "another error page is there" "$RC:$(unchanged)" 1:yes
samples; echo '}' >> "$MAIN"; cp "$MAIN" "$T/main"; ops apply; is "a file it cannot read" "$RC:$(unchanged)" 1:yes

echo "== the example files have the page in them"
for f in nginx.conf portal.flavrly.in.conf; do is "$f" "$(count 'error_page 502 503 /updating.html;' "$REPO_ROOT/deploy/$f"):$(count 'location = /updating.html {' "$REPO_ROOT/deploy/$f")" 1:1; done

echo "== real nginx"
if [ -z "$REAL_NGINX" ]; then echo "  skipped: no nginx on this computer"; else
  samples
  "$REAL_NGINX" -v 2>&1 | sed -nE 's#.*/([0-9.]+).*#\1#p' > "$T/version"
  ops apply; is "apply" "$RC" 0
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=flavrly.in -keyout "$T/key.pem" -out "$T/cert.pem" 2>/dev/null
  # Other ports and a test certificate; no app listens on 39999, as during an update.
  sed -E -e 's/\[::\]:443/[::]:38443/; s/(listen +)443/\138443/; s/listen 80 /listen 38080 /; s/127\.0\.0\.1:3000/127.0.0.1:39999/' \
    -e "s#/etc/letsencrypt/live/flavrly.in/fullchain.pem#$T/cert.pem#; s#/etc/letsencrypt/live/flavrly.in/privkey.pem#$T/key.pem#" "$MAIN" "$PORTAL" > "$T/sites.conf"
  printf 'pid %s/nginx.pid;\nerror_log %s/error.log;\nevents {}\nhttp { access_log off; client_body_temp_path %s/b; proxy_temp_path %s/p; fastcgi_temp_path %s/f; uwsgi_temp_path %s/u; scgi_temp_path %s/s; include %s/sites.conf; }\n' "$T" "$T" "$T" "$T" "$T" "$T" "$T" "$T" > "$T/nginx.conf"
  chmod 711 "$T"; chmod -R a+rX "$APP"
  "$REAL_NGINX" -c "$T/nginx.conf" 2>"$T/start" || { cat "$T/start"; FAILS=$((FAILS + 1)); }
  ask() { curl -sk -o "$T/body" -w '%{http_code} %{http_version}' --resolve "$1:38443:127.0.0.1" "${@:3}" "https://$1:38443$2"; }
  for h in flavrly.in portal.flavrly.in; do
    is "$h: the app is away" "$(ask "$h" /):$(count 'is being updated' "$T/body")" "502 2:2"
  done
  is "an API call keeps its 502" "$(ask flavrly.in /api/orders -X POST -d '{}')" "502 2"
  is "never stored" "$(ask flavrly.in / -D "$T/headers" >/dev/null; grep -ic 'cache-control: no-store' "$T/headers")" 1
  is "nobody can open the page itself" "$(ask flavrly.in /updating.html)" "404 2"
fi

echo; [ "$FAILS" = 0 ] && echo "all passed" || { echo "$FAILS failed"; exit 1; }
