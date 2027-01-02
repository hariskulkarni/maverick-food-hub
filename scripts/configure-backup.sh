#!/usr/bin/env bash
#
# Runs ON THE VPS (via .github/workflows/configure-backup.yml). Connects deploy/backup.sh to Google Drive:
# installs rclone and age when missing, saves the Drive login and the settings, makes one real backup and
# checks that it arrived. Both values come from scripts/backup-drive-mac.sh, over standard input:
#   line 1       the age public key
#   then         the rclone settings with the Drive login
# Anyone can read this output on GitHub: no setting names, file names, sizes or counts.
set -euo pipefail
umask 077

APP_DIR="${APP_DIR:-/opt/restaurant-manager}"
ENV="$APP_DIR/apps/web/.env"
CONF="$HOME/.config/rclone/flavrly-backup.conf"   # its own file: other remotes of this user stay as they are
REMOTE=flavrly-drive
FOLDER="$REMOTE:Flavrly-backup"
RCLONE_VERSION=1.75.1   # sums: https://downloads.rclone.org/v1.75.1/SHA256SUMS
die() { echo "ERROR: $*"; exit 1; }

[ -f "$ENV" ] || die "the settings file of the site was not found"
TMP="$(mktemp -d)" || exit 1
trap 'rm -rf "${TMP:?}"' EXIT
IFS= read -r recipient || true
cat > "$TMP/conf"
[[ "$recipient" =~ ^age1[a-z0-9]{58}$ ]] || die "the public key is not valid. Nothing was changed."
{ grep -qx "\[$REMOTE\]" "$TMP/conf" && grep -qx 'scope = drive.file' "$TMP/conf" && grep -q '^token = .*"refresh_token":"[^"]' "$TMP/conf"; } \
  || die "the Drive login is not complete. Nothing was changed."

need_sudo() { sudo -n true 2>/dev/null || die "$1 is missing and the deploy user has no passwordless sudo. Nothing was changed."; }
if ! command -v age >/dev/null 2>&1; then
  need_sudo age
  { sudo -n apt-get update && sudo -n env DEBIAN_FRONTEND=noninteractive apt-get install -y age; } >/dev/null 2>&1 </dev/null || die "age could not be installed"
fi
if ! command -v rclone >/dev/null 2>&1; then
  need_sudo rclone
  case "$(uname -m)" in
    x86_64) arch=amd64 sum=982b5aa772841168f8e380f139e9e787b2a105403e32b94da8676a0e1c0a13ab ;;
    aarch64) arch=arm64 sum=03f2504174034b6d004152ed7369251c9a9ec1f7e0836eda420f5c7a5ec0dff9 ;;
    *) die "no rclone for this kind of server" ;;
  esac
  name="rclone-v$RCLONE_VERSION-linux-$arch"
  curl -fsSL --max-time 300 "https://downloads.rclone.org/v$RCLONE_VERSION/$name.zip" -o "$TMP/rclone.zip" || die "the rclone download failed"
  echo "$sum  $TMP/rclone.zip" | sha256sum -c - >/dev/null 2>&1 || die "the rclone download has a wrong checksum"
  python3 -m zipfile -e "$TMP/rclone.zip" "$TMP" || die "rclone could not be unpacked"
  sudo -n install -m 0755 "$TMP/$name/rclone" /usr/local/bin/rclone || die "rclone could not be installed"
fi
echo "rclone and age are installed"

rclone --config "$TMP/conf" about "$REMOTE:" >/dev/null 2>&1 || die "Google Drive refused the login. The backup settings were not changed."
echo "Google Drive accepts the login"

mkdir -p "$(dirname "$CONF")"
install -m 0600 "$TMP/conf" "$CONF"
cp -p "$ENV" "$TMP/env.old"
{
  grep -vE '^(RCLONE_REMOTE|RCLONE_CONFIG|BACKUP_AGE_RECIPIENT)=' "$TMP/env.old" || true
  printf '%s\n' "RCLONE_REMOTE=$FOLDER" "RCLONE_CONFIG=$CONF" "BACKUP_AGE_RECIPIENT=$recipient"
} > "$TMP/env.new"
cat "$TMP/env.new" > "$ENV"   # keeps the file's owner and permissions

# shellcheck source=deploy/pg-env.sh
. "$APP_DIR/deploy/pg-env.sh" || exit 1
log="$(backup_dir)/configure-backup.log"
mkdir -p "$(backup_dir)"
today="$(date +%F)"
if ! bash "$APP_DIR/deploy/backup.sh" > "$log" 2>&1 </dev/null; then
  cat "$TMP/env.old" > "$ENV"
  step="$(sed -nE 's/.*BACKUP FAILED at step: ([a-z-]+).*/\1/p' "$log")"
  die "the backup failed at step: ${step:-unknown}. The old settings are back. Details are on the server, in the backup folder."
fi
# backup.sh compared size and hash of everything it sent; this makes sure today's two files are among them.
listed="$(rclone --config "$CONF" lsf "$FOLDER/$(setting RCLONE_PATH restaurant-manager)/daily" --files-only --include "*-$today.*.age" 2>/dev/null | wc -l)" || listed=0
[ "$((listed))" = 2 ] || die "today's backup is not listed in Google Drive"
echo "DONE: today's encrypted backup is in Google Drive; size and checksum match. It now runs every night."
