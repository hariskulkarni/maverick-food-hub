# shellcheck shell=bash
# Sourced by backup.sh and restore-drill.sh. Settings come from the environment first, then from
# apps/web/.env (read line by line, never executed), so cron and GitHub runs need no extra setup.
APP_DIR="${APP_DIR:-/opt/restaurant-manager}"
ENV_FILE="${ENV_FILE:-$APP_DIR/apps/web/.env}"

setting() {   # setting <NAME> [default]
    local v="${!1:-}"
    if [ -z "$v" ] && [ -r "$ENV_FILE" ]; then
        v="$(sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1)"
        case "$v" in
            \"*) v="${v#\"}"; v="${v%%\"*}" ;;
            \'*) v="${v#\'}"; v="${v%%\'*}" ;;
        esac
    fi
    printf '%s' "${v:-${2:-}}"
}

urldecode() { local v="${1//\\/\\\\}"; printf '%b' "${v//%/\\x}"; }

# Connection from DATABASE_URL as PG* variables: a URL argument would show the password in `ps`.
# DB_NAME / DB_USER / DB_HOST / DB_PORT still win when set.
load_pg_env() {
    local url
    url="$(setting DATABASE_URL)"
    if [[ "$url" =~ ^postgres(ql)?://([^:@/]+)(:([^@/]*))?@([^:/?]+)(:([0-9]+))?/([^?]+) ]]; then
        export PGUSER PGHOST PGPORT PGDATABASE
        PGUSER="$(urldecode "${BASH_REMATCH[2]}")"
        PGHOST="${BASH_REMATCH[5]}"
        PGPORT="${BASH_REMATCH[7]:-5432}"
        PGDATABASE="$(urldecode "${BASH_REMATCH[8]}")"
        if [ -n "${BASH_REMATCH[4]}" ]; then
            PGPASSWORD="$(urldecode "${BASH_REMATCH[4]}")"; export PGPASSWORD
        fi
    elif [ -n "$url" ] && [ -z "${DB_NAME:-}" ]; then
        echo "ERROR: DATABASE_URL has a form this script cannot read" >&2; return 1
    fi
    export PGUSER="${DB_USER:-${PGUSER:-restaurant_manager}}" PGHOST="${DB_HOST:-${PGHOST:-127.0.0.1}}"
    export PGPORT="${DB_PORT:-${PGPORT:-5432}}" PGDATABASE="${DB_NAME:-${PGDATABASE:-restaurant_manager}}"
}

# /var/backups/restaurant-manager when an admin prepared it for this user, else the home folder.
backup_dir() {
    local d
    d="$(setting BACKUP_DIR)"
    if [ -z "$d" ]; then
        d=/var/backups/restaurant-manager
        [ -w "$d" ] || d="$HOME/flavrly-backups"
    fi
    printf '%s' "$d"
}
