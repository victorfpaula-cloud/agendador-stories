#!/usr/bin/env bash
# Trava de qualidade: a Vercel roda isto antes de construir cada versão (buildCommand em vercel.json).
# Teste falhou = a versão nova não vai pro ar e a que já está no ar continua lá, intacta.
# Roda numa cópia, com banco falso e sem nenhuma chave de produção (env -i): nada é publicado.
# Só os grupos sem navegador; os de tela rodam no GitHub (.github/workflows/testes.yml).
# Emergência: "[pular testes]" na PRIMEIRA linha da mensagem do commit (no resto do texto não vale) ou PULAR_TESTES=1 nas variáveis da Vercel.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")" || exit 1
GRUPOS=(api robustez muse conexao acesso)

titulo="${VERCEL_GIT_COMMIT_MESSAGE:-}"; titulo="${titulo%%$'\n'*}"
case "$titulo" in *"[pular testes]"*) PULAR_TESTES=1 ;; esac
if [ "${PULAR_TESTES:-0}" = 1 ]; then echo "ATENÇÃO: testes pulados de propósito."; exit 0; fi

rodar() { env -i PATH="$PATH" HOME="${HOME:-/tmp}" LANG=C.UTF-8 JUNTOS="$1" SKIP_BUILD="$2" E2E_HORA="${E2E_HORA:-}" ./paralelo.sh "${@:3}"; }
falharam() { for g in "${GRUPOS[@]}"; do read -r cod _ < ".paralelo/$g.fim" 2>/dev/null || cod=1; [ "$cod" = 0 ] || echo "$g"; done; }

rm -rf .paralelo
rodar 4 0 "${GRUPOS[@]}"; fim=$?
if [ $fim -ne 0 ] && [ -f .paralelo/base/.next/BUILD_ID ]; then
  # Pode ter sido só a máquina ocupada: repete uma vez, um de cada vez, apenas o que falhou.
  mapfile -t RUINS < <(falharam)
  echo ">> repetindo com calma: ${RUINS[*]}"
  rodar 1 1 "${RUINS[@]}"; fim=$?
  [ $fim -eq 0 ] && echo "ATENÇÃO: passou só na segunda vez (${RUINS[*]}). Vale olhar com calma."
fi
rm -rf .paralelo
[ $fim -eq 0 ] && echo "Testes ok: pode ir pro ar." || echo "TESTE FALHOU: esta versão NÃO vai pro ar. A que está no ar continua funcionando."
exit $fim
