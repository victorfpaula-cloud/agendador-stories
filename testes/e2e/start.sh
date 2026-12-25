#!/usr/bin/env bash
# Start fake Supabase + the app built from a checkout.
#   e2e/start.sh                          -> baseline: git worktree of the repo's current HEAD (BASELINE_REF to change) in e2e/baseline-app, app on :3101
#   e2e/start.sh <checkout_dir> <port> [label]   -> any checkout (e.g. /home/user/agendador-stories) on another port
# Env: SUPA_PORT (54321)  REPO_DIR (/home/user/agendador-stories, source of node_modules + worktree)  SKIP_BUILD=1 (reuse .next)
#      REBUILD=1 (force rebuild of the baseline)  BUILD_ONLY=1 (build and exit)  NEXT_PUBLIC_*_ATIVO flags are passed through if set (stand-by features off by default)
#      E2E_DRIVE=1 (Google Drive de mentira)  E2E_EMAIL=1 (e-mail com chave falsa)  E2E_TOKEN=1 (token da Meta falso: conectar/reconectar conta respondem com dados simulados)
set -euo pipefail
E2E="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="${REPO_DIR:-$(cd "$E2E/../.." && pwd)}"
SUPA_PORT="${SUPA_PORT:-54321}"
mkdir -p "$E2E/.run" "$E2E/logs"

if [ $# -eq 0 ]; then
  DIR="$E2E/baseline-app"; PORT=3101; LABEL="baseline"; IS_BASELINE=1
  # Baseline = the commit currently checked out in the repo (HEAD). NOTE: this is deliberately NOT `main`: `main` is behind the working
  # branch (it lacks Agendamento Único "Por período", collab, date picker with OK, ...). Override with BASELINE_REF=main (or any ref/sha).
  REF_SHA="$(git -C "$REPO_DIR" rev-parse "${BASELINE_REF:-HEAD}")"
  if [ -e "$DIR/.git" ] && [ "$(git -C "$DIR" rev-parse HEAD)" != "$REF_SHA" ]; then
    echo ">> baseline worktree is at a different commit than ${BASELINE_REF:-HEAD} ($REF_SHA) -> recreating"
    git -C "$REPO_DIR" worktree remove --force "$DIR" 2>/dev/null || { rm -rf "$DIR"; git -C "$REPO_DIR" worktree prune; }
  fi
  if [ ! -e "$DIR/.git" ]; then
    echo ">> creating git worktree of ${BASELINE_REF:-HEAD} ($(git -C "$REPO_DIR" rev-parse --short "$REF_SHA")) at $DIR"
    git -C "$REPO_DIR" worktree add --detach "$DIR" "$REF_SHA"
  else
    echo ">> reusing worktree $DIR ($(git -C "$DIR" rev-parse --short HEAD))"
  fi
else
  DIR="$(cd "$1" && pwd)"; PORT="${2:?usage: start.sh <checkout_dir> <port> [label]}"; LABEL="${3:-app-$PORT}"; IS_BASELINE=0
fi

# node_modules: link, never reinstall
if [ ! -e "$DIR/node_modules" ]; then
  echo ">> preparing node_modules (symlinks to $REPO_DIR/node_modules + stubs for missing deps)"
  node "$E2E/prepare-modules.js" "$DIR" "$REPO_DIR"
fi

# ---------------------------------------------------------------- fake backend (fresh fixtures every start)
if [ "${BUILD_ONLY:-0}" != 1 ]; then
if curl -fs "http://localhost:$SUPA_PORT/__admin/health" >/dev/null 2>&1; then
  echo ">> fake backend already running on :$SUPA_PORT -> resetting fixtures"
  curl -fs -X POST "http://localhost:$SUPA_PORT/__admin/reset" >/dev/null
else
  echo ">> starting fake backend on :$SUPA_PORT"
  FAKE_BASE="http://localhost:$SUPA_PORT" REPO_DIR="$REPO_DIR" setsid nohup node "$E2E/fake-supabase/server.js" "$SUPA_PORT" > "$E2E/logs/backend-$SUPA_PORT.log" 2>&1 &
  echo $! > "$E2E/.run/backend-$SUPA_PORT.pid"
  for i in $(seq 1 60); do curl -fs "http://localhost:$SUPA_PORT/__admin/health" >/dev/null 2>&1 && break; sleep 0.5; done
  curl -fs "http://localhost:$SUPA_PORT/__admin/health" >/dev/null || { echo "backend failed to start"; cat "$E2E/logs/backend-$SUPA_PORT.log"; exit 1; }
fi
fi

# ---------------------------------------------------------------- env for build + start
export NEXT_PUBLIC_SUPABASE_URL="http://localhost:$SUPA_PORT"
export NEXT_PUBLIC_SUPABASE_ANON_KEY=fake
export SUPABASE_SERVICE_ROLE_KEY=fake
export CRON_SECRET=testsecret
export NEXT_PUBLIC_SITE_URL="http://localhost:$PORT"
export NEXT_TELEMETRY_DISABLED=1
export FACEBOOK_APP_SECRET=segredo-de-mentira-do-facebook-dos-testes # abre as chaves das contas (src/lib/chaves.ts)
unset RESEND_API_KEY ALERT_EMAIL GOOGLE_DRIVE_CLIENT_EMAIL GOOGLE_DRIVE_PRIVATE_KEY INSTAGRAM_ACCESS_TOKEN FACEBOOK_APP_ID || true
# E2E_EMAIL=1: liga o envio com chave falsa; o guard bloqueia e registra a tentativa (dá pra contar os avisos)
if [ "${E2E_EMAIL:-0}" = 1 ]; then export RESEND_API_KEY=falsa ALERT_EMAIL=teste@example.com; fi
if [ "${E2E_TOKEN:-0}" = 1 ]; then export INSTAGRAM_ACCESS_TOKEN=token-falso; fi
# E2E_DRIVE=1: Google Drive de mentira (guard.js); a chave é criada na hora, só para assinar
if [ "${E2E_DRIVE:-0}" = 1 ]; then export GOOGLE_DRIVE_CLIENT_EMAIL=drive@falso GOOGLE_DRIVE_PRIVATE_KEY="$(node -e "console.log(require('crypto').generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}}).privateKey)")"; fi

# stop a previous instance on this port
if [ -f "$E2E/.run/app-$PORT.pid" ]; then { p=$(cat "$E2E/.run/app-$PORT.pid"); kill -- -"$p" 2>/dev/null || kill "$p" 2>/dev/null || true; }; rm -f "$E2E/.run/app-$PORT.pid"; sleep 1; fi
if curl -fs -o /dev/null "http://localhost:$PORT/login" 2>/dev/null; then echo "port $PORT is already in use by something else"; exit 1; fi

# ---------------------------------------------------------------- build
cd "$DIR"
if [ "${SKIP_BUILD:-0}" = "1" ] || { [ "$IS_BASELINE" = 1 ] && [ -f .next/BUILD_ID ] && [ "${REBUILD:-0}" != "1" ]; }; then
  echo ">> reusing existing build in $DIR/.next"
else
  echo ">> next build in $DIR (log: e2e/logs/build-$LABEL.log)"
  if ! node_modules/.bin/next build > "$E2E/logs/build-$LABEL.log" 2>&1; then tail -40 "$E2E/logs/build-$LABEL.log"; echo "BUILD FAILED"; exit 1; fi
fi

if [ "${BUILD_ONLY:-0}" = 1 ]; then echo ">> build pronto em $DIR/.next"; exit 0; fi

# ---------------------------------------------------------------- start app (outbound guard preloaded)
: > "$E2E/logs/guard-$PORT.jsonl"
E2E_GUARD_LOG="$E2E/logs/guard-$PORT.jsonl" NODE_OPTIONS="${NODE_OPTIONS:-} --require $E2E/guard.js" \
  setsid nohup node_modules/.bin/next start -p "$PORT" > "$E2E/logs/app-$LABEL.log" 2>&1 &
echo $! > "$E2E/.run/app-$PORT.pid"
for i in $(seq 1 90); do curl -fs -o /dev/null "http://localhost:$PORT/login" 2>/dev/null && break; sleep 1; done
curl -fs -o /dev/null "http://localhost:$PORT/login" || { echo "app failed to start"; tail -30 "$E2E/logs/app-$LABEL.log"; exit 1; }
echo ">> READY: app http://localhost:$PORT  backend http://localhost:$SUPA_PORT  (checkout: $DIR)"
echo "   run tests:  node $E2E/run.js http://localhost:$PORT --label $LABEL"
