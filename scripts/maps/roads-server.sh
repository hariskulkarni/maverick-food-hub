#!/usr/bin/env bash
# The road engine (Valhalla) on the live server, for 127.0.0.1 only.
#   bash scripts/maps/roads-server.sh check                  is there room for it? changes nothing
#   bash scripts/maps/roads-server.sh status                 does it run and answer? changes nothing
#   sudo bash scripts/maps/roads-server.sh install FOLDER    first time and every refresh; FOLDER has flavrly-roads.tar and its .sha256
#   sudo bash scripts/maps/roads-server.sh uninstall
# FOLDER comes from build-roads.sh, run somewhere else. Nothing here touches the site, nginx, the database or packages.
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
UNIT=flavrly-roads
MEMORY_MB=900
OWN_MB=400 # measured 305 MB with both states
BASE=$ROOT/roads

route_works() {
  curl -fsS --max-time 10 -d '{"locations":[{"lat":16.3008,"lon":80.4428},{"lat":16.3130,"lon":80.4290}],"costing":"motor_scooter"}' \
    http://127.0.0.1:8002/route | grep -q '"trip"'
}

check() {
  preflight "$OWN_MB" "$UNIT" 5
  if ! systemctl is-active --quiet "$UNIT" && ss -Hltn 'sport = :8002' | grep -q .; then die "something else already uses port 8002"; fi
}

case "${1:-}" in
  check) check ;;
  status)
    [ -e "$BASE/current/roads.tar" ] || { echo "road engine: not installed"; exit 0; }
    echo "road engine: $(systemctl is-active "$UNIT" || true), after a reboot: $(systemctl is-enabled "$UNIT" 2>/dev/null || true)"
    echo "installed $(date -r "$BASE/current" +%F), $(du -shL "$BASE/current" | cut -f1) of disk"
    echo "holds $(held_mb "$UNIT") MB of memory, limit $MEMORY_MB MB; $(systemctl show -p NRestarts --value "$UNIT") restarts by itself"
    route_works || die "it gives no route"
    echo "ok: it gives a route"
    ;;
  install)
    need_root
    FROM=$(cd "${2:?folder with flavrly-roads.tar}" && pwd)
    check
    say "Checking the download"
    (cd "$FROM" && sha256sum -c flavrly-roads.tar.sha256)

    say "Installing"
    new_folder
    tar -xf "$FROM/flavrly-roads.tar" -C "$NEW" --no-same-owner --no-same-permissions
    # The last number is how many requests it works on at once.
    write_unit "$UNIT" "$MEMORY_MB" "" "$BASE/current/engine/valhalla/bin/valhalla_service $BASE/current/valhalla.json 1"
    switch_to "$UNIT" route_works
    say "Done: the road engine gives routes"
    ;;
  uninstall) remove_service "$UNIT" roads ;;
  *) sed -n '2,7p' "$0"; exit 1 ;;
esac
