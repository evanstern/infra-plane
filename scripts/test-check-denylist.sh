#!/usr/bin/env bash
# test-check-denylist.sh — self-test for check-denylist.sh in a throwaway git repository.
# Runs in CI before the real scan, so the check is proven to fail on a match.

set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/check-denylist.sh"
repo="$(mktemp -d)"
trap 'rm -rf "$repo"' EXIT
cd "$repo"
git init -q -b main
git config user.email "test@example.invalid"
git config user.name "test"
export HOME="$repo/home"   # never read the operator's local deny-list here

fail=0
expect() { # expect <exit-code> <label> -- command...
  local want="$1" label="$2"; shift 3
  local got=0 out
  out=$("$@" 2>&1) || got=$?
  if [ "$got" != "$want" ]; then
    echo "FAIL: $label (exit $got, want $want)"; echo "$out"; fail=1
  elif printf '%s' "$out" | grep -q -i "zz-private-host"; then
    echo "FAIL: $label printed the matched term"; fail=1
  else
    echo "ok: $label"
  fi
}

printf 'hello example.internal\n' > a.txt
git add a.txt && git commit -q -m "base"
base=$(git rev-parse HEAD)

DL=$'# comment line\nzz-private-host\n10\\.9\\.8\\.'

expect 0 "clean tree passes" -- env DENYLIST="$DL" "$script"
expect 2 "missing list fails when required" -- env DENYLIST="" DENYLIST_REQUIRED=1 "$script"
expect 0 "missing list skips when optional" -- env DENYLIST="" "$script"

printf 'host = ZZ-Private-Host.lan\n' > b.txt
git add b.txt && git commit -q -m "add b"
expect 1 "case-insensitive match in a file fails" -- env DENYLIST="$DL" "$script"
git rm -q b.txt && git commit -q -m "remove b"

printf 'ip = 10.9.8.7\n' > c.txt
git add c.txt && git commit -q -m "add c"
expect 1 "regex match in a file fails" -- env DENYLIST="$DL" "$script"
git rm -q c.txt && git commit -q -m "remove c"

git commit -q --allow-empty -m "fix zz-private-host"
expect 1 "match in a commit message in range fails" -- env DENYLIST="$DL" BASE="$base" "$script"
expect 0 "commit messages outside the range are ignored" -- env DENYLIST="$DL" "$script"

exit "$fail"
