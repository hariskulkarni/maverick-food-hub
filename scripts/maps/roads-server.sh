#!/usr/bin/env bash
# The road engine (Valhalla) on the live server, for 127.0.0.1 only.
#   sudo bash scripts/maps/roads-server.sh install FOLDER    first time and every refresh; FOLDER has roads.tar and roads.tar.sha256
#   sudo bash scripts/maps/roads-server.sh uninstall
# FOLDER comes from build-roads.sh, run somewhere else. Nothing here touches the site, nginx or the database.
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
UNIT=flavrly-roads
MEMORY_MB=900
OWN_MB=400 # measured 305 MB with both states
BASE=$ROOT/roads

route_works() {
  curl -fsS --max-time 10 -d '{"locations":[{"lat":16.3008,"lon":80.4428},{"lat":16.3130,"lon":80.4290}],"costing":"motor_scooter"}' \
    http://127.0.0.1:8002/route | grep -q '"trip"'
}

case "${1:-}" in
  install)
    FROM=$(cd "${2:?folder with roads.tar}" && pwd)
    preflight "$OWN_MB" "$UNIT" 5
    if ! systemctl is-active --quiet "$UNIT" && ss -Hltn 'sport = :8002' | grep -q .; then die "something else already uses port 8002"; fi
    say "Checking the road data"
    (cd "$FROM" && sha256sum -c roads.tar.sha256)

    say "Installing"
    dpkg-query -W python3-venv >/dev/null 2>&1 || { apt-get update -q; apt-get install -y -q python3-venv; }
    make_user
    install -d -m 755 "$BASE"
    install_valhalla "$BASE/venv"
    BIN=$("$BASE/venv/bin/python" -m valhalla print_bin_path)
    NEW=$BASE/data-$(date +%Y%m%d%H%M%S)
    install -d -m 755 "$NEW"
    install -m 644 "$FROM/roads.tar" "$NEW/roads.tar"
    "$BASE/venv/bin/python" -m valhalla.valhalla_build_config --mjolnir-tile-dir "" --mjolnir-tile-extract "$BASE/current/roads.tar" \
      --mjolnir-admin "" --mjolnir-timezone "" --mjolnir-max-cache-size 134217728 --httpd-service-listen tcp://127.0.0.1:8002 \
      --httpd-service-timeout-seconds 4 --service-limits-motor-scooter-max-distance 200000 > "$NEW/valhalla.json"
    # The last number is how many requests it works on at once.
    write_unit "$UNIT" "$MEMORY_MB" "" "$BIN/valhalla_service $BASE/current/valhalla.json 1"
    switch_to "$BASE" "$NEW" "$UNIT" route_works
    say "Done. First time only: add this line to apps/web/.env and restart the site"
    echo 'VALHALLA_URL="http://127.0.0.1:8002"'
    ;;
  uninstall) remove_service "$UNIT" roads ;;
  *) sed -n '2,5p' "$0"; exit 1 ;;
esac
