#!/usr/bin/env bash
# Para o que o start.sh subiu.   stop.sh [porta ...]  (porta do app ou do banco falso; sem nada = tudo)
E2E="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
parar() { [ -e "$1" ] || return 0; local p; p=$(cat "$1"); kill -- -"$p" 2>/dev/null || kill "$p" 2>/dev/null; rm -f "$1"; }
if [ $# -eq 0 ]; then
  for f in "$E2E"/.run/*.pid; do parar "$f"; done
else
  for p in "$@"; do parar "$E2E/.run/app-$p.pid"; parar "$E2E/.run/backend-$p.pid"; done
fi
exit 0
