# Shared by the map scripts. Sourced, not run.
set -euo pipefail

ROOT=/opt/flavrly-maps
MAPS_USER=flavrly-maps
VALHALLA_VERSION=3.9.3
VALHALLA_WHEEL_SHA256=3b9aea5b8035ca5a5cb3073f8ca36a85402ec6cc6b629e47f3f1e7bc5a4d7873
# A site build on this server takes up to 4 GB of free memory (scripts/deploy-remote.sh). Maps must never eat into that.
BUILD_MB=4096

say() { printf '\n== %s\n' "$*"; }
die() { echo "STOP: $*" >&2; exit 1; }

# Nothing is changed before these pass. $1: MB the service keeps for itself (the rest of its limit is file cache, which
# Linux gives back), $2: its unit, $3: free disk needed in GB.
preflight() {
  [ "$(id -u)" = 0 ] || die "run with sudo"
  [ "$(uname -m)" = x86_64 ] || die "made for a 64-bit Intel or AMD server"
  grep -qx 'VERSION_ID="24.04"' /etc/os-release || die "made for Ubuntu 24.04"
  local free used need disk
  free=$(awk '/^MemAvailable/ {print int($2/1024)}' /proc/meminfo)
  # On a refresh the running service already holds its share.
  used=$(( $(systemctl show -p MemoryCurrent --value "$2" 2>/dev/null | grep -E '^[0-9]+$' || echo 0) / 1048576 ))
  need=$(( BUILD_MB + $1 ))
  [ $(( free + used )) -ge "$need" ] || die "$free MB of memory is free; $need MB is needed ($1 MB for the service, $BUILD_MB MB kept for a site build)"
  disk=$(df -BG --output=avail /opt | tail -1 | tr -dc 0-9)
  [ "$disk" -ge "$3" ] || die "$disk GB of disk is free; $3 GB is needed"
  echo "ok: $free MB memory and $disk GB disk free"
}

make_user() {
  id "$MAPS_USER" >/dev/null 2>&1 || useradd --system --home-dir "$ROOT" --shell /usr/sbin/nologin "$MAPS_USER"
  install -d -m 755 "$ROOT"
}

# The Valhalla programs, from the official wheel on PyPI. $1: folder for them. pip refuses any other file than the one pinned here.
install_valhalla() {
  [ -x "$1/bin/python" ] || python3 -m venv "$1"
  echo "pyvalhalla==$VALHALLA_VERSION --hash=sha256:$VALHALLA_WHEEL_SHA256" > "$1/requirements.txt"
  "$1/bin/pip" install --quiet --no-deps --only-binary :all: --require-hashes -r "$1/requirements.txt"
}

# $1: name, $2: memory limit in MB, $3: folder it may write to or "", $4: what to start.
write_unit() {
  cat > "/etc/systemd/system/$1.service" <<UNIT
[Unit]
Description=Flavrly maps: $1
After=network.target
StartLimitIntervalSec=600
StartLimitBurst=5

[Service]
User=$MAPS_USER
WorkingDirectory=$ROOT
ExecStart=$4
Restart=on-failure
RestartSec=15
# The site and the database always come first: a hard memory limit, the smallest share of the processor, first to go when memory runs out.
MemoryHigh=$(( $2 * 9 / 10 ))M
MemoryMax=$2M
MemorySwapMax=0
CPUWeight=10
CPUQuota=100%
Nice=15
IOWeight=10
OOMScoreAdjust=900
TasksMax=200
# This server only, whatever the program itself is told to listen on.
IPAddressDeny=any
IPAddressAllow=localhost
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
CapabilityBoundingSet=
${3:+ReadWritePaths=$3}
# Requests hold people's locations: keep none of them.
StandardOutput=null
StandardError=journal

[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload
}

# $1: seconds, rest: a check to repeat until it passes.
wait_for() {
  local end=$(( SECONDS + $1 )); shift
  until "$@" >/dev/null 2>&1; do
    [ "$SECONDS" -lt "$end" ] || return 1
    sleep 2
  done
}

# Puts folder $2 behind the link $1/current, restarts unit $3 and checks it with $4. Goes back to the old folder when that fails.
switch_to() {
  local base=$1 new=$2 unit=$3 check=$4 old=''
  [ ! -L "$base/current" ] || old=$(readlink -f "$base/current")
  ln -sfn "$new" "$base/current.new" && mv -T "$base/current.new" "$base/current"
  systemctl enable --quiet "$unit"
  systemctl restart "$unit" || true
  if wait_for 120 "$check"; then
    [ -z "$old" ] || [ "$old" = "$new" ] || rm -rf -- "$old"
    return 0
  fi
  journalctl -u "$unit" -n 20 --no-pager || true
  if [ -n "$old" ]; then
    ln -sfn "$old" "$base/current.new" && mv -T "$base/current.new" "$base/current"
    systemctl restart "$unit" || true
    rm -rf -- "$new"
    die "the new data did not work; the old data is back"
  fi
  systemctl disable --now "$unit" || true
  die "$unit did not start; it is switched off"
}

# $1: unit, $2: its folder under $ROOT.
remove_service() {
  [ "$(id -u)" = 0 ] || die "run with sudo"
  systemctl disable --now "$1" 2>/dev/null || true
  rm -f "/etc/systemd/system/$1.service"
  systemctl daemon-reload
  rm -rf -- "${ROOT:?}/${2:?}"
  echo "Removed $1. Take its address out of apps/web/.env and restart the site; it goes back to estimates or the public search."
}
