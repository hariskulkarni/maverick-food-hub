#!/usr/bin/env bash
# Place search (Photon with GraphHopper's India data) on the live server, for 127.0.0.1 only.
#   bash scripts/maps/search-server.sh status            does it run and answer? changes nothing
#   sudo bash scripts/maps/search-server.sh install      first time and every refresh (GraphHopper updates it weekly)
#   sudo bash scripts/maps/search-server.sh uninstall
# Changes nothing on the site: "Server ops", maps-install-search does both, see README.md. Needs no building, only a 620 MB download.
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
UNIT=flavrly-search
MEMORY_MB=1300
OWN_MB=800 # measured 440 MB after 200 searches; a full heap needs more
HEAP_MB=512
BASE=$ROOT/search
VERSION=1.3.0
JAR_SHA256=a89707c0045e4807b2a1180e132e68e108d998709f48b6c94b98a6e281f571a5
DATA=https://download1.graphhopper.com/public/asia/india/photon-db-india-1.0-latest.tar.bz2

search_works() { curl -fsS --max-time 10 'http://127.0.0.1:2322/api?q=guntur&limit=1' | grep -q '"coordinates"'; }

case "${1:-}" in
  status)
    [ -e "$BASE/current/photon.jar" ] || { echo "place search: not installed"; exit 0; }
    echo "place search: $(systemctl is-active "$UNIT" || true), after a reboot: $(systemctl is-enabled "$UNIT" 2>/dev/null || true)"
    echo "installed $(date -r "$BASE/current" +%F), $(du -shL "$BASE/current" 2>/dev/null | cut -f1) of disk"
    echo "holds $(held_mb "$UNIT") MB of memory, limit $MEMORY_MB MB; $(systemctl show -p NRestarts --value "$UNIT") restarts by itself"
    search_works || die "it finds nothing"
    echo "ok: it finds a place"
    ;;
  install)
    need_root
    preflight "$OWN_MB" "$UNIT" 6
    if ! systemctl is-active --quiet "$UNIT" && ss -Hltn 'sport = :2322' | grep -q .; then die "something else already uses port 2322"; fi
    say "Programs"
    PACKAGES=()
    for p in openjdk-21-jre-headless bzip2; do
      [ "$(dpkg-query -W -f='${db:Status-Abbrev}' "$p" 2>/dev/null || true)" = 'ii ' ] || PACKAGES+=("$p")
    done
    # needrestart would restart the database or nginx after an install, without asking.
    export DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1
    [ ${#PACKAGES[@]} = 0 ] || { apt-get update -q; apt-get install -y -q --no-install-recommends -o DPkg::Lock::Timeout=120 "${PACKAGES[@]}"; }
    new_folder
    curl -fsSL --retry 3 --max-time 900 -o "$NEW/photon.jar" "https://github.com/komoot/photon/releases/download/$VERSION/photon-$VERSION.jar"
    echo "$JAR_SHA256  $NEW/photon.jar" | sha256sum -c -

    say "India place data"
    curl -fsSL --retry 3 --max-time 3600 --limit-rate 10M -o "$BASE/download" "$DATA"
    # Published next to the file. It finds a broken download; it cannot prove who made the file.
    curl -fsSL --retry 3 --max-time 60 "$DATA.md5" | awk -v f="$BASE/download" '{print $1 "  " f}' | md5sum -c -
    nice -n 19 ionice -c 3 tar -xjf "$BASE/download" -C "$NEW" --no-same-owner
    [ -d "$NEW/photon_data" ] || die "the download has no photon_data folder"
    chown -R "$MAPS_USER:" "$NEW/photon_data"

    write_unit "$UNIT" "$MEMORY_MB" "$BASE" "/usr/bin/java -Xms${HEAP_MB}m -Xmx${HEAP_MB}m -XX:MaxDirectMemorySize=128m -jar $BASE/current/photon.jar serve -data-dir $BASE/current -listen-ip 127.0.0.1 -listen-port 2322 -max-results 10 -max-reverse-results 20 -query-timeout 2"
    switch_to "$UNIT" search_works
    say "Done: place search answers"
    ;;
  uninstall) remove_service "$UNIT" search ;;
  *) sed -n '2,6p' "$0"; exit 1 ;;
esac
