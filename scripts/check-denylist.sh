#!/usr/bin/env bash
# check-denylist.sh — fail when tracked files or commit messages match a private deny-list.
#
# The deny-list never lives in this repository (ADR-0002). It is read from:
#   1. $DENYLIST          newline-separated patterns (CI: the DATA_SCAN_DENYLIST secret), else
#   2. $DENYLIST_FILE     a file of patterns, else
#   3. ~/.config/infra-plane/denylist   for local runs.
# Each non-empty line that does not start with '#' is a case-insensitive extended regex.
#
# Scope: every tracked text file at HEAD, plus commit messages in $BASE..HEAD when $BASE is set.
# Output names file:line and the pattern number only. It never prints a pattern or the
# matching text, because CI logs of a public repository are public.
#
# Exit codes: 0 clean; 1 match found; 2 deny-list required but not configured.
# Set DENYLIST_REQUIRED=1 to fail (exit 2) when no deny-list is available.

set -euo pipefail

workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT
patterns="$workdir/patterns"
umask 077

if [ -n "${DENYLIST:-}" ]; then
  printf '%s\n' "$DENYLIST" > "$patterns"
elif [ -n "${DENYLIST_FILE:-}" ] && [ -f "${DENYLIST_FILE}" ]; then
  cp "$DENYLIST_FILE" "$patterns"
elif [ -f "$HOME/.config/infra-plane/denylist" ]; then
  cp "$HOME/.config/infra-plane/denylist" "$patterns"
else
  : > "$patterns"
fi

# Keep only real patterns: drop blank lines, comments and CR characters.
tr -d '\r' < "$patterns" | grep -v -E '^[[:space:]]*(#|$)' > "$workdir/clean" || true
count=$(wc -l < "$workdir/clean" | tr -d ' ')

if [ "$count" -eq 0 ]; then
  if [ "${DENYLIST_REQUIRED:-0}" = "1" ]; then
    echo "check-denylist: no deny-list configured (set DATA_SCAN_DENYLIST)." >&2
    exit 2
  fi
  echo "check-denylist: no deny-list configured; skipping." >&2
  exit 0
fi

hits=0
n=0
while IFS= read -r pattern; do
  n=$((n + 1))
  # Tracked files at HEAD (binary files skipped). Print location only.
  if out=$(git grep -n -I -i -E -e "$pattern" HEAD -- . 2>/dev/null | cut -d: -f2,3); then
    if [ -n "$out" ]; then
      while IFS= read -r loc; do
        echo "deny-list pattern #$n matches $loc"
      done <<< "$out"
      hits=$((hits + 1))
    fi
  fi
  # Commit messages in the range under review.
  if [ -n "${BASE:-}" ]; then
    for sha in $(git rev-list "$BASE..HEAD"); do
      if git log -1 --format=%B "$sha" | grep -q -i -E -e "$pattern"; then
        echo "deny-list pattern #$n matches the message of commit $sha"
        hits=$((hits + 1))
      fi
    done
  fi
done < "$workdir/clean"

if [ "$hits" -gt 0 ]; then
  echo "check-denylist: FAILED — remove site-specific or personal data (ADR-0002)." >&2
  exit 1
fi
echo "check-denylist: clean ($count patterns)."
