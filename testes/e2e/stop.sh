#!/usr/bin/env bash
# Stop apps/backend started by start.sh.   stop.sh [app-port ...]  (no args = everything)
E2E="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ $# -eq 0 ]; then
  for f in "$E2E"/.run/*.pid; do [ -e "$f" ] && { { p=$(cat "$f"); kill -- -"$p" 2>/dev/null || kill "$p" 2>/dev/null; }; rm -f "$f"; }; done
else
  for p in "$@"; do f="$E2E/.run/app-$p.pid"; [ -e "$f" ] && { { p=$(cat "$f"); kill -- -"$p" 2>/dev/null || kill "$p" 2>/dev/null; }; rm -f "$f"; }; done
fi
exit 0
