#!/usr/bin/env bash
#
# Runs on the OWNER'S MAC, from the repository folder. Off-server backups in Google Drive.
#
#   bash scripts/backup-drive-mac.sh          # once: connect Google Drive, make the backup key, send both to GitHub
#   bash scripts/backup-drive-mac.sh fetch    # get the newest backup from Drive and open it
#
# Before the first run, once, in the Google Cloud project that Flavrly sign-in already uses:
# deploy/README.md, "Backups in Google Drive".
# macOS has bash 3.2, where a failed [[ ]] does not stop the script: every check ends in || exit 1.
set -euo pipefail
umask 077

REPO=hariskulkarni/maverick-food-hub
REMOTE=flavrly-drive
FOLDER="$REMOTE:Flavrly-backup/restaurant-manager/daily"
DIR="$HOME/flavrly-backup-key"
KEY="$DIR/backup-key.txt"
CONF="$DIR/rclone.conf"
die() { echo "STOPPED: $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "$1 is missing. Run: brew install rclone age gh"; }

fetch() {
  local out name newest
  need rclone; need age
  [ -s "$KEY" ] && [ -s "$CONF" ] || die "the backup key or the Drive login is not in $DIR"
  out="$HOME/flavrly-restore-$(date +%Y%m%d-%H%M%S)"
  mkdir "$out" || exit 1
  for name in 'rm-*.dump.gz.age' 'files-*.tar.gz.age'; do
    newest="$(rclone --config "$CONF" lsf "$FOLDER" --files-only --include "$name" | sort | tail -n 1)" || die "Google Drive cannot be read"
    [ -n "$newest" ] || die "there is no backup in Google Drive"
    rclone --config "$CONF" copy "$FOLDER/$newest" "$out" || die "the download failed"
    age -d -i "$KEY" -o "$out/${newest%.age}" "$out/$newest" || die "this key does not open $newest"
    gzip -t "$out/${newest%.age}" || die "${newest%.age} is damaged"
  done
  echo "Opened the newest backup. It holds customer data, so delete this folder when you are done:"
  ls "$out"/*.gz
}

setup() {
  local client="" f id secret
  need rclone; need age-keygen; need gh
  gh auth status >/dev/null 2>&1 || die "not signed in to GitHub. Run: gh auth login"
  # The newest Desktop client in Downloads; the file of the sign-in client says "web" instead.
  for f in "$HOME"/Downloads/client_secret_*.json; do
    if [ -f "$f" ] && grep -q '"installed"' "$f" && { [ -z "$client" ] || [ "$f" -nt "$client" ]; }; then client="$f"; fi
  done
  [ -n "$client" ] || die "no Desktop client file (client_secret_….json) in Downloads. See deploy/README.md, \"Backups in Google Drive\""
  id="$(sed -n 's/.*"client_id" *: *"\([^"]*\)".*/\1/p' "$client")"
  secret="$(sed -n 's/.*"client_secret" *: *"\([^"]*\)".*/\1/p' "$client")"
  [ -n "$id" ] && [ -n "$secret" ] || die "the client file cannot be read"

  mkdir -p "$DIR" && chmod 700 "$DIR" || exit 1
  if [ ! -s "$KEY" ]; then age-keygen -o "$KEY" 2>/dev/null || die "the backup key could not be made"; fi
  chmod 600 "$KEY" || exit 1

  # In a file, not as arguments: `ps` shows arguments. use_trash: files in the bin still fill the storage.
  printf '[%s]\ntype = drive\nclient_id = %s\nclient_secret = %s\nscope = drive.file\nuse_trash = false\n' "$REMOTE" "$id" "$secret" > "$CONF.new" || exit 1
  echo "Your browser opens now: choose the Google account for the backups and press Allow."
  # Signs in through the browser, because the settings have no token yet.
  rclone --config "$CONF.new" config update "$REMOTE" scope=drive.file --no-output || die "Google did not give access"
  grep -q '^token = .*"refresh_token":"[^"]' "$CONF.new" || die "Google gave no lasting access"
  rclone --config "$CONF.new" about "$REMOTE:" >/dev/null || die "Google Drive does not answer. Is the Google Drive API switched on in the project?"
  chmod 600 "$CONF.new" && mv "$CONF.new" "$CONF" || exit 1

  gh secret set BACKUP_RCLONE_CONF --repo "$REPO" < "$CONF" >/dev/null || die "GitHub did not take the Drive login"
  age-keygen -y "$KEY" | gh secret set BACKUP_AGE_RECIPIENT --repo "$REPO" >/dev/null || die "GitHub did not take the public key"
  cat <<TXT
Done. Google Drive is connected.

IMPORTANT: this file is the only key that opens the backups:
  $KEY
Keep a second copy away from this Mac, for example in your password manager or on a USB stick.
Without it nobody can open the backups. Do not put it in the same Google Drive, and send it to nobody.

You can delete the client_secret file in Downloads now.
Next: GitHub → Actions → "Configure backup" → Run workflow.
TXT
}

case "${1:-}" in "") setup ;; fetch) fetch ;; *) echo "usage: $0 [fetch]" >&2; exit 2 ;; esac
