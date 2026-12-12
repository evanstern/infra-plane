#!/usr/bin/env bash
# Backdate the demo backup fixtures past the archive source's in-progress window, giving each file
# the 03:00 time of the date in its name (a name without one gets 2026-12-01). A checkout stamps
# every file with the same time; two backups of one subject at the same instant would show on the
# Timeline as two identical rows.
# Usage: bash scripts/backdate-demo-backups.sh [dir]   (default deploy/demo/backups)
set -euo pipefail
dir="${1:-deploy/demo/backups}"
find "$dir" -type f | while IFS= read -r f; do
  if [[ "$(basename "$f")" =~ ([0-9]{4})-([0-9]{2})-([0-9]{2}) ]]; then
    stamp="${BASH_REMATCH[1]}${BASH_REMATCH[2]}${BASH_REMATCH[3]}0300"
  else
    stamp="202612010300"
  fi
  touch -t "$stamp" "$f"
done
