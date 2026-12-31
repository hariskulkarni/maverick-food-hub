# shellcheck shell=bash
# Shared by the map scripts. Sourced, not run.
set -euo pipefail
umask 022

ROOT=/opt/flavrly-maps
MAPS_USER=flavrly-maps
# A site build on this server takes up to 4 GB of free memory (scripts/deploy-remote.sh). Maps must never eat into that.
BUILD_MB=4096

say() { printf '\n== %s\n' "$*"; }
die() { echo "STOP: $*" >&2; exit 1; }

# For everything that changes something: as root, one at a time.
need_root() {
  [ "$(id -u)" = 0 ] || die "run with sudo"
  exec 9> /run/flavrly-maps.lock
  flock -n 9 || die "another map installation is running"
}

# MB that unit $1 really holds. Not MemoryCurrent: that counts file cache, which MemAvailable already counts as free.
held_mb() {
  local group; group=$(systemctl show -p ControlGroup --value "$1" 2>/dev/null || true)
  if [ -n "$group" ] && [ -r "/sys/fs/cgroup$group/memory.stat" ]; then
    awk '$1 == "anon" {print int($2 / 1048576)}' "/sys/fs/cgroup$group/memory.stat"
  else echo 0; fi
}

# Changes nothing, needs no root. $1: MB the service keeps for itself (the rest of its limit is file cache, which
# Linux gives back), $2: its unit, $3: free disk needed in GB.
preflight() {
  [ "$(uname -m)" = x86_64 ] || die "made for a 64-bit Intel or AMD server"
  grep -qx 'VERSION_ID="24.04"' /etc/os-release || die "made for Ubuntu 24.04"
  local free used need disk
  free=$(awk '/^MemAvailable/ {print int($2/1024)}' /proc/meminfo)
  # On a refresh the running service already holds its share.
  used=$(held_mb "$2")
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
# NETLINK: Valhalla lists the network interfaces at its start, and stops when it may not.
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX AF_NETLINK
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

# Makes folder $NEW under $BASE. At the end, however that comes, only the folder in use stays.
new_folder() {
  make_user
  install -d -m 755 "$BASE"
  drop_unused
  trap drop_unused EXIT
  NEW=$BASE/data-$(date +%Y%m%d%H%M%S)
  install -d -m 755 "$NEW"
}
drop_unused() {
  local d
  rm -f -- "$BASE/download"
  for d in "$BASE"/data-*; do
    if [ -d "$d" ] && ! [ "$d" -ef "$BASE/current" ]; then rm -rf -- "$d"; fi
  done
}

# Without reset-failed systemd refuses the start after some crashes, also of a good version.
start_unit() { systemctl reset-failed "$1" 2>/dev/null || true; systemctl restart "$1" || true; }
point_to() { ln -sfn "$1" "$BASE/current.new" && mv -T "$BASE/current.new" "$BASE/current"; }

# Puts $NEW behind the link $BASE/current, restarts unit $1 and checks it with $2. Goes back to the old folder when that
# fails. It starts after a reboot only once it has worked.
switch_to() {
  local unit=$1 check=$2 old=''
  [ ! -d "$BASE/current" ] || old=$(readlink -f "$BASE/current")
  point_to "$NEW"
  start_unit "$unit"
  if wait_for 120 "$check"; then systemctl enable --quiet "$unit"; return 0; fi
  journalctl -u "$unit" -n 20 --no-pager || true
  if [ -n "$old" ]; then
    point_to "$old"
    start_unit "$unit"
    wait_for 120 "$check" || die "the new data did not work, and the old data does not answer either; the site uses estimates"
    die "the new data did not work; the old data is back and answers"
  fi
  systemctl disable --now --quiet "$unit" 2>/dev/null || true
  rm -f -- "$BASE/current" "/etc/systemd/system/$unit.service"
  systemctl daemon-reload
  die "$unit did not start; it is removed again"
}

# $1: unit, $2: its folder under $ROOT.
remove_service() {
  need_root
  systemctl disable --now --quiet "$1" 2>/dev/null || true
  rm -f "/etc/systemd/system/$1.service"
  systemctl daemon-reload
  systemctl reset-failed "$1" 2>/dev/null || true
  rm -rf -- "${ROOT:?}/${2:?}"
  echo "Removed $1. If its address is still in apps/web/.env, take it out and restart the site."
}
