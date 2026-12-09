#!/usr/bin/env bash
# test-gitleaks.sh — prove the installed gitleaks flags a secret before trusting a clean scan.
# The fake token is generated at run time and never committed.

set -euo pipefail

dir="$(mktemp -d)"
trap 'rm -rf "$dir"' EXIT

# head reads a fixed amount first, so no stage of the pipe is cut off (no SIGPIPE).
token="ghp_$(head -c 4096 /dev/urandom | LC_ALL=C tr -dc 'A-Za-z0-9' | cut -c1-36)"
printf 'github_token = "%s"\n' "$token" > "$dir/config.env"

if gitleaks dir "$dir" --no-banner --redact --exit-code 1 > /dev/null 2>&1; then
  echo "FAIL: gitleaks did not flag a generated GitHub token"; exit 1
fi
echo "ok: gitleaks flags a generated secret"
