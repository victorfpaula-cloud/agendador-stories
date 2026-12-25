#!/usr/bin/env bash
# Roda os testes todos ao mesmo tempo: um build só e, para cada grupo, uma cópia do app com o seu próprio banco falso.
#   ./paralelo.sh                     build + todos os grupos
#   ./paralelo.sh api muse            só estes grupos
#   SKIP_BUILD=1 ./paralelo.sh ...    reaproveita o último build
#   E2E_HORA=23:58 ./paralelo.sh ...  como se fosse essa hora em São Paulo (só api, robustez, muse e conexao: navegador e middleware usam a hora de verdade)
#   ./paralelo.sh abrir               build + deixa uma cópia aberta em localhost:3300 (banco falso em 54321) para olhar; ./stop.sh fecha
# Grupos: api, robustez, muse, conexao, acesso (sem navegador) e celular, computador, toque, fluxos1, fluxos2 (Playwright).
# Nada sai da máquina (guard.js) e o código testado é uma cópia em .paralelo/base: o projeto não é tocado.
set -uo pipefail
E2E="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export REPO_DIR="${REPO_DIR:-$(cd "$E2E/../.." && pwd)}"
AREA="$E2E/.paralelo"; BASE="$AREA/base"
SEM_NAVEGADOR=(api robustez muse conexao acesso); COM_NAVEGADOR=(celular computador toque fluxos1 fluxos2)
if [ $# -gt 0 ]; then GRUPOS=("$@"); else GRUPOS=("${SEM_NAVEGADOR[@]}" "${COM_NAVEGADOR[@]}"); fi
# Portas da base: cada cópia troca só os últimos algarismos, então o texto gravado no build não muda de tamanho.
# Abaixo de 32768 de propósito: dali para cima o Linux empresta a porta a qualquer conexão de saída, e o banco falso não abre.
APP0=3390; SUPA0=24390
mkdir -p "$AREA" "$E2E/logs" "$E2E/results"
if [ -n "${E2E_HORA:-}" ]; then
  # Sempre para a frente (até 24 h): sessão e chaves de teste nunca parecem vencidas.
  export E2E_ADIANTA_MS=$(( ( ($(TZ=America/Sao_Paulo date -d "$E2E_HORA" +%s) - $(date +%s) + 86400) % 86400 ) * 1000 )) NODE_OPTIONS="--require $E2E/relogio.js"
  node -e "console.log('>> relógio dos testes:', new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }))"
fi
T0=$(date +%s)

if [ "${SKIP_BUILD:-0}" != 1 ]; then
  rm -rf "$BASE"; mkdir -p "$BASE"
  # Só o que está no projeto (ou é novo); sem o git por perto, tudo menos o que é gerado.
  if git -C "$REPO_DIR" rev-parse >/dev/null 2>&1; then (cd "$REPO_DIR" && git ls-files -co --exclude-standard -- . ':!testes' ':!docs' ':!supabase' | while read -r f; do [ -e "$f" ] && printf '%s\n' "$f"; done | tar -cf - -T -)
  else tar -C "$REPO_DIR" --exclude=./node_modules --exclude=./.next --exclude=./.vercel --exclude=./testes --exclude='./.env*' -cf - .; fi | tar -xf - -C "$BASE"
  cp -al "$REPO_DIR/node_modules" "$BASE/node_modules" # atalhos (não ocupa espaço): o Next não aceita um link para fora da pasta
  BUILD_ONLY=1 SUPA_PORT=$SUPA0 "$E2E/start.sh" "$BASE" $APP0 paralelo || exit 1
  rm -rf "$BASE/.next/cache"
  echo ">> build em $(( $(date +%s) - T0 ))s"
fi
[ -f "$BASE/.next/BUILD_ID" ] || { echo "sem build em $BASE (rode sem SKIP_BUILD)"; exit 1; }
COM_PORTA="$(cd "$BASE/.next" && grep -rlE "localhost:($APP0|$SUPA0)" . || true)"

comando() { # grupo porta-do-app porta-do-banco
  local url="http://localhost:$2" supa="http://localhost:$3"
  case "$1" in
    api) node run.js "$url" --supa "$supa" --label "redesign-api" --suite api ;;
    celular) node run.js "$url" --supa "$supa" --label "redesign-celular" --suite ui --only smoke --tela mobile ;;
    computador) node run.js "$url" --supa "$supa" --label "redesign-computador" --suite ui --only smoke --tela desktop ;;
    fluxos1) node run.js "$url" --supa "$supa" --label "redesign-fluxos1" --suite ui --only flow --parte 1/2 ;;
    fluxos2) node run.js "$url" --supa "$supa" --label "redesign-fluxos2" --suite ui --only flow --parte 2/2 ;;
    robustez | muse | conexao | acesso | toque) SUPA_URL="$supa" node "$1.js" "$url" ;;
    *) echo "grupo desconhecido: $1"; return 2 ;;
  esac
}

copiar() { # pasta porta-do-app porta-do-banco
  "$E2E/stop.sh" "$2" "$3"
  rm -rf "$1"; mkdir -p "$1"; cp -r "$BASE/.next" "$1/.next"
  for f in node_modules public package.json next.config.mjs; do ln -s "$BASE/$f" "$1/$f"; done
  (cd "$1/.next" && printf '%s\n' "$COM_PORTA" | xargs -r -d '\n' sed -i "s/localhost:$APP0/localhost:$2/g; s/localhost:$SUPA0/localhost:$3/g")
}

rodar() { # grupo n
  local g=$1 n=$2 app=$((APP0 + n)) supa=$((SUPA0 + n)) dir="$AREA/$1" t=$(date +%s) email=0 token=0 drive=0 cod
  copiar "$dir" $app $supa
  [ "$g" = robustez ] && email=1 && drive=1
  [ "$g" = conexao ] && token=1 && email=1
  case "$g" in acesso | fluxos*) email=1 ;; esac
  if SKIP_BUILD=1 SUPA_PORT=$supa E2E_EMAIL=$email E2E_TOKEN=$token E2E_DRIVE=$drive "$E2E/start.sh" "$dir" $app "$g"; then
    (cd "$E2E" && NODE_PATH="${NODE_PATH:-/usr/local/lib/node_modules_global}" comando "$g" $app $supa); cod=$?
  else cod=1; fi
  "$E2E/stop.sh" $app $supa
  rm -rf "$dir"
  echo "$cod $(( $(date +%s) - t ))" > "$AREA/$g.fim"
}

if [ "${GRUPOS[0]}" = abrir ]; then
  copiar "$AREA/abrir" 3300 54321
  SKIP_BUILD=1 SUPA_PORT=54321 "$E2E/start.sh" "$AREA/abrir" 3300 abrir; exit $?
fi

n=0; JUNTOS="${JUNTOS:-6}"   # quantas cópias ao mesmo tempo (4 núcleos dão conta de 6)
for g in "${GRUPOS[@]}"; do
  n=$((n + 1)); rm -f "$AREA/$g.fim"
  while [ "$(jobs -rp | wc -l)" -ge "$JUNTOS" ]; do wait -n || true; done
  rodar "$g" "$n" > "$E2E/logs/paralelo-$g.log" 2>&1 &
done
wait

echo; echo "==================== TESTES ===================="
RUIM=0
for g in "${GRUPOS[@]}"; do
  read -r cod seg < "$AREA/$g.fim" 2>/dev/null || { cod=1; seg=0; }
  L="$E2E/logs/paralelo-$g.log"
  printf '%-10s %-6s PASS %3s  FAIL %3s  %4ss\n' "$g" "$([ "$cod" = 0 ] && echo ok || echo FALHOU)" "$(grep '^PASS ' "$L" | grep -vcE '^PASS +[0-9]+ +FAIL')" "$(grep -c '^FAIL ' "$L")" "$seg"
  if [ "$cod" != 0 ]; then RUIM=1; grep -A6 '^FAIL ' "$L" | cut -c1-400 | head -80; grep -q '^FAIL ' "$L" || tail -15 "$L"; fi
done
echo "total: $(( $(date +%s) - T0 ))s"
exit $RUIM
