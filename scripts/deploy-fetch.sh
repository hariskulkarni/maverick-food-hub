# shellcheck shell=bash
# First half of a deploy, run ON THE VPS by .github/workflows/deploy.yml:
#   <token on stdin> | bash -lc "<this file>" deploy-fetch <app-dir> <owner/repo> <sha> [--migrate]
#
# Fetches main with the job's short-lived token, then starts the deploy script OF THAT COMMIT
# (the copy on the server may predate it). The token is read from standard input, lives only in
# the environment of `git fetch`, and is never an argument, printed, or stored in git config.
# While the repo is public GitHub does not ask for it.
set -euo pipefail

IFS= read -r GH_TOKEN || true
exec </dev/null
APP_DIR="$1"; REPO="$2"; SHA="$3"; shift 3
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "ERROR: bad commit id" >&2; exit 1; }
[[ "$REPO" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]] || { echo "ERROR: bad repository name" >&2; exit 1; }
cd "$APP_DIR" || exit 1

# The empty credential.helper drops every configured helper, so nothing can save the token.
# shellcheck disable=SC2016  # $GH_TOKEN is expanded by the helper, from its environment
GH_TOKEN="$GH_TOKEN" GIT_TERMINAL_PROMPT=0 git \
  -c credential.helper= \
  -c credential.helper='!f() { if [ "$1" = get ]; then printf "username=x-access-token\npassword=%s\n" "$GH_TOKEN"; fi; }; f' \
  fetch --no-tags "${GIT_BASE_URL:-https://github.com}/$REPO.git" "+refs/heads/main:refs/remotes/origin/main" \
  || { echo "ERROR: git fetch failed" >&2; exit 1; }
unset GH_TOKEN

git merge-base --is-ancestor "$SHA" refs/remotes/origin/main || { echo "ERROR: $SHA is not on main" >&2; exit 1; }
if [ "$(git rev-parse HEAD)" != "$SHA" ] && git merge-base --is-ancestor "$SHA" HEAD; then
  echo "A newer commit is already deployed; nothing to do."
  exit 0
fi

SCRIPT="$(mktemp)" || exit 1
trap 'rm -f "$SCRIPT"' EXIT
git show "$SHA:scripts/deploy-remote.sh" > "$SCRIPT" || exit 1
APP_DIR="$APP_DIR" bash "$SCRIPT" --commit "$SHA" "$@"
