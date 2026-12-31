#!/usr/bin/env bash
# Builds the road data for Andhra Pradesh and Telangana. Run it on GitHub Actions (.github/workflows/maps-data.yml) or any
# 64-bit Linux computer with 4 GB of memory and Python 3.12, NOT on the live server.
#   bash scripts/maps/build-roads.sh OUT_FOLDER     makes OUT_FOLDER/flavrly-roads.tar and its .sha256
# The result holds everything the server needs: the engine, its settings and the roads. The server installs no packages.
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
OUT=$(mkdir -p "${1:?folder for the result}" && cd "$1" && pwd)
WORK=$(mktemp -d); trap 'kill "${SERVICE:-}" 2>/dev/null || true; rm -rf -- "$WORK"' EXIT
STATES=(andhra_pradesh telangana)
SOURCE=https://download.openstreetmap.fr/extracts/asia/india

# The official wheel on PyPI. pip refuses any other file than the one pinned here.
VALHALLA_VERSION=3.9.3
VALHALLA_WHEEL_SHA256=3b9aea5b8035ca5a5cb3073f8ca36a85402ec6cc6b629e47f3f1e7bc5a4d7873

say "Programs"
python3 -m venv "$WORK/venv"
echo "pyvalhalla==$VALHALLA_VERSION --hash=sha256:$VALHALLA_WHEEL_SHA256" > "$WORK/requirements.txt"
"$WORK/venv/bin/pip" install --quiet --no-deps --only-binary :all: --require-hashes -r "$WORK/requirements.txt"
BIN=$("$WORK/venv/bin/python" -m valhalla print_bin_path)

say "OpenStreetMap data"
for s in "${STATES[@]}"; do
  curl -fsS --retry 3 --max-time 900 -o "$WORK/$s.osm.pbf" "$SOURCE/$s.osm.pbf"
  # Published next to the file. It finds a broken download; it cannot prove who made the file.
  curl -fsS --retry 3 --max-time 60 "$SOURCE/$s.osm.pbf.md5" | awk -v f="$WORK/$s.osm.pbf" '{print $1 "  " f}' | md5sum -c -
done

say "Road graph"
"$WORK/venv/bin/python" -m valhalla.valhalla_build_config --mjolnir-tile-dir "$WORK/tiles" --mjolnir-tile-extract "$WORK/roads.tar" \
  --mjolnir-admin "$WORK/admins.sqlite" --mjolnir-timezone "" --mjolnir-concurrency 2 --httpd-service-listen tcp://127.0.0.1:18002 > "$WORK/valhalla.json"
"$BIN/valhalla_build_admins" -c "$WORK/valhalla.json" "$WORK"/*.osm.pbf > "$WORK/log" 2>&1 || { tail -20 "$WORK/log"; exit 1; }
# A state file has no outline of India, so Valhalla would think that people drive on the right.
python3 - "$WORK/admins.sqlite" <<'PY'
import sqlite3, sys
db = sqlite3.connect(sys.argv[1])
assert db.execute('UPDATE admins SET drive_on_right = 0').rowcount >= 2, 'no state outlines found'
db.commit()
PY
"$BIN/valhalla_build_tiles" -c "$WORK/valhalla.json" "$WORK"/*.osm.pbf > "$WORK/log" 2>&1 || { tail -20 "$WORK/log"; exit 1; }
"$WORK/venv/bin/python" -m valhalla.valhalla_build_extract -c "$WORK/valhalla.json" --overwrite

say "Check: Guntur to Vijayawada, both ends public railway stations"
"$BIN/valhalla_service" "$WORK/valhalla.json" 1 > "$WORK/log" 2>&1 & SERVICE=$!
ask() { curl -fsS --max-time 20 -d '{"locations":[{"lat":16.3008,"lon":80.4428},{"lat":16.5181,"lon":80.6197}],"costing":"motor_scooter"}' http://127.0.0.1:18002/route -o "$WORK/answer.json"; }
wait_for 60 ask || { tail -20 "$WORK/log"; die "the new data gives no route"; }
python3 - "$WORK/answer.json" <<'PY'
import json, sys
km = json.load(open(sys.argv[1]))['trip']['summary']['length']
assert 25 < km < 60, f'{km} km is not Guntur to Vijayawada'
print(f'ok: {km} km')
PY

say "Bundle for the server"
kill "$SERVICE"; wait "$SERVICE" 2>/dev/null || true
B=$WORK/bundle
# The engine finds its libraries relative to itself, so keep the two folders as they are.
mkdir -p "$B/engine/valhalla/bin"
cp "$BIN/valhalla_service" "$B/engine/valhalla/bin/"
cp -r "$BIN/../../pyvalhalla.libs" "$B/engine/"
mv "$WORK/roads.tar" "$B/roads.tar"
"$WORK/venv/bin/python" -m valhalla.valhalla_build_config --mjolnir-tile-dir "" --mjolnir-tile-extract "$ROOT/roads/current/roads.tar" \
  --mjolnir-admin "" --mjolnir-timezone "" --mjolnir-max-cache-size 134217728 --httpd-service-listen tcp://127.0.0.1:8002 \
  --httpd-service-timeout-seconds 4 --service-limits-motor-scooter-max-distance 200000 > "$B/valhalla.json"
tar -cf "$OUT/flavrly-roads.tar" -C "$B" engine roads.tar valhalla.json
(cd "$OUT" && sha256sum flavrly-roads.tar > flavrly-roads.tar.sha256 && ls -l flavrly-roads.tar && cat flavrly-roads.tar.sha256)
