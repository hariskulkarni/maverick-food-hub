#!/usr/bin/env bash
# Checks the rules in .gitleaks.toml. Run: bash scripts/tests/gitleaks.test.sh [gitleaks binary]
# The passwords are put together here, so that this file is no finding itself.
set -uo pipefail
GITLEAKS="${1:-gitleaks}"
CONFIG="$(cd "$(dirname "$0")/../.." && pwd)/.gitleaks.toml"
T="$(mktemp -d)" || exit 1
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/src/__tests__" "$T/docs" || exit 1
FAILS=0
check() {   # check <0 = clean | 1 = finding> <file> <content>
  printf '%s\n' "$3" > "$T/src/$2"
  "$GITLEAKS" detect --no-git --source "$T/src" --config "$CONFIG" --no-banner --redact --exit-code 1 >/dev/null 2>&1
  local rc=$?
  rm "$T/src/$2"
  if [ "$rc" = "$1" ]; then echo "  ok   $2 -> $rc"; else echo "  FAIL $2 -> $rc, want $1"; FAILS=$((FAILS + 1)); fi
}
P="Winter@$((20000 + 261))"; Q="xK9mv$((7000 + 21))TqLw"
check 1 __tests__/login.test.ts "const user = { password: '$Q' };"
check 1 seed.ts "await bcrypt.hash('$Q', 10)"
check 1 accounts.md "| admin | $P |"
check 1 sample.example "ADMIN_PASSWORD=\"$Q\""
check 0 ok.test.ts "const user = { password: 'made-up-pass' }; const p = process.env.ADMIN_PASSWORD;"
check 0 form.tsx 'const [password, setPassword] = useState(""); label="Password"'
[ "$FAILS" = 0 ] || exit 1
